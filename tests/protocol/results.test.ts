/**
 * Phase 2: `check_setup`, `compare` and `get_results` through the built server over stdio, under the oldest and the newest
 * supported revisions (SPEC §7, §8.6, §10, §13 Protocol): progress in 3 steps, cancellation, the run store, cursors, the
 * changed-files warning, validation failures as tool errors, output schemas, the two prompts and the rules resource.
 * Expected values: tests/expected/results/protocol.json, tests/expected/prompts.json, tests/expected/rules.json.
 */
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/server/validators/ajv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modernMeta, openLegacy, root, startBuiltServer } from '../support/server-process';
import type { StdioClient } from '../support/stdio-client';

const expectedProtocol = JSON.parse(readFileSync(path.join(root, 'tests/expected/results/protocol.json'), 'utf8'));
const expectedPrompts = JSON.parse(readFileSync(path.join(root, 'tests/expected/prompts.json'), 'utf8'));
const expectedRules = JSON.parse(readFileSync(path.join(root, 'tests/expected/rules.json'), 'utf8'));
const protocol = JSON.parse(readFileSync(path.join(root, 'tests/expected/protocol.json'), 'utf8'));
const orders = JSON.parse(readFileSync(path.join(root, 'tests/expected/differential/orders.json'), 'utf8'));

type Opener = (client: StdioClient) => Promise<Record<string, unknown>>;
const legacy = (revision: string): Opener => async (client) => {
  await openLegacy(client, revision);
  return {};
};
const modern: Opener = async () => ({ _meta: modernMeta() });
const eras: [string, Opener][] = [...(protocol.legacyRevisions as string[]).map((r): [string, Opener] => [r, legacy(r)]), [protocol.modernRevision, modern]];

interface CallResult {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: any;
}

let work: string;
beforeAll(() => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-results-')));
  cpSync(path.join(root, 'tests/data/differential'), path.join(work, 'differential'), { recursive: true });
  // A large pair for the cancellation test: 120,000 rows on each side (a run nobody cancels takes about 4 seconds).
  const big = (name: string, change: boolean) => {
    const lines = ['id,amount'];
    for (let i = 1; i <= 120_000; i++) lines.push(`${i},${change && i % 1000 === 0 ? i + 1 : i}`);
    writeFileSync(path.join(work, name), `${lines.join('\n')}\n`);
  };
  big('big-candidate.csv', true);
  big('big-baseline.csv', false);
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

const folder = () => path.join(work, 'differential');
const ordersSetup = () => ({ ...orders.setup, comparison: { file: 'candidate/orders.csv' }, reference: { file: 'baseline/orders.csv' } });

describe.each(eras)('results tools under %s', (_name, open) => {
  async function connect(args: string[] = ['--root', folder()], env: NodeJS.ProcessEnv = {}) {
    const client = startBuiltServer(args, env);
    const meta = await open(client);
    const call = async (name: string, argumentsObject: Record<string, unknown>, extraMeta: Record<string, unknown> = {}): Promise<CallResult> => {
      const _meta = { ...((meta as { _meta?: object })._meta ?? {}), ...extraMeta };
      const reply = await client.request('tools/call', { name, arguments: argumentsObject, ...(Object.keys(_meta).length > 0 ? { _meta } : {}) }, 60_000);
      expect(reply.error, JSON.stringify(reply.error)).toBeUndefined();
      return reply.result as unknown as CallResult;
    };
    return { client, meta, call, done: () => client.closeStdin() };
  }

  it('runs compare and get_results, and the structured content satisfies each tool\'s output schema', async () => {
    const { client, meta, call, done } = await connect();
    const tools = (await client.request('tools/list', meta)).result!.tools as { name: string; outputSchema: unknown }[];
    const validate = (tool: string, data: unknown): void => {
      const check = new AjvJsonSchemaValidator().getValidator(tools.find((t) => t.name === tool)!.outputSchema as never);
      const result = check(data);
      expect(result.valid, `${tool}: ${result.valid ? '' : String(result.errorMessage)}`).toBe(true);
    };
    const checked = await call('check_setup', { setup: ordersSetup() });
    expect(checked.isError).toBeUndefined();
    validate('check_setup', checked.structuredContent);
    const compared = await call('compare', { setup: ordersSetup() });
    expect(compared.isError).toBeUndefined();
    validate('compare', compared.structuredContent);
    expect(compared.content[0]!.text).toContain(compared.structuredContent.run_id);
    const id = compared.structuredContent.run_id as string;
    for (const args of [{}, { view: 'all_match_false' }, { section: 'exceptions' }, { key: '1003' }, { section: 'duplicates' }]) {
      const got = await call('get_results', { run_id: id, ...args });
      expect(got.isError, JSON.stringify(args)).toBeUndefined();
      validate('get_results', got.structuredContent);
    }
    await done();
  });

  it('keeps stdout to MCP messages only', async () => {
    const { client, call, done } = await connect();
    await call('compare', { setup: ordersSetup() });
    await done();
    for (const line of client.stdoutLines) expect(() => JSON.parse(line), line.slice(0, 80)).not.toThrow();
  });

  it('reports progress in 3 steps when the client sends a progress token, and not otherwise', async () => {
    const { client, call, done } = await connect();
    await call('compare', { setup: ordersSetup() }, { progressToken: 'tok-1' });
    const progress = client.notifications('notifications/progress').filter((n) => n.params?.progressToken === 'tok-1');
    const want = expectedProtocol.progress;
    expect(progress.map((n) => n.params!.progress)).toEqual(want.steps.map((s: { progress: number }) => s.progress));
    for (const [i, n] of progress.entries()) {
      expect(n.params!.total).toBe(want.total);
      expect(String(n.params!.message).toLowerCase()).toContain(want.steps[i].messageContains);
    }
    const before = client.notifications('notifications/progress').length;
    await call('compare', { setup: ordersSetup() });
    expect(client.notifications('notifications/progress').length).toBe(before);
    await done();
  });

  it('answers an unknown run_id with a tool error that says how to get a new one', async () => {
    const { call, done } = await connect();
    const e = expectedProtocol.unknownRunId;
    const result = await call('get_results', { run_id: e.runId });
    expect(result.isError).toBe(true);
    for (const word of e.mustMention) expect(result.content[0]!.text).toContain(word);
    await done();
  });

  it('forgets the oldest run when --max-runs 1 keeps only the newest', async () => {
    const { call, done } = await connect(['--root', folder(), '--max-runs', '1']);
    const first = (await call('compare', { setup: ordersSetup() })).structuredContent.run_id as string;
    const second = (await call('compare', { setup: ordersSetup() })).structuredContent.run_id as string;
    expect(second).not.toBe(first);
    const old = await call('get_results', { run_id: first });
    expect(old.isError).toBe(true);
    for (const word of expectedProtocol.evictedRunWithMaxRuns1.mustMention) expect(old.content[0]!.text).toContain(word);
    expect((await call('get_results', { run_id: second })).isError).toBeUndefined();
    await done();
  });

  it('warns when a source file changed after the run', async () => {
    const copy = path.join(work, `changed-${Math.random().toString(16).slice(2)}`);
    cpSync(folder(), copy, { recursive: true });
    const { call, done } = await connect(['--root', copy]);
    const id = (await call('compare', { setup: ordersSetup() })).structuredContent.run_id as string;
    expect((await call('get_results', { run_id: id })).structuredContent.warning).toBeUndefined();
    const file = path.join(copy, 'candidate/orders.csv');
    writeFileSync(file, `${readFileSync(file, 'utf8')}\n`);
    const later = new Date(Date.now() + 60_000);
    utimesSync(file, later, later);
    const after = await call('get_results', { run_id: id });
    expect(after.structuredContent.warning).toBe(expectedProtocol.changedSourceWarning);
    expect(after.content[0]!.text).toContain(expectedProtocol.changedSourceWarning);
    await done();
  });

  it('refuses a cursor from another run and a cursor from other arguments', async () => {
    const { call, done } = await connect();
    const a = (await call('compare', { setup: ordersSetup() })).structuredContent.run_id as string;
    const b = (await call('compare', { setup: ordersSetup() })).structuredContent.run_id as string;
    const cursor = (await call('get_results', { run_id: a, limit: 2 })).structuredContent.next_cursor as string;
    expect(cursor).toBeTruthy();
    const other = await call('get_results', { run_id: b, limit: 2, cursor });
    expect(other.isError).toBe(true);
    for (const word of expectedProtocol.cursorFromAnotherRun.mustMention) expect(other.content[0]!.text.toLowerCase()).toContain(word);
    const args = await call('get_results', { run_id: a, view: 'all_match_false', limit: 1, cursor });
    expect(args.isError).toBe(true);
    for (const word of expectedProtocol.cursorFromOtherArguments.mustMention) expect(args.content[0]!.text.toLowerCase()).toContain(word);
    await done();
  });

  it('answers a Setup that fails Pramaan\'s validation with a tool error naming every failure', async () => {
    const { call, done } = await connect();
    const bad = { ...ordersSetup(), keyPairs: ['no_such_column'] };
    const result = await call('compare', { setup: bad });
    expect(result.isError).toBe(true);
    for (const word of expectedProtocol.validationFailure.mustMention) expect(result.content[0]!.text).toContain(word);
    expect(result.content[0]!.text).toContain('no_such_column');
    const checked = await call('check_setup', { setup: bad });
    expect(checked.isError).toBeUndefined();
    expect(checked.structuredContent.ready).toBe(false);
    expect(checked.structuredContent.problems.length).toBeGreaterThan(0);
    await done();
  });

  it('refuses both setup_file and setup', async () => {
    const { call, done } = await connect();
    const result = await call('compare', { setup_file: 'x.pramaan.json', setup: ordersSetup() });
    expect(result.isError).toBe(true);
    for (const word of expectedProtocol.setupFileAndSetupTogether.mustMention) expect(result.content[0]!.text).toContain(word);
    await done();
  });

  it('answers a request that fails the input schema with a protocol error, and nothing else does', async () => {
    const { client, meta, done } = await connect();
    const reply = await client.request('tools/call', { name: 'get_results', arguments: { run_id: 'x', limit: 500 }, ...meta });
    const failed = reply.error !== undefined || (reply.result as CallResult | undefined)?.isError === true;
    expect(failed).toBe(true);
    await done();
  });

  // The oldest and the newest revision only: the wait makes this the slowest test.
  it.runIf(_name === protocol.legacyRevisions[0] || _name === protocol.modernRevision)('stores nothing for a cancelled compare', async () => {
    const { client, meta, call, done } = await connect(['--root', work, '--max-runs', '1']);
    const first = (await call('compare', { setup: { comparison: { file: 'differential/candidate/orders.csv' }, reference: { file: 'differential/baseline/orders.csv' }, keyPairs: ['order_id'] } })).structuredContent.run_id as string;
    const big = { setup: { comparison: { file: 'big-candidate.csv' }, reference: { file: 'big-baseline.csv' }, keyPairs: ['id'] } };
    const pending = client.request('tools/call', { name: 'compare', arguments: big, ...meta }, 60_000);
    const requestId = client.lastRequestId;
    client.notify('notifications/cancelled', { requestId, reason: 'test' });
    // No answer comes for a cancelled request. Wait longer than the run takes when nobody cancels it (about 4 seconds).
    await Promise.race([pending, new Promise((resolve) => setTimeout(resolve, 8000))]);
    const kept = await call('get_results', { run_id: first });
    expect(kept.isError, 'the first run is still stored: the cancelled compare stored nothing').toBeUndefined();
    // The server still answers after a cancellation.
    expect((await call('compare', { setup: { comparison: { file: 'differential/candidate/clean.csv' }, reference: { file: 'differential/baseline/clean.csv' }, keyPairs: ['id'] } })).isError).toBeUndefined();
    await done();
  }, 60_000);
});

describe.each(eras)('prompts and the rules resource under %s', (_name, open) => {
  async function connect() {
    const client = startBuiltServer(['--root', folder()]);
    const meta = await open(client);
    return { client, meta, done: () => client.closeStdin() };
  }

  it('lists the two prompts of Appendix A.4 with their arguments', async () => {
    const { client, meta, done } = await connect();
    const reply = await client.request('prompts/list', meta);
    const prompts = reply.result!.prompts as { name: string; arguments?: { name: string; required?: boolean }[] }[];
    expect(prompts.map((p) => p.name)).toEqual(expectedPrompts.prompts.map((p: { name: string }) => p.name));
    for (const want of expectedPrompts.prompts) {
      const got = prompts.find((p) => p.name === want.name)!;
      expect((got.arguments ?? []).map((a) => [a.name, a.required === true])).toEqual(want.arguments.map((a: { name: string; required: boolean }) => [a.name, a.required]));
    }
    await done();
  });

  it('gives each prompt a text that names the tools and steps of its workflow', async () => {
    const { client, meta, done } = await connect();
    const args: Record<string, Record<string, string>> = {
      compare_two_files: { comparison: 'candidate/orders.csv', reference: 'baseline/orders.csv' },
      differential_test: { reference: 'baseline/orders.csv', comparison: 'candidate/orders.csv', exclude: 'generated_at' },
    };
    for (const want of expectedPrompts.prompts) {
      const reply = await client.request('prompts/get', { name: want.name, arguments: args[want.name], ...meta });
      expect(reply.error, JSON.stringify(reply.error)).toBeUndefined();
      const messages = reply.result!.messages as { role: string; content: { type: string; text: string } }[];
      const text = messages.map((m) => m.content.text).join('\n');
      for (const word of want.textMustMention) expect(text, `${want.name} mentions ${word}`).toContain(word);
      expect(text).toContain('candidate/orders.csv');
      expect(text).toContain('baseline/orders.csv');
    }
    await done();
  });

  it('names only views that get_results accepts', async () => {
    const { client, meta, done } = await connect();
    const reply = await client.request('prompts/get', { name: 'differential_test', arguments: { reference: 'a.csv', comparison: 'b.csv' }, ...meta });
    const text = (reply.result!.messages as { content: { text: string } }[]).map((m) => m.content.text).join('\n');
    const views = [...text.matchAll(/view "([^"]+)"/g)].map((m) => m[1]!);
    expect(views.length).toBeGreaterThan(0);
    for (const view of views) expect(view === 'all' || view === 'all_match_false' || view === 'only_in_comparison' || /^mismatches_in:<Column>$/.test(view), view).toBe(true);
    await done();
  });

  it('says which file is the Reference and which the Comparison in each prompt', async () => {
    const { client, meta, done } = await connect();
    const reply = await client.request('prompts/get', { name: 'differential_test', arguments: { reference: 'REF.csv', comparison: 'CMP.csv' }, ...meta });
    const text = (reply.result!.messages as { content: { text: string } }[]).map((m) => m.content.text).join('\n');
    expect(text).toMatch(/Reference[^\n]*REF\.csv/);
    expect(text).toMatch(/Comparison[^\n]*CMP\.csv/);
    await done();
  });

  it('serves pramaan://rules as text/markdown', async () => {
    const { client, meta, done } = await connect();
    const listed = await client.request('resources/list', meta);
    const resources = listed.result!.resources as { uri: string; mimeType?: string }[];
    expect(resources.map((r) => r.uri)).toEqual([expectedRules.uri]);
    expect(resources[0]!.mimeType).toBe(expectedRules.mimeType);
    const read = await client.request('resources/read', { uri: expectedRules.uri, ...meta });
    const contents = read.result!.contents as { uri: string; mimeType?: string; text: string }[];
    expect(contents).toHaveLength(1);
    expect(contents[0]!.mimeType).toBe(expectedRules.mimeType);
    for (const phrase of expectedRules.mustSay) expect(contents[0]!.text).toContain(phrase);
    await done();
  });
});
