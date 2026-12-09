/**
 * Cross-format runs suite (SPEC §13, §6.1, §6.4; Phase 3 criterion 3): the same data written as Excel, CSV, delimited text
 * (TSV), JSON and JSON Lines gives the same statuses and matches in every pairing of a Reference format and a Comparison
 * format, apart from the format differences listed, with their reasons, in tests/expected/formats/cross.json. Locations are
 * shown in each format's own terms (SPEC §8.5). Excel workbooks are built from the descriptions in the expectation file.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getResultsOutputFull } from '../../src/schemas';
import { session } from '../support/session';
import { root } from '../support/tools';
import { writeWorkbook } from '../support/workbook';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/cross.json'), 'utf8'));
const formats: string[] = spec.formats;
let temp: string;
const folders: Record<'base' | 'typed', string> = { base: '', typed: '' };

beforeAll(() => {
  temp = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-cross-')));
  for (const name of ['base', 'typed'] as const) {
    const folder = path.join(temp, name);
    mkdirSync(folder, { recursive: true });
    const source = path.join(root, spec[name].folder);
    for (const file of readdirSync(source)) copyFileSync(path.join(source, file), path.join(folder, file));
    for (const [file, sheets] of Object.entries(spec[name].workbooks as Record<string, Record<string, any>>)) {
      if (file.startsWith('_')) continue;
      writeWorkbook(path.join(folder, file), Object.fromEntries(Object.entries(sheets).map(([name, rows]) => [name, { rows }])));
    }
    folders[name] = folder;
  }
});
afterAll(() => rmSync(temp, { recursive: true, force: true }));

async function run(dataset: 'base' | 'typed', reference: string, comparison: string) {
  const s = session([folders[dataset]]);
  const setup = {
    comparison: { file: spec.fileOf[comparison].candidate },
    reference: { file: spec.fileOf[reference].baseline },
    keyPairs: spec[dataset].keyPairs,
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

const pairings = formats.flatMap((reference) => formats.map((comparison) => ({ reference, comparison, name: `${reference} (Reference) against ${comparison} (Comparison)` })));

describe('the base data set gives the same results in every pairing of the five formats', () => {
  const e = spec.base.expect;
  it('has 25 pairings', () => expect(pairings).toHaveLength(25));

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
  const e = spec.typed.expect;
  const classOf = (format: string): 'text' | 'number' => (spec.typed.classes.text.includes(format) ? 'text' : 'number');

  it('puts every format in one class', () => {
    expect([...spec.typed.classes.text, ...spec.typed.classes.number].sort()).toEqual([...formats].sort());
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

describe('locations are shown in each format\'s own terms (SPEC §8.5)', () => {
  const locations = spec.base.locations;

  it.each(formats)('%s', async (format) => {
    const { s, out } = await run('base', format, format);
    const detail = (key: string) => s.results({ run_id: out.run_id!, key, limit: 5 });
    const rowsOf = (key: string, side: 'Comparison' | 'Reference') => {
      const result = detail(key);
      const d = (result.structured as any).detail;
      return { d, rows: d.source_rows.find((r: any) => r.side === side).rows.map((r: any) => r.location) as string[], text: result.text };
    };

    // A key on both sides: the row behind each side's values, and the text form shows the same locations.
    const found = rowsOf('A-003', 'Reference');
    expect(found.rows).toEqual([locations['A-003'][format]]);
    expect(rowsOf('A-003', 'Comparison').rows).toEqual([locations['A-003'][format]]);
    expect(found.text).toContain(locations['A-003'][format]);

    // A key Only in Reference (an exception): its rows are named in the format's terms; row-based formats keep plain row numbers.
    const onlyReference = (s.results({ run_id: out.run_id!, section: 'exceptions', limit: 5 }).structured as any).rows[0];
    expect(onlyReference.key).toBe('A-004');
    if (format === 'json' || format === 'jsonl') {
      expect(onlyReference.locations).toEqual([locations['A-004'][format]]);
      expect(onlyReference.source_rows).toEqual([Number(locations['A-004'].csv.replace('row ', ''))]);
    } else {
      expect(onlyReference.locations).toBeUndefined();
      expect(onlyReference.source_rows).toEqual([Number(locations['A-004'][format].replace('row ', ''))]);
    }
    const exceptionsText = s.results({ run_id: out.run_id!, section: 'exceptions', limit: 5 }).text;
    expect(exceptionsText).toContain(format === 'json' || format === 'jsonl' ? locations['A-004'][format] : '| A-004 | 5 |');

    // A key Only in Comparison: its detail names the Comparison row.
    expect(rowsOf('A-007', 'Comparison').rows).toEqual([locations['A-007'][format]]);
  });

  it('the engine row numbers stay in source_rows for every format, with the header in row 1', async () => {
    const { s, out } = await run('base', 'json', 'jsonl');
    const grid = (s.results({ run_id: out.run_id!, section: 'grid', view: 'all', limit: 20 }).structured as any).rows as { key: string; source_rows: { comparison: number[]; reference: number[] } }[];
    const a003 = grid.find((row) => row.key === 'A-003')!;
    expect(a003.source_rows).toEqual({ comparison: [4], reference: [4] });
  });
});

describe('a JSON side beside an Excel side, in both directions, finds the same differences', () => {
  it('Excel baseline against JSON candidate and the reverse give the false cells of the expectation', async () => {
    for (const [reference, comparison] of [['excel', 'json'], ['json', 'excel']] as const) {
      const { falseCells } = await run('base', reference, comparison);
      expect(falseCells, `${reference} against ${comparison}`).toEqual(spec.base.expect.falseCells);
    }
  });
});
