/**
 * Export conformance, JSON results file (SPEC §7.7, §13; Phase 4 criterion 3). The file `export_results` writes for six
 * runs equals the hand-written expectations in tests/expected/exports/results-files.json; every file validates against
 * schemas/pramaan-mcp-results.schema.json; and for every Pramaan scenario run with a grid, the file lists every difference
 * of the run and counts the keys that match, checked against Pramaan's own expected results.
 */
import { cpSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/server/validators/ajv';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RunExpectation } from '../../vendor/pramaan/scripts/test-data/expected-schema';
import { expectedResultsShape, findRunExpectation } from '../../vendor/pramaan/tests/engine/harness';
import { ENGINE_COMMIT, VERSION } from '../../src/version';
import type { ResultsFile } from '../../src/results-file';
import { allRuns, expectedFiles } from '../support/conformance';
import { copyScenarioFolder, setupFileOf } from '../support/scenario-folder';
import { differentialFolder, session } from '../support/session';
import { FULL_TOOLS, root } from '../support/tools';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/exports/results-files.json'), 'utf8'));
const schema = JSON.parse(readFileSync(path.join(root, 'schemas/pramaan-mcp-results.schema.json'), 'utf8'));
const validate = new AjvJsonSchemaValidator().getValidator(schema);

/** compare ran at 09:30 on 1 April 2027, local time (results-files.json `runTime`). */
const RAN_AT = new Date(2027, 3, 1, 9, 30);
afterEach(() => vi.useRealTimers());

let work: string;
let scenarios: string;
beforeAll(() => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-results-file-')));
  cpSync(differentialFolder, path.join(work, 'differential'), { recursive: true });
  scenarios = copyScenarioFolder();
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
  rmSync(scenarios, { recursive: true, force: true });
});

/** Pramaan compares data issues as a set (their order is not specified, Pramaan tests/engine/harness.ts `sortByJson`); so do these tests. */
const bySerialised = <T,>(items: T[]): T[] => [...items].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

/** The files of one export, read back. */
function readResults(file: string): ResultsFile {
  return JSON.parse(readFileSync(file, 'utf8')) as ResultsFile;
}

/** What does not depend on the run: the file without `engine`, `run_time` and the sources' path, size and modified time. */
function stable(file: ResultsFile): unknown {
  const { engine: _engine, run_time: _time, sources, ...rest } = file;
  rest.differences = { ...rest.differences, data_issues: bySerialised(rest.differences.data_issues) };
  void _engine;
  void _time;
  const bare = ({ path: _p, size: _s, modified: _m, ...others }: ResultsFile['sources']['comparison']) => {
    void _p;
    void _s;
    void _m;
    return others;
  };
  return { ...rest, sources: { comparison: bare(sources.comparison), reference: bare(sources.reference) } };
}

async function exportJson(folders: string[], setup: Parameters<ReturnType<typeof session>['compare']>[0]): Promise<{ file: ResultsFile; path: string; text: string }> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(RAN_AT);
  const s = session(folders, {}, FULL_TOOLS);
  const run = await s.compare(setup);
  vi.useRealTimers();
  const out = await s.exportResults({ run_id: run.structured.run_id!, format: 'json' });
  return { file: readResults(out.structured.path), path: out.structured.path, text: readFileSync(out.structured.path, 'utf8') };
}

const setups: Record<string, () => { folders: string[]; setup: Parameters<ReturnType<typeof session>['compare']>[0] }> = {
  orders: () => ({
    folders: [path.join(work, 'differential')],
    setup: { setup: { comparison: { file: 'candidate/orders.csv' }, reference: { file: 'baseline/orders.csv' }, keyPairs: ['order_id'], excludeColumns: ['generated_at'] } },
  }),
  dupes: () => ({ folders: [path.join(work, 'differential')], setup: { setup: { comparison: { file: 'candidate/dupes.csv' }, reference: { file: 'baseline/dupes.csv' }, keyPairs: ['id'] } } }),
  clean: () => ({ folders: [path.join(work, 'differential')], setup: { setup: { comparison: { file: 'candidate/clean.csv' }, reference: { file: 'baseline/clean.csv' }, keyPairs: ['id'] } } }),
  'EX-08': () => ({ folders: [scenarios], setup: { setup_file: setupFileOf(scenarios, 'EX-08') } }),
  'DU-06': () => ({ folders: [scenarios], setup: { setup_file: setupFileOf(scenarios, 'DU-06') } }),
  'RF-07': () => ({ folders: [scenarios], setup: { setup_file: setupFileOf(scenarios, 'RF-07') } }),
};

describe('the results file of six runs equals the hand-written expectations', () => {
  it.each(Object.keys(expected.runs))('%s: %s', async (id) => {
    const { folders, setup } = setups[id]!();
    const { file } = await exportJson(folders, setup);
    const want = structuredClone(expected.runs[id].file);
    want.differences.data_issues = bySerialised(want.differences.data_issues);
    expect(stable(file)).toEqual(want);
  });

  it('gives the run time as ISO 8601 UTC, with the time zone the tests run in (UTC or Asia/Kolkata)', async () => {
    const { folders, setup } = setups.clean!();
    const { file } = await exportJson(folders, setup);
    const zone = process.env.TZ ?? 'UTC';
    expect(Object.keys(expected.runTime)).toContain(zone);
    expect(file.run_time).toBe(expected.runTime[zone]);
  });

  it('records the engine commit and the server version', async () => {
    const { folders, setup } = setups.clean!();
    const { file } = await exportJson(folders, setup);
    expect(file.engine).toEqual({ pramaan: ENGINE_COMMIT, pramaan_mcp: VERSION });
  });

  it('records where each side was read from, by real path', async () => {
    const { folders, setup } = setups.orders!();
    const { file } = await exportJson(folders, setup);
    expect(file.sources.comparison.path).toBe(path.join(work, 'differential', 'candidate', 'orders.csv'));
    expect(file.sources.reference.path).toBe(path.join(work, 'differential', 'baseline', 'orders.csv'));
    expect(file.sources.reference.size).toBeGreaterThan(0);
    expect(file.sources.reference.modified).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('is indented by two spaces and ends with a newline', async () => {
    const { folders, setup } = setups.clean!();
    const { text } = await exportJson(folders, setup);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.startsWith('{\n  "format": "pramaan-mcp-results",\n  "format_version": 1,')).toBe(true);
  });

  it('is the same on a second export of the same run, apart from nothing at all', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(RAN_AT);
    const { folders, setup } = setups.orders!();
    const s = session(folders, {}, FULL_TOOLS);
    const run = await s.compare(setup);
    vi.useRealTimers();
    const first = await s.exportResults({ run_id: run.structured.run_id!, format: 'json' });
    const second = await s.exportResults({ run_id: run.structured.run_id!, format: 'json' });
    expect(second.structured.path).not.toBe(first.structured.path);
    expect(readFileSync(second.structured.path, 'utf8')).toBe(readFileSync(first.structured.path, 'utf8'));
  });
});

describe('every results file validates against schemas/pramaan-mcp-results.schema.json', () => {
  it.each(Object.keys(expected.runs))('%s', async (id) => {
    const { folders, setup } = setups[id]!();
    const { file } = await exportJson(folders, setup);
    const result = validate(file);
    expect(result.valid, result.valid ? '' : String(result.errorMessage)).toBe(true);
  });
});

describe('every Pramaan scenario run lists every difference of its run', () => {
  const full = (e: RunExpectation): e is Extract<RunExpectation, { scope: 'full' }> => e.scope === 'full';
  const resolve = (e: RunExpectation): RunExpectation => (e.scope === 'sameResultsAs' ? resolve(findRunExpectation(e.sameResultsAs, expectedFiles)) : e);

  describe.each(allRuns.filter(({ run }) => full(resolve(run))))('$id run $name', ({ run: expectation, name }) => {
    it('has the differences, the counts and nothing else', async () => {
      const target = resolve(expectation) as Extract<RunExpectation, { scope: 'full' }>;
      const e = expectedResultsShape(target, 'display');
      const s = session([scenarios], {}, FULL_TOOLS);
      const run = await s.compare({ setup_file: setupFileOf(scenarios, name), on_duplicates: 'proceed' });
      const out = await s.exportResults({ run_id: run.structured.run_id!, format: 'json' });
      const file = readResults(out.structured.path);
      expect(validate(file).valid).toBe(true);

      const gridKeys = e.grid.map((r) => r.key);
      const falseRows = e.grid.filter((r) => r.allMatch === false);
      const onlyC = e.grid.filter((r) => r.keyStatus === 'Only in Comparison');
      expect(file.counts).toEqual({
        keys_compared: e.grid.length,
        all_match_true: e.grid.filter((r) => r.allMatch === true).length,
        all_match_false: falseRows.length,
        only_in_comparison: onlyC.length,
        only_in_reference: e.exceptions.length,
        duplicate_keys: e.duplicates.length,
        data_issues: e.dataIssues.length,
        filtered_out: (e.prepared.comparison.filteredOutRows ?? []).length + (e.prepared.reference.filteredOutRows ?? []).length,
      });
      expect(gridKeys.length).toBe(file.counts.keys_compared);

      // Keys where All Match is FALSE: those keys, in order, with exactly their FALSE cells and their values as displayed.
      expect(file.differences.mismatches.map((m) => m.key)).toEqual(falseRows.map((r) => r.key));
      file.differences.mismatches.forEach((m, i) => {
        const row = falseRows[i]!;
        const cells = row.columns.filter((c) => c.match === false);
        expect(m.cells.map((c) => [c.column, c.reference, c.comparison])).toEqual(cells.map((c) => [c.column, c.reference, c.comparison]));
        expect(m.source_rows).toEqual(row.sourceRows);
        for (const cell of m.cells) expect(['number', 'date', 'text', 'blank', 'type', 'error']).toContain(cell.detail.kind);
      });
      // A key where All Match is TRUE is never listed.
      const listed = new Set([...file.differences.mismatches.map((m) => m.key), ...file.differences.only_in_comparison.map((m) => m.key)]);
      for (const row of e.grid.filter((r) => r.allMatch === true)) expect(listed.has(row.key), `${row.key} is TRUE and is not listed`).toBe(false);

      expect(file.differences.only_in_comparison.map((o) => [o.key, o.source_rows])).toEqual(onlyC.map((r) => [r.key, r.sourceRows.comparison]));
      expect(file.differences.only_in_reference.map((o) => [o.key, o.source_rows])).toEqual(e.exceptions.map((r) => [r.key, r.sourceRows]));
      expect(file.differences.duplicates.map((d) => d.key).sort()).toEqual(e.duplicates.map((d) => d.displayedKey).sort());
      expect(bySerialised(file.differences.data_issues.map((d) => [d.side, d.rows, d.column, d.type]))).toEqual(bySerialised(e.dataIssues.map((d) => [d.side, d.rows, d.column, d.type])));
      // Rows are row numbers in the engine's terms for a sheet, and the locations say `row N`.
      for (const d of file.differences.data_issues) expect(d.locations).toEqual(d.rows.map((r) => `row ${r}`));
      expect(file.differences.filtered_out.map((f) => [f.side, f.row])).toEqual([
        ...(e.prepared.comparison.filteredOutRows ?? []).map((r) => ['Comparison', r]),
        ...(e.prepared.reference.filteredOutRows ?? []).map((r) => ['Reference', r]),
      ]);
      expect(file.summary.found).toBe(e.summary.found);
      expect(file.summary.all_match_false).toBe(e.summary.allMatchFalse);
    });
  });
});

describe('locations of JSON and JSON Lines sides', () => {
  it('give `line N` for JSON Lines and `record N (pointer/index)` for JSON, beside the engine row numbers', async () => {
    const base = path.join(root, 'tests/data/formats/cross/base');
    expect(readdirSync(base)).toEqual(expect.arrayContaining(['baseline.json', 'candidate.jsonl', 'baseline.jsonl', 'candidate.json']));
    const s = session([base, work], {}, FULL_TOOLS);
    for (const [comparison, reference, comparisonKind, referenceKind] of [
      ['candidate.jsonl', 'baseline.json', 'lines', 'records'],
      ['candidate.json', 'baseline.jsonl', 'records', 'lines'],
    ] as const) {
      const run = await s.compare({ setup: { comparison: { file: comparison }, reference: { file: reference }, keyPairs: ['id'] } });
      const out = await s.exportResults({ run_id: run.structured.run_id!, format: 'json', folder: work });
      const file = readResults(out.structured.path);
      expect(validate(file).valid).toBe(true);
      // The format's own terms (SPEC §8.5): `line N` for JSON Lines (N counts file lines, blank lines included), `record N (pointer/index)` for JSON.
      const shape = (kind: string) => (kind === 'lines' ? /^line [1-9]\d*$/ : /^record [1-9]\d*( \(.*\/\d+\))?$/);
      const check = (kind: string, rows: number[], locations: string[]) => {
        expect(locations).toHaveLength(rows.length);
        for (const location of locations) expect(location).toMatch(shape(kind));
      };
      let checked = 0;
      for (const m of file.differences.mismatches) {
        check(comparisonKind, m.source_rows.comparison, m.locations.comparison);
        check(referenceKind, m.source_rows.reference, m.locations.reference);
        checked += 1;
      }
      for (const o of file.differences.only_in_comparison) check(comparisonKind, o.source_rows, o.locations);
      for (const o of file.differences.only_in_reference) check(referenceKind, o.source_rows, o.locations);
      expect(checked + file.differences.only_in_comparison.length + file.differences.only_in_reference.length, 'the data has differences to check').toBeGreaterThan(0);
    }
  });
});
