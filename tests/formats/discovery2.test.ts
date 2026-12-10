/**
 * describe_sheet, suggest_setup and list_files on the Release 2 formats (SPEC §7.1 to §7.3, §6.6 to §6.9; Phase 8 criterion 2).
 * Expectations: tests/expected/formats/release2/describe2.json, suggest2.json and list-files2.json, written by hand first.
 */
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withParquet } from '../../src/parquet-cache';
import { describeSheetOutput, suggestSetupOutput } from '../../src/schemas';
import { describeSheet } from '../../src/tools/describe-sheet';
import { listFiles } from '../../src/tools/list-files';
import { suggestSetup } from '../../src/tools/suggest-setup';
import { ALL_TOOLS, context, root } from '../support/tools';
import { writeWorkbook } from '../support/workbook';

const read = (name: string) => JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/release2', name), 'utf8'));
const describeSpec = read('describe2.json');
const suggestSpec = read('suggest2.json');
const listSpec = read('list-files2.json');
const spreadsheets = read('spreadsheets.json');
const at = (file: string) => path.join(root, file);

describe('describe_sheet on the new formats', () => {
  it.each(Object.entries(describeSpec.cases as Record<string, any>))('%s', async (_name, c) => {
    const out = await withParquet(() => describeSheet({ file: at(c.file), ...c.options }, context(), ALL_TOOLS));
    const structured = describeSheetOutput.parse(out.structured);
    const e = c.expect;
    expect(structured).toMatchObject({ format: e.format, sheet: e.sheet, tables: e.tables, data_rows: e.dataRows, delimiter: e.delimiter, hidden_rows: null, merged_cells_note: null });
    expect(structured.records_from ?? null).toEqual(e.recordsFrom);
    expect(structured.duplicate_members ?? null).toEqual(e.duplicateMembers);
    for (const text of e.textContains as string[]) expect(out.text).toContain(text);
    expect(structured.columns.map((column) => column.header)).toEqual(e.headers);
    expect(structured.columns.map((column) => column.column)).toEqual(e.columnIds);
    for (const [header, expected] of Object.entries(e.check as Record<string, any>)) {
      const column = structured.columns.find((candidate) => candidate.header === header)!;
      const p = column.profile;
      const actual: Record<string, unknown> = { nonBlank: p.non_blank, distinct: p.distinct, unique: p.unique, numbers: p.numbers, dates: p.dates, text: p.text, blanks: p.blanks, examples: p.examples, timeOfDay: p.time_of_day };
      // Only the profile fields the expectation states are compared (a date column also states timeOfDay).
      expect(Object.fromEntries(Object.keys(expected.profile).map((key) => [key, actual[key]])), header).toEqual(expected.profile);
      expect(p.nulls ?? null, `${header} nulls`).toBe(expected.nulls);
      expect(p.missing ?? null, `${header} missing`).toBe(expected.missing);
    }
  });
});

describe('suggest_setup on the new formats', () => {
  it.each(Object.entries(suggestSpec.cases as Record<string, any>))('%s', async (_name, c) => {
    const side = (s: any) => ({ ...s, file: at(s.file) });
    const out = await withParquet(() => suggestSetup({ comparison: side(c.comparison), reference: side(c.reference) }, context(), ALL_TOOLS));
    const result = suggestSetupOutput.parse(out.structured) as any;
    const e = c.expect;
    expect(result.confidence).toBe(e.confidence);
    expect(result.reasons.map((r: any) => (r.side ? { code: r.code, side: r.side } : { code: r.code }))).toEqual(e.reasons);
    const withoutFile = (side: Record<string, unknown>) => Object.fromEntries(Object.entries(side).filter(([key]) => key !== 'file'));
    const comparison = withoutFile(result.setup.comparison);
    const reference = withoutFile(result.setup.reference);
    expect(comparison).toEqual(e.setupComparison);
    expect(reference).toEqual(e.setupReference);
    expect(result.setup.keyPairs).toEqual(e.keyPairs);
    expect(result.setup.comparePairs.map(({ comparison, reference }: any) => ({ comparison, reference }))).toEqual(e.comparePairs);
    const stats = (k: any) => ({ rows: { comparison: k.rows.comparison, reference: k.rows.reference }, duplicateKeys: k.duplicate_keys, blankKeys: k.blank_keys, foundOnBoth: k.found_on_both, onlyInComparison: k.only_in_comparison, onlyInReference: k.only_in_reference, coverage: k.coverage });
    expect(stats(result.key)).toEqual(e.key);
    expect(result.alternatives.map((a: any) => ({ keyPairs: a.key.columns, key: stats(a.key) }))).toEqual(e.alternatives);
    expect(result.unpaired_headers.comparison.items).toEqual(e.unpaired.comparison);
    expect(result.unpaired_headers.reference.items).toEqual(e.unpaired.reference);
    expect(result.possible_pairs.items).toEqual(e.possiblePairs);
    expect(result.volatile_columns.items).toEqual(e.volatile);
    expect(result.aggregate_alternative).toBeNull();
  });
});

describe('list_files lists the new formats', () => {
  let dir: string;
  beforeAll(() => {
    dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-list2-')));
    const source = path.join(root, 'tests/data/release2/listing');
    for (const file of readdirSync(source)) copyFileSync(path.join(source, file), path.join(dir, file));
    const sheets = Object.fromEntries(Object.entries(spreadsheets.workbook as Record<string, any[][]>).map(([name, rows]) => [name, { rows }]));
    writeWorkbook(path.join(dir, 'f.ods'), sheets, 'ods');
    writeWorkbook(path.join(dir, 'g.xlsb'), sheets, 'xlsb');
    for (const name of ['h.ods', 'i.numbers', 'j.parquet']) writeFileSync(path.join(dir, name), 'not a file of that kind\n');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('gives each file its format and tables, and lists a damaged workbook as unreadable', () => {
    const folder = (listFiles({}, context([dir]), ALL_TOOLS).structured as any).folders[0];
    expect(folder.files.map((f: any) => [f.name, f.format, f.tables, f.unreadable !== undefined])).toEqual(listSpec.files);
    expect(folder.files.find((f: any) => f.name === 'h.ods').unreadable).toBe("Can't read this file");
  });
});
