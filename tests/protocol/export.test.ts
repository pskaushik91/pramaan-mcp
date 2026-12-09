/**
 * Phase 4: `export_results` and `save_setup` through the built server over stdio, under the oldest and the newest supported
 * revisions (SPEC §7.7, §7.8, §11.2, §13 Protocol): the four annotations, the output schemas, the `resource_link` of an export,
 * the files written, the errors, and stdout kept to MCP messages. The files themselves are checked in tests/exports and
 * tests/security/writes.test.ts.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/server/validators/ajv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modernMeta, openLegacy, root, startBuiltServer } from '../support/server-process';
import type { StdioClient } from '../support/stdio-client';

const protocol = JSON.parse(readFileSync(path.join(root, 'tests/expected/protocol.json'), 'utf8'));

type Opener = (client: StdioClient) => Promise<Record<string, unknown>>;
const legacy = (revision: string): Opener => async (client) => {
  await openLegacy(client, revision);
  return {};
};
const modern: Opener = async () => ({ _meta: modernMeta() });
const eras: [string, Opener][] = [...(protocol.legacyRevisions as string[]).map((r): [string, Opener] => [r, legacy(r)]), [protocol.modernRevision, modern]];

interface CallResult {
  isError?: boolean;
  content: { type: string; text?: string; uri?: string; name?: string; mimeType?: string }[];
  structuredContent?: any;
}

let work: string;
beforeAll(() => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-export-')));
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

/** A fresh copy of the differential data for each test, so that exports never collide. */
function fresh(): string {
  const dir = mkdtempSync(path.join(work, 'case-'));
  cpSync(path.join(root, 'tests/data/differential'), dir, { recursive: true });
  return realpathSync.native(dir);
}
const ordersSetup = () => ({ comparison: { file: 'candidate/orders.csv' }, reference: { file: 'baseline/orders.csv' }, keyPairs: ['order_id'], excludeColumns: ['generated_at'] });

describe.each(eras)('export_results and save_setup under %s', (_name, open) => {
  async function connect(folder: string) {
    const client = startBuiltServer(['--root', folder]);
    const meta = await open(client);
    const call = async (name: string, argumentsObject: Record<string, unknown>): Promise<CallResult> => {
      const reply = await client.request('tools/call', { name, arguments: argumentsObject, ...(Object.keys(meta).length > 0 ? meta : {}) }, 60_000);
      expect(reply.error, JSON.stringify(reply.error)).toBeUndefined();
      return reply.result as unknown as CallResult;
    };
    const tools = (await client.request('tools/list', meta)).result!.tools as { name: string; outputSchema: unknown; annotations: Record<string, boolean> }[];
    const validate = (tool: string, data: unknown): void => {
      const result = new AjvJsonSchemaValidator().getValidator(tools.find((t) => t.name === tool)!.outputSchema as never)(data);
      expect(result.valid, `${tool}: ${result.valid ? '' : String(result.errorMessage)}`).toBe(true);
    };
    return { client, call, tools, validate, done: () => client.closeStdin() };
  }

  it('lists both tools with all four annotations', async () => {
    const { tools, done } = await connect(fresh());
    expect(tools.find((t) => t.name === 'export_results')!.annotations).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
    expect(tools.find((t) => t.name === 'save_setup')!.annotations).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    await done();
  });

  it('exports an Excel workbook and a JSON file, with a resource link each, and the structured content satisfies the output schema', async () => {
    const folder = fresh();
    const { client, call, validate, done } = await connect(folder);
    const compared = await call('compare', { setup: ordersSetup() });
    const id = compared.structuredContent.run_id as string;
    for (const [format, mime, extension] of [
      [undefined, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
      ['json', 'application/json', '.json'],
    ] as const) {
      const out = await call('export_results', { run_id: id, ...(format ? { format } : {}) });
      expect(out.isError).toBeUndefined();
      validate('export_results', out.structuredContent);
      const file = out.structuredContent.path as string;
      expect(path.dirname(file)).toBe(path.join(folder, 'candidate'));
      expect(file.endsWith(extension)).toBe(true);
      expect(existsSync(file)).toBe(true);
      const link = out.content.find((c) => c.type === 'resource_link');
      expect(link, 'a resource_link block').toBeDefined();
      expect(link!.uri).toBe(pathToFileURL(file).href);
      expect(link!.name).toBe(path.basename(file));
      expect(link!.mimeType).toBe(mime);
      expect(out.content[0]!.text).toContain(file);
    }
    await done();
    for (const line of client.stdoutLines) expect(() => JSON.parse(line), line.slice(0, 80)).not.toThrow();
  });

  it('saves a setup, and compare of the saved file gives the same verdict', async () => {
    const folder = fresh();
    const { call, validate, done } = await connect(folder);
    const direct = await call('compare', { setup: ordersSetup() });
    const saved = await call('save_setup', { setup: ordersSetup() });
    expect(saved.isError).toBeUndefined();
    validate('save_setup', saved.structuredContent);
    expect(saved.structuredContent).toMatchObject({ path: path.join(folder, 'candidate', 'orders_vs_orders.pramaan-mcp.json'), format: 'pramaan-mcp-setup', format_version: 1, replaced: false });
    expect(saved.content.some((c) => c.type === 'resource_link')).toBe(false);
    const again = await call('compare', { setup_file: saved.structuredContent.path });
    expect(again.structuredContent.verdict).toEqual(direct.structuredContent.verdict);
    expect(again.structuredContent.summary).toEqual(direct.structuredContent.summary);
    await done();
  });

  it('refuses with a tool error an unknown run, a folder outside the allowed folders, and a file_name with folders', async () => {
    const folder = fresh();
    const outside = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-outside-'));
    try {
      const { call, done } = await connect(folder);
      const compared = await call('compare', { setup: ordersSetup() });
      const id = compared.structuredContent.run_id as string;
      const unknown = await call('export_results', { run_id: 'run_0000000000' });
      expect(unknown.isError).toBe(true);
      const escaped = await call('export_results', { run_id: id, folder: outside });
      expect(escaped.isError).toBe(true);
      expect(readdirSync(outside)).toEqual([]);
      const named = await call('save_setup', { setup: ordersSetup(), file_name: '../x' });
      expect(named.isError).toBe(true);
      await done();
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
