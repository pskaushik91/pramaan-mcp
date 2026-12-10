/**
 * Release 2 formats through the built server over stdio (SPEC §6.8, §10; Phase 8 criterion 2): a Parquet file is decoded
 * before a synchronous read, on the main thread for `describe_sheet`, `suggest_setup` and `get_results`, and in the worker
 * thread for a run; XML, YAML and fixed-width sides run through the same worker. Each answer equals the one in process.
 */
import { cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parquetWriteBuffer } from 'hyparquet-writer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openLegacy, root, startBuiltServer } from '../support/server-process';
import { session } from '../support/session';
import { FULL_TOOLS } from '../support/tools';
import type { StdioClient } from '../support/stdio-client';

let work: string;
beforeAll(() => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-r2-proto-')));
  cpSync(path.join(root, 'tests/data/release2/cross2/base'), work, { recursive: true });
  const table = (ids: string[], values: number[]) => Buffer.from(parquetWriteBuffer({ columnData: [{ name: 'id', data: ids }, { name: 'v', data: values }] }));
  writeFileSync(path.join(work, 'dupes-a.parquet'), table(['A-1', 'A-1', 'B-2'], [1, 2, 3]));
  writeFileSync(path.join(work, 'dupes-b.parquet'), table(['A-1', 'B-2'], [1, 3]));
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

const mask = (value: unknown): unknown => JSON.parse(JSON.stringify(value).replace(/run_[0-9a-f]{10}/g, 'run_X'));
const layout = [
  { header: 'id', start: 1, width: 5 },
  { header: 'customer', start: 6, width: 8 },
  { header: 'amount', start: 14, width: 8 },
  { header: 'placed_on', start: 23, width: 10 },
  { header: 'active', start: 34, width: 6 },
  { header: 'note', start: 40, width: 8 },
];

async function call(client: StdioClient, name: string, args: Record<string, unknown>) {
  const reply = await client.request('tools/call', { name, arguments: args }, 60_000);
  expect(reply.error).toBeUndefined();
  return reply.result as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, any> };
}

describe('the built server reads the Release 2 formats', () => {
  it('describes a Parquet file and a fixed-width file', async () => {
    const client = startBuiltServer(['--root', work]);
    await openLegacy(client, '2025-11-25');
    const parquet = await call(client, 'describe_sheet', { file: 'baseline.parquet' });
    expect(parquet.isError).toBeUndefined();
    expect(parquet.structuredContent).toMatchObject({ format: 'parquet', data_rows: 6 });
    const fixed = await call(client, 'describe_sheet', { file: 'baseline.txt', format: 'fixed-width', layout });
    expect(fixed.structuredContent).toMatchObject({ format: 'fixed-width', data_rows: 6 });
    await client.closeStdin();
  });

  it('refuses a damaged Parquet file with the message, not a crash', async () => {
    const client = startBuiltServer(['--root', root]);
    await openLegacy(client, '2025-11-25');
    const reply = await call(client, 'describe_sheet', { file: 'tests/data/release2/parquet/truncated.parquet' });
    expect(reply.isError).toBe(true);
    expect(reply.content[0]!.text).toBe('truncated.parquet is not a Parquet file, or it is damaged.');
    await client.closeStdin();
  });

  it.each([
    ['Parquet against Parquet', { comparison: { file: 'candidate.parquet' }, reference: { file: 'baseline.parquet' } }],
    ['XML against Parquet', { comparison: { file: 'candidate.xml' }, reference: { file: 'baseline.parquet' } }],
    ['fixed-width against YAML', { comparison: { file: 'candidate.txt', format: 'fixed-width', layout }, reference: { file: 'baseline.yaml' } }],
  ])('a run in the worker equals the same run in process: %s', async (_name, sides) => {
    const args = { setup: { ...sides, keyPairs: ['id'] } };
    const client = startBuiltServer(['--root', work]);
    await openLegacy(client, '2025-11-25');
    const remote = await call(client, 'compare', args);
    const local = await session([work], {}, FULL_TOOLS).compare(args as never);
    expect(remote.isError).toBeUndefined();
    expect(mask(remote.structuredContent)).toEqual(mask(local.structured));

    // get_results reads the sources again on the main thread for the review of a key; a mismatch detail works for any format.
    const detail = await call(client, 'get_results', { run_id: remote.structuredContent.run_id, key: 'A-003' });
    expect(detail.isError).toBeUndefined();
    await client.closeStdin();
  });

  it('shows the duplicate review of a key, which reads the Parquet file again on the main thread', async () => {
    const client = startBuiltServer(['--root', work]);
    await openLegacy(client, '2025-11-25');
    const run = await call(client, 'compare', { setup: { comparison: { file: 'dupes-a.parquet' }, reference: { file: 'dupes-b.parquet' }, keyPairs: ['id'] } });
    expect(run.isError).toBeUndefined();
    const detail = await call(client, 'get_results', { run_id: run.structuredContent.run_id, section: 'duplicates', key: 'A-1' });
    expect(detail.isError).toBeUndefined();
    const review = detail.structuredContent.detail.duplicate_review;
    expect(review).not.toBeNull();
    // The two Comparison rows and the one Reference row of the key, each with its own place in the file.
    expect(review.total_rows).toBe(3);
    expect(review.rows.map((row: any) => [row.side, row.location])).toEqual([['Comparison', 'record 1'], ['Comparison', 'record 2'], ['Reference', 'record 1']]);
    await client.closeStdin();
  });
});
