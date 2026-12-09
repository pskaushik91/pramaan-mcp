/**
 * Export conformance, Excel workbook (SPEC §7.7, §13; Phase 4 criterion 2): for every Pramaan scenario run with a grid, and for
 * the differential CSV pairs, the workbook `export_results` writes equals the workbook Pramaan's own export code builds
 * for the same run and run time, cell by cell, fills included (Pramaan's tests/export/read-export.ts). The file is written
 * under the app's file name rule and never over another file.
 */
import { cpSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startRun, finishRun, type Setup } from '../../vendor/pramaan/src/engine/index';
import { buildExportWorkbook } from '../../vendor/pramaan/src/export/workbook';
import type { RunExpectation } from '../../vendor/pramaan/scripts/test-data/expected-schema';
import { findRunExpectation, runFull } from '../../vendor/pramaan/tests/engine/harness';
import { openWorkbook, workbookSnapshot } from '../../vendor/pramaan/tests/export/read-export';
import { allRuns, expectedFiles } from '../support/conformance';
import { copyScenarioFolder, setupFileOf } from '../support/scenario-folder';
import { differentialFolder, session } from '../support/session';
import { FULL_TOOLS, root } from '../support/tools';

const expectedResults = JSON.parse(readFileSync(path.join(root, 'tests/expected/exports/results-files.json'), 'utf8'));

let scenarios: string;
let work: string;
beforeAll(() => {
  scenarios = copyScenarioFolder();
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-xlsx-')));
  cpSync(differentialFolder, path.join(work, 'differential'), { recursive: true });
});
afterAll(() => {
  rmSync(scenarios, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
});

const resolve = (e: RunExpectation): RunExpectation => (e.scope === 'sameResultsAs' ? resolve(findRunExpectation(e.sameResultsAs, expectedFiles)) : e);

describe.each(allRuns.filter(({ run }) => resolve(run).scope === 'full'))('$id run $name', ({ name }) => {
  it('exports the workbook Pramaan builds for the same run and run time', async () => {
    const s = session([scenarios], {}, FULL_TOOLS);
    const compared = await s.compare({ setup_file: setupFileOf(scenarios, name), on_duplicates: 'proceed' });
    const id = compared.structured.run_id!;
    const exported = await s.exportResults({ run_id: id });
    expect(exported.structured.format).toBe('xlsx');

    const theirs = runFull(name);
    if (theirs.kind !== 'results') throw new Error(`run ${name} is blocked in Pramaan`);
    const bytes = await buildExportWorkbook({ results: theirs.results, ranAt: s.store.get(id).ranAt, sheets: theirs.sheets });

    const ours = await openWorkbook(new Uint8Array(readFileSync(exported.structured.path)));
    const reference = await openWorkbook(bytes);
    expect(ours.worksheets.map((sheet) => sheet.name)).toEqual(reference.worksheets.map((sheet) => sheet.name));
    expect(workbookSnapshot(ours)).toEqual(workbookSnapshot(reference));
    expect((exported.structured.written as { sheets: string[] }).sheets).toEqual(ours.worksheets.map((sheet) => sheet.name));
    expect(exported.structured.bytes).toBe(readFileSync(exported.structured.path).length);
  });
});

/** The engine's Setup for the differential files, written by hand from the expectations (not from a run of this server). */
function setupOf(run: 'orders' | 'dupes' | 'clean', handling: 'Exclude' = 'Exclude'): { setup: Setup; files: { comparison: string; reference: string } } {
  const e = expectedResults.runs[run].file.setup as Setup;
  void handling;
  return { setup: e, files: { comparison: `candidate/${run}.csv`, reference: `baseline/${run}.csv` } };
}

describe.each(['orders', 'dupes', 'clean'] as const)('differential CSV pair %s', (run) => {
  it('exports the workbook Pramaan builds for the same files, Setup and run time', async () => {
    const { setup, files } = setupOf(run);
    const source = (relative: string) => ({ name: path.basename(relative), bytes: new Uint8Array(readFileSync(path.join(work, 'differential', relative))) });
    const started = startRun(setup, { comparison: source(files.comparison), reference: source(files.reference) });
    if (!started.ok) throw new Error('blocked');
    const results = finishRun(setup, started.prepared);

    const s = session([path.join(work, 'differential')], {}, FULL_TOOLS);
    const excludes = run === 'orders' ? { excludeColumns: ['generated_at'] } : {};
    const compared = await s.compare({ setup: { comparison: { file: files.comparison }, reference: { file: files.reference }, keyPairs: [run === 'orders' ? 'order_id' : 'id'], ...excludes } });
    const id = compared.structured.run_id!;
    const exported = await s.exportResults({ run_id: id });
    const bytes = await buildExportWorkbook({ results, ranAt: s.store.get(id).ranAt, sheets: started.sheets });
    expect(workbookSnapshot(await openWorkbook(new Uint8Array(readFileSync(exported.structured.path))))).toEqual(workbookSnapshot(await openWorkbook(bytes)));
  });
});

describe('the workbook file', () => {
  it('is written beside the Comparison file under the app\'s name rule, `<Comparison>_vs_<Reference>_YYYYMMDD_HHMM.xlsx`', async () => {
    // A folder of its own: the other tests export into `work` in the same minute, and the name would be numbered.
    const own = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-xlsx-name-')));
    cpSync(differentialFolder, path.join(own, 'differential'), { recursive: true });
    const s = session([path.join(own, 'differential')], {}, FULL_TOOLS);
    const compared = await s.compare({ setup: { comparison: { file: 'candidate/orders.csv' }, reference: { file: 'baseline/orders.csv' }, keyPairs: ['order_id'] } });
    const at = new Date(s.store.get(compared.structured.run_id!).ranAt);
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}_${pad(at.getHours())}${pad(at.getMinutes())}`;
    const exported = await s.exportResults({ run_id: compared.structured.run_id! });
    expect(path.dirname(exported.structured.path)).toBe(path.join(own, 'differential', 'candidate'));
    expect(path.basename(exported.structured.path)).toBe(`orders_vs_orders_${stamp}.xlsx`);
    expect(readdirSync(path.join(own, 'differential', 'candidate')).filter((n) => n.endsWith('.xlsx'))).toEqual([`orders_vs_orders_${stamp}.xlsx`]);
    rmSync(own, { recursive: true, force: true });
  });
});
