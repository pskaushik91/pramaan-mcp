/**
 * The worker thread (SPEC §10): a run in the built server's worker gives exactly what the same run gives in process. The
 * result of a worker crosses a thread boundary by structured clone, so Dates, Maps and class instances would be lost or
 * changed; comparing the whole structured result and every page of the grid shows nothing is.
 */
import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDataFolder } from '../support/conformance';
import { openLegacy, startBuiltServer } from '../support/server-process';
import { differentialFolder, session } from '../support/session';
import { PHASE_TOOLS } from '../support/tools';
import type { StdioClient } from '../support/stdio-client';

let work: string;
beforeAll(() => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-worker-')));
  cpSync(testDataFolder, work, { recursive: true });
  cpSync(differentialFolder, path.join(work, 'differential'), { recursive: true });
  for (const run of ['AG-01', 'DT-01', 'DU-06', 'BL-01', 'RF-08', 'IN-02', 'UI-17']) {
    for (const candidate of [path.join(work, 'setups', `${run}.pramaan.json`), path.join(work, `${run}.pramaan.json`)]) {
      try {
        cpSync(candidate, path.join(work, `w-${run}.pramaan.json`));
        break;
      } catch {
        // the other place
      }
    }
  }
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

const mask = (value: unknown): unknown => JSON.parse(JSON.stringify(value).replace(/run_[0-9a-f]{10}/g, 'run_X'));

async function viaServer(client: StdioClient, name: string, args: Record<string, unknown>) {
  const reply = await client.request('tools/call', { name, arguments: args }, 60_000);
  expect(reply.error).toBeUndefined();
  return reply.result as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, any> };
}

describe('a run in the worker equals the same run in process', () => {
  const setups: [string, Record<string, unknown>][] = [
    ['orders (inline Setup, CSV)', { setup: { comparison: { file: 'differential/candidate/orders.csv' }, reference: { file: 'differential/baseline/orders.csv' }, keyPairs: ['order_id'], excludeColumns: ['generated_at'] } }],
    ['dupes (duplicate keys)', { setup: { comparison: { file: 'differential/candidate/dupes.csv' }, reference: { file: 'differential/baseline/dupes.csv' }, keyPairs: ['id'] } }],
    ...['AG-01', 'DT-01', 'DU-06', 'BL-01', 'RF-08', 'IN-02', 'UI-17'].map((run): [string, Record<string, unknown>] => [`${run} (Pramaan setup file, Excel)`, { setup_file: `w-${run}.pramaan.json` }]),
  ];

  it.each(setups)('%s', async (_name, args) => {
    const client = startBuiltServer(['--root', work]);
    await openLegacy(client, '2025-11-25');
    const local = session([work], {}, PHASE_TOOLS);

    const remote = await viaServer(client, 'compare', args);
    let inProcess: Awaited<ReturnType<typeof local.compare>> | undefined;
    let localError: string | undefined;
    try {
      inProcess = await local.compare(args as never);
    } catch (error) {
      localError = (error as Error).message;
    }
    if (inProcess === undefined) {
      expect(remote.isError).toBe(true);
      expect(remote.content[0]!.text).toBe(localError);
    } else {
      expect(remote.isError).toBeUndefined();
      expect(mask(remote.structuredContent)).toEqual(mask(inProcess.structured));
      const idR = remote.structuredContent.run_id as string;
      const idL = inProcess.structured.run_id!;
      for (const section of ['grid', 'exceptions', 'duplicates', 'data_issues', 'filtered_out'] as const) {
        const a = await viaServer(client, 'get_results', { run_id: idR, section, limit: 200 });
        const b = local.results({ run_id: idL, section, limit: 200 });
        expect(mask(a.structuredContent)).toEqual(mask(b.structured));
      }
    }
    await client.closeStdin();
  }, 60_000);

  it('check_setup in the worker equals check_setup in process', async () => {
    const client = startBuiltServer(['--root', work]);
    await openLegacy(client, '2025-11-25');
    const args = setups[0]![1];
    const remote = await viaServer(client, 'check_setup', args);
    const local = await session([work], {}, PHASE_TOOLS).check(args as never);
    expect(remote.structuredContent).toEqual(local.structured);
    await client.closeStdin();
  });

  it('runs in a worker in the built server and in process when PRAMAAN_MCP_NO_WORKER=1, with the same result', async () => {
    const args = setups[0]![1];
    const results: unknown[] = [];
    for (const env of [{}, { PRAMAAN_MCP_NO_WORKER: '1' }]) {
      const client = startBuiltServer(['--root', work], env);
      await openLegacy(client, '2025-11-25');
      results.push(mask((await viaServer(client, 'compare', args)).structuredContent));
      await client.closeStdin();
    }
    expect(results[0]).toEqual(results[1]);
  });
});
