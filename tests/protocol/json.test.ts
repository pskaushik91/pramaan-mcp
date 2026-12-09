/**
 * Phase 3 through the built server over stdio (worker thread included), under every supported revision: describe_sheet
 * and suggest_setup on JSON, compare of a JSON file against a CSV file and a JSON Lines file, locations in the format's
 * own terms, structured content that satisfies each tool's output schema, and an invalid JSON file as a tool error.
 */
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/server/validators/ajv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modernMeta, openLegacy, root, startBuiltServer } from '../support/server-process';

const protocol = JSON.parse(readFileSync(path.join(root, 'tests/expected/protocol.json'), 'utf8'));
const cross = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/cross.json'), 'utf8'));
const eras: [string, boolean][] = [...(protocol.legacyRevisions as string[]).map((r): [string, boolean] => [r, true]), [protocol.modernRevision, false]];

let work: string;
beforeAll(() => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-json-')));
  cpSync(path.join(root, 'tests/data/formats'), work, { recursive: true });
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe.each(eras)('JSON and JSON Lines through the built server under %s', (revision, isLegacy) => {
  it('describes, suggests, compares and pages, with locations in each format\'s terms', async () => {
    const client = startBuiltServer(['--root', work]);
    let meta: { _meta?: object } = {};
    if (isLegacy) await openLegacy(client, revision);
    else meta = { _meta: modernMeta() };
    const call = async (name: string, args: Record<string, unknown>) => {
      const reply = await client.request('tools/call', { name, arguments: args, ...meta }, 60_000);
      expect(reply.error, JSON.stringify(reply.error)).toBeUndefined();
      return reply.result as unknown as { isError?: boolean; content: { text: string }[]; structuredContent?: any };
    };
    const tools = (await client.request('tools/list', meta)).result!.tools as { name: string; outputSchema: unknown }[];
    const validate = (tool: string, data: unknown): void => {
      const result = new AjvJsonSchemaValidator().getValidator(tools.find((t) => t.name === tool)!.outputSchema as never)(data);
      expect(result.valid, `${tool}: ${result.valid ? '' : String(result.errorMessage)}`).toBe(true);
    };

    const described = await call('describe_sheet', { file: 'json/wrapped-level2.json' });
    expect(described.isError).toBeUndefined();
    validate('describe_sheet', described.structuredContent);
    expect(described.structuredContent.records_from).toEqual({ pointer: '/data/orders', how: 'found within two levels', records: 2 });

    const suggested = await call('suggest_setup', { comparison: { file: 'suggest/s1/data.json' }, reference: { file: 'suggest/s1/data.jsonl' } });
    validate('suggest_setup', suggested.structuredContent);
    expect(suggested.structuredContent.setup.comparison.records).toBe('/data/orders');
    // The Setup it proposes runs as given.
    const proposed = await call('compare', { setup: suggested.structuredContent.setup });
    expect(proposed.isError, proposed.content[0]!.text).toBeUndefined();
    validate('compare', proposed.structuredContent);
    expect(proposed.structuredContent.summary.found).toBe(3);
    expect(proposed.structuredContent.summary.all_match_false).toBe(1);

    const compared = await call('compare', { setup: { comparison: { file: 'cross/base/candidate.json' }, reference: { file: 'cross/base/baseline.jsonl' }, keyPairs: ['id'] } });
    expect(compared.isError, compared.content[0]!.text).toBeUndefined();
    validate('compare', compared.structuredContent);
    const e = cross.base.expect;
    expect([compared.structuredContent.summary.found, compared.structuredContent.summary.all_match_false]).toEqual([e.found, e.allMatchFalse]);
    const id = compared.structuredContent.run_id as string;
    const detail = await call('get_results', { run_id: id, key: 'A-003' });
    validate('get_results', detail.structuredContent);
    const where = (side: string) => detail.structuredContent.detail.source_rows.find((s: any) => s.side === side).rows[0].location;
    expect([where('Comparison'), where('Reference')]).toEqual([cross.base.locations['A-003'].json, cross.base.locations['A-003'].jsonl]);
    const exceptions = await call('get_results', { run_id: id, section: 'exceptions' });
    validate('get_results', exceptions.structuredContent);
    expect(exceptions.structuredContent.rows[0].locations).toEqual([cross.base.locations['A-004'].jsonl]);

    const invalid = await call('describe_sheet', { file: 'json/invalid-trailing-comma.json' });
    expect(invalid.isError).toBe(true);
    expect(invalid.content[0]!.text).toBe('invalid-trailing-comma.json is not valid JSON at line 3, column 1: unexpected character "]".');

    await client.closeStdin();
    for (const line of client.stdoutLines) expect(() => JSON.parse(line), line.slice(0, 80)).not.toThrow();
  });
});
