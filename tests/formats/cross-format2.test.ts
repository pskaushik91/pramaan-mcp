/**
 * Cross-format runs suite for Release 2 (SPEC §13, §6.1, §6.6 to §6.9; Phase 8 criterion 2): the same data written as
 * XML, YAML, Parquet, fixed-width text, ODS and XLSB beside the five formats of Phase 3 gives the same statuses and
 * matches in every pairing that involves a new format, apart from the typed difference listed in
 * tests/expected/formats/release2/cross2.json (which gives the classes). Locations are in each format's own terms.
 * The expectations of the runs themselves are those of tests/expected/formats/cross.json.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getResultsOutputFull } from '../../src/schemas';
import { session } from '../support/session';
import { root } from '../support/tools';
import { writeWorkbook } from '../support/workbook';

const old = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/cross.json'), 'utf8'));
const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/release2/cross2.json'), 'utf8'));
const newFormats: string[] = spec.newFormats;
const formats: string[] = [...old.formats, ...newFormats];
const fileOf: Record<string, { baseline: string; candidate: string }> = { ...old.fileOf, ...spec.fileOf };
let temp: string;
const folders: Record<'base' | 'typed', string> = { base: '', typed: '' };

beforeAll(() => {
  temp = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-cross2-')));
  for (const name of ['base', 'typed'] as const) {
    const folder = path.join(temp, name);
    mkdirSync(folder, { recursive: true });
    for (const source of [path.join(root, old[name].folder), path.join(root, spec.dataFolders[name])]) {
      for (const file of readdirSync(source)) copyFileSync(path.join(source, file), path.join(folder, file));
    }
    const workbooks = old[name].workbooks as Record<string, Record<string, any>>;
    for (const [file, sheets] of Object.entries(workbooks)) {
      if (file.startsWith('_')) continue;
      writeWorkbook(path.join(folder, file), Object.fromEntries(Object.entries(sheets).map(([sheet, rows]) => [sheet, { rows }])));
      // The same workbook in the other spreadsheet formats (built by SheetJS, not committed: the writers stamp the time).
      for (const type of spec.workbookFormats as ('ods' | 'xlsb')[]) {
        writeWorkbook(path.join(folder, file.replace(/\.xlsx$/, `.${type}`)), Object.fromEntries(Object.entries(sheets).map(([sheet, rows]) => [sheet, { rows }])), type);
      }
    }
    folders[name] = folder;
  }
});
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const optionsOf = (dataset: 'base' | 'typed', format: string) => (spec.sideOptions[format]?.[dataset] ?? {}) as Record<string, unknown>;

async function run(dataset: 'base' | 'typed', reference: string, comparison: string) {
  const s = session([folders[dataset]]);
  const setup = {
    comparison: { file: fileOf[comparison]!.candidate, ...optionsOf(dataset, comparison) },
    reference: { file: fileOf[reference]!.baseline, ...optionsOf(dataset, reference) },
    keyPairs: old[dataset].keyPairs,
  };
  const out = (await s.compare({ setup })).structured;
  const grid = (view: string) =>
    getResultsOutputFull.parse(s.results({ run_id: out.run_id!, section: 'grid', view, limit: 100 }).structured).rows as { key: string; columns: { column: string; match: boolean | null }[] }[];
  const exceptions = getResultsOutputFull.parse(s.results({ run_id: out.run_id!, section: 'exceptions', limit: 100 }).structured).rows as { key: string }[];
  return {
    s,
    out,
    falseCells: grid('all_match_false').flatMap((row) => row.columns.filter((c) => c.match === false).map((c) => ({ key: row.key, column: c.column }))),
    onlyInComparisonKeys: grid('only_in_comparison').map((row) => row.key),
    onlyInReferenceKeys: exceptions.map((row) => row.key),
  };
}

const pairings = formats
  .flatMap((reference) => formats.map((comparison) => ({ reference, comparison, name: `${reference} (Reference) against ${comparison} (Comparison)` })))
  .filter((p) => newFormats.includes(p.reference) || newFormats.includes(p.comparison));

describe('the base data set gives the same results in every pairing with a new format', () => {
  const e = old.base.expect;
  it('has 96 pairings of 11 formats', () => {
    expect(formats).toHaveLength(11);
    expect(pairings).toHaveLength(96);
  });

  it.each(pairings)('$name', async ({ reference, comparison }) => {
    const { out, falseCells, onlyInComparisonKeys, onlyInReferenceKeys } = await run('base', reference, comparison);
    expect(out.status).toBe('completed');
    const sum = out.summary!;
    expect({ found: sum.found, onlyInComparison: sum.only_in_comparison, onlyInReference: sum.only_in_reference, allMatchFalse: sum.all_match_false }).toEqual({
      found: e.found,
      onlyInComparison: e.onlyInComparison,
      onlyInReference: e.onlyInReference,
      allMatchFalse: e.allMatchFalse,
    });
    expect({ comparison: sum.comparison.rows_compared, reference: sum.reference.rows_compared }).toEqual(e.comparedRows);
    expect(Object.values(sum.data_issues).reduce((a, b) => a + b, 0)).toBe(e.dataIssues);
    expect(out.compare_pairs!.pairs.map((p) => p.comparison)).toEqual(e.comparePairs);
    expect(Object.fromEntries(out.columns!.map((c) => [c.column, c.mismatches]))).toEqual(e.mismatchesByColumn);
    expect(falseCells).toEqual(e.falseCells);
    expect(onlyInComparisonKeys).toEqual(e.onlyInComparisonKeys);
    expect(onlyInReferenceKeys).toEqual(e.onlyInReferenceKeys);
  });
});

describe('the typed data set: the same results, apart from the listed format difference', () => {
  const e = old.typed.expect;
  const textClass: string[] = [...old.typed.classes.text, ...spec.typedClasses.text];
  const numberClass: string[] = [...old.typed.classes.number, ...spec.typedClasses.number];
  const classOf = (format: string): 'text' | 'number' => (textClass.includes(format) ? 'text' : 'number');

  it('puts every format in one class', () => {
    expect([...textClass, ...numberClass].sort()).toEqual([...formats].sort());
  });

  it.each(pairings)('$name', async ({ reference, comparison }) => {
    const sameClass = classOf(reference) === classOf(comparison);
    const expected = sameClass ? e.sameClass : e.differentClass;
    const { out, falseCells, onlyInComparisonKeys, onlyInReferenceKeys } = await run('typed', reference, comparison);
    const sum = out.summary!;
    expect({ found: sum.found, onlyInComparison: sum.only_in_comparison, onlyInReference: sum.only_in_reference, allMatchFalse: sum.all_match_false }).toEqual({
      found: expected.found,
      onlyInComparison: expected.onlyInComparison,
      onlyInReference: expected.onlyInReference,
      allMatchFalse: expected.allMatchFalse,
    });
    expect({ comparison: sum.comparison.rows_compared, reference: sum.reference.rows_compared }).toEqual(e.comparedRows);
    expect(Object.values(sum.data_issues).reduce((a, b) => a + b, 0)).toBe(e.dataIssues);
    expect(out.compare_pairs!.pairs.map((p) => p.comparison)).toEqual(e.comparePairs);
    expect(Object.fromEntries(out.columns!.map((c) => [c.column, c.mismatches]))).toEqual(e.mismatchesByColumn);
    expect(falseCells).toEqual(e.falseCells);
    expect(onlyInComparisonKeys).toEqual(expected.onlyInComparisonKeys);
    expect(onlyInReferenceKeys).toEqual(expected.onlyInReferenceKeys);
  });
});

describe("locations are shown in each new format's own terms (SPEC §8.5)", () => {
  const locations = spec.locations;
  const rowBased: string[] = spec.rowBasedFormats;
  const engineRow = (text: string): number => Number(/^(?:row|line|record) (\d+)/.exec(text)![1]) + (text.startsWith('record') || text.startsWith('line') ? 1 : 0);

  it.each(newFormats)('%s', async (format) => {
    const { s, out } = await run('base', format, format);
    const rowsOf = (key: string, side: 'Comparison' | 'Reference') => {
      const result = s.results({ run_id: out.run_id!, key, limit: 5 });
      const d = (result.structured as any).detail;
      return { rows: d.source_rows.find((r: any) => r.side === side).rows.map((r: any) => r.location) as string[], text: result.text };
    };
    const found = rowsOf('A-003', 'Reference');
    expect(found.rows).toEqual([locations['A-003'][format]]);
    expect(rowsOf('A-003', 'Comparison').rows).toEqual([locations['A-003'][format]]);
    expect(found.text).toContain(locations['A-003'][format]);

    const onlyReference = (s.results({ run_id: out.run_id!, section: 'exceptions', limit: 5 }).structured as any).rows[0];
    expect(onlyReference.key).toBe('A-004');
    expect(onlyReference.source_rows).toEqual([engineRow(locations['A-004'][format])]);
    if (rowBased.includes(format)) expect(onlyReference.locations).toBeUndefined();
    else expect(onlyReference.locations).toEqual([locations['A-004'][format]]);
    const exceptionsText = s.results({ run_id: out.run_id!, section: 'exceptions', limit: 5 }).text;
    expect(exceptionsText).toContain(rowBased.includes(format) ? '| A-004 | 5 |' : locations['A-004'][format]);

    expect(rowsOf('A-007', 'Comparison').rows).toEqual([locations['A-007'][format]]);
  });
});
