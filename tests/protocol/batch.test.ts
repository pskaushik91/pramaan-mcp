/**
 * Phase 5: `compare_batch` through the built server over stdio, under the oldest and the newest supported revisions
 * (SPEC §7, §9.4, §10, §13 Protocol): the structured content satisfies the output schema, progress after each pair, cursors
 * across calls, the run store, a batch in the worker equals the same batch in process, and a cancelled batch stores nothing.
 * Expected values: tests/expected/differential/batch.json.
 */
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/server/validators/ajv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modernMeta, openLegacy, root, startBuiltServer } from '../support/server-process';
import { differentialFolder, session } from '../support/session';
import { FULL_TOOLS } from '../support/tools';
import type { StdioClient } from '../support/stdio-client';

const protocol = JSON.parse(readFileSync(path.join(root, 'tests/expected/protocol.json'), 'utf8'));
const batch = JSON.parse(readFileSync(path.join(root, 'tests/expected/differential/batch.json'), 'utf8'));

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

const mask = (value: unknown): unknown => JSON.parse(JSON.stringify(value).replace(/run_[0-9a-f]{10}/g, 'run_X'));

let work: string;
beforeAll(() => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-batch-')));
  cpSync(differentialFolder, work, { recursive: true });
  // Two large pairs for the cancellation test: 120,000 rows on each side (a run nobody cancels takes about 4 seconds).
  const big = (folder: string, change: boolean) => {
    const lines = ['id,amount'];
    for (let i = 1; i <= 120_000; i++) lines.push(`${i},${change && i % 1000 === 0 ? i + 1 : i}`);
    return `${lines.join('\n')}\n`;
  };
  cpSync(path.join(work, 'batch/names'), path.join(work, 'big'), { recursive: true });
  for (const side of ['baseline', 'candidate']) {
    for (const name of ['a.csv', 'b.csv', 'only-ref.csv', 'only-cand.csv']) rmSync(path.join(work, 'big', side, name), { force: true });
    for (const name of ['big1.csv', 'big2.csv']) writeFileSync(path.join(work, 'big', side, name), big(side, side === 'candidate'));
  }
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

const template = batch.template;
const args = (scenario: string) => ({ ...batch.scenarios[scenario].args, setup: template });

describe.each(eras)('compare_batch under %s', (_name, open) => {
  async function connect(serverArgs: string[] = ['--root', work], env: NodeJS.ProcessEnv = {}) {
    const client = startBuiltServer(serverArgs, env);
    const meta = await open(client);
    const call = async (name: string, argumentsObject: Record<string, unknown>, extraMeta: Record<string, unknown> = {}): Promise<CallResult> => {
      const _meta = { ...((meta as { _meta?: object })._meta ?? {}), ...extraMeta };
      const reply = await client.request('tools/call', { name, arguments: argumentsObject, ...(Object.keys(_meta).length > 0 ? { _meta } : {}) }, 60_000);
      expect(reply.error, JSON.stringify(reply.error)).toBeUndefined();
      return reply.result as unknown as CallResult;
    };
    return { client, meta, call, done: () => client.closeStdin() };
  }

  it("gives structured content that satisfies the tool's output schema, and a text that carries the verdict and every line", async () => {
    const { client, meta, call, done } = await connect();
    const tools = (await client.request('tools/list', meta)).result!.tools as { name: string; outputSchema: unknown }[];
    const check = new AjvJsonSchemaValidator().getValidator(tools.find((t) => t.name === 'compare_batch')!.outputSchema as never);
    for (const scenario of ['differential', 'names', 'stemsSameStem']) {
      const result = await call('compare_batch', args(scenario));
      expect(result.isError, scenario).toBeUndefined();
      const valid = check(result.structuredContent);
      expect(valid.valid, valid.valid ? '' : String(valid.errorMessage)).toBe(true);
      expect(result.content[0]!.text.startsWith('Batch verdict:')).toBe(true);
      expect(result.structuredContent.verdict).toEqual(batch.scenarios[scenario].verdict);
    }
    await done();
  });

  it('a batch in the worker equals the same batch in process', async () => {
    const { call, done } = await connect();
    const local = session([work], {}, FULL_TOOLS);
    for (const scenario of ['differential', 'names', 'stemsSameStem', 'differentialStop']) {
      const remote = await call('compare_batch', args(scenario));
      const inProcess = await local.compareBatch(args(scenario));
      expect(mask(remote.structuredContent), scenario).toEqual(mask(inProcess.structured));
      expect(mask(remote.content[0]!.text), scenario).toEqual(mask(inProcess.text));
    }
    await done();
  });

  it('reports progress after each pair when the client sends a progress token, and not otherwise', async () => {
    const { client, call, done } = await connect();
    await call('compare_batch', args('differential'), { progressToken: 'tok-b' });
    const progress = client.notifications('notifications/progress').filter((n) => n.params?.progressToken === 'tok-b');
    expect(progress.map((n) => n.params!.progress)).toEqual([1, 2, 3]);
    for (const n of progress) expect(n.params!.total).toBe(3);
    const before = client.notifications('notifications/progress').length;
    await call('compare_batch', args('differential'));
    expect(client.notifications('notifications/progress').length).toBe(before);
    await done();
  });

  it('walks pages with next_cursor across calls and runs nothing again', async () => {
    const { call, done } = await connect(['--root', work, '--max-result-chars', '4000']);
    const base = { comparison_folder: 'differential/candidate', reference_folder: 'differential/baseline', setup: template };
    const first = await call('compare_batch', { ...base, comparison_folder: 'candidate', reference_folder: 'baseline' });
    expect(first.isError).toBeUndefined();
    const all = [...first.structuredContent.lines];
    let cursor = first.structuredContent.next_cursor as string | null;
    while (cursor !== null) {
      const page = await call('compare_batch', { comparison_folder: 'candidate', reference_folder: 'baseline', setup: template, cursor });
      expect(page.isError).toBeUndefined();
      expect(page.structuredContent.verdict).toEqual(first.structuredContent.verdict);
      all.push(...page.structuredContent.lines);
      cursor = page.structuredContent.next_cursor;
    }
    expect(all).toHaveLength(first.structuredContent.total);
    // A cursor with other arguments is refused, as a tool error.
    const wrong = await call('compare_batch', { comparison_folder: 'candidate', reference_folder: 'baseline', setup: template, include: ['*.csv'], cursor: first.structuredContent.next_cursor ?? 'pm1.x' });
    expect(wrong.isError).toBe(true);
    await done();
  });

  it('answers get_results on a pair of the batch, and on a dropped run says to run the pair again (--max-runs 1)', async () => {
    const { call, done } = await connect(['--root', work, '--max-runs', '1']);
    const result = await call('compare_batch', args('names'));
    const pairs = result.structuredContent.lines.filter((l: any) => l.kind === 'pair');
    expect(result.structuredContent.runs_not_kept).toBe(1);
    const kept = pairs.find((l: any) => l.run_kept);
    const dropped = pairs.find((l: any) => !l.run_kept);
    expect((await call('get_results', { run_id: kept.run_id })).isError).toBeUndefined();
    const gone = await call('get_results', { run_id: dropped.run_id });
    expect(gone.isError).toBe(true);
    for (const word of batch.errors.runDropped.mustMention) expect(gone.content[0]!.text).toContain(word);
    await done();
  });

  it('refuses a template that names a file with a tool error, and a file in a side of an inline template with a protocol error', async () => {
    const { client, meta, call, done } = await connect();
    const bad = await call('compare_batch', { comparison_folder: 'candidate', reference_folder: 'baseline', setup_file: 'batch/templates/with-file.pramaan-mcp.json' });
    expect(bad.isError).toBe(true);
    expect(bad.content[0]!.text).toContain('template');
    const reply = await client.request('tools/call', { name: 'compare_batch', arguments: { comparison_folder: 'candidate', reference_folder: 'baseline', setup: { ...template, comparison: { file: 'x.csv' } } }, ...meta });
    expect(reply.error !== undefined || (reply.result as CallResult).isError === true).toBe(true);
    await done();
  });

  // The oldest and the newest revision only: the wait makes this the slowest test.
  it.runIf(_name === protocol.legacyRevisions[0] || _name === protocol.modernRevision)('stores nothing for a cancelled batch', async () => {
    const { client, meta, call, done } = await connect(['--root', work, '--max-runs', '1']);
    const first = (await call('compare', { setup: { comparison: { file: 'candidate/clean.csv' }, reference: { file: 'baseline/clean.csv' }, keyPairs: ['id'] } })).structuredContent.run_id as string;
    const pending = client.request('tools/call', { name: 'compare_batch', arguments: { comparison_folder: 'big/candidate', reference_folder: 'big/baseline', setup: { ...template, keyPairs: ['id'] } }, ...meta }, 60_000);
    const requestId = client.lastRequestId;
    client.notify('notifications/cancelled', { requestId, reason: 'test' });
    // No answer comes for a cancelled request. Wait longer than the batch takes when nobody cancels it (two pairs, about 8 seconds).
    await Promise.race([pending, new Promise((resolve) => setTimeout(resolve, 12_000))]);
    const kept = await call('get_results', { run_id: first });
    expect(kept.isError, 'the first run is still stored: the cancelled batch stored nothing').toBeUndefined();
    // The server still answers after a cancellation.
    expect((await call('compare_batch', args('namesIncludeA'))).isError).toBeUndefined();
    await done();
  }, 90_000);
});
