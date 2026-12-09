/**
 * Phase 1 criterion 2 for describe_sheet and criterion 5: the profile of each column equals the hand-written profiles in
 * tests/expected/discovery/describe.json; messages Pramaan words equal Pramaan's strings.
 */
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors';
import { describeSheetOutput } from '../../src/schemas';
import { describeSheet } from '../../src/tools/describe-sheet';
import { ALL_TOOLS, context, root } from '../support/tools';
import { writeWorkbook } from '../support/workbook';
import { readSheet, UNREADABLE_MESSAGE } from '../../vendor/pramaan/src/engine/index';
import { mergedCellsNote } from '../../vendor/pramaan/src/ui/state/messages';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/discovery/describe.json'), 'utf8'));
const run = (args: Parameters<typeof describeSheet>[0], folders = [root]) => describeSheet(args, context(folders), ALL_TOOLS);

interface ExpectedColumn {
  column: string;
  header: string;
  blankHeader: boolean;
  repeatedHeader: boolean;
  profile: Record<string, unknown> & { examples?: string[] };
}

function checkColumns(structured: ReturnType<typeof describeSheetOutput.parse>, expectedColumns: ExpectedColumn[]): void {
  expect(structured.columns).toHaveLength(expectedColumns.length);
  expectedColumns.forEach((e, i) => {
    const c = structured.columns[i]!;
    expect({ column: c.column, header: c.header, blankHeader: c.blank_header, repeatedHeader: c.repeated_header }).toEqual({ column: e.column, header: e.header, blankHeader: e.blankHeader, repeatedHeader: e.repeatedHeader });
    const p = c.profile;
    expect({ nonBlank: p.non_blank, distinct: p.distinct, unique: p.unique, numbers: p.numbers, dates: p.dates, text: p.text, blanks: p.blanks, errors: p.errors, longNumbers: p.long_numbers, timeOfDay: p.time_of_day }).toEqual(
      Object.fromEntries(Object.entries(e.profile).filter(([key]) => key !== 'examples')),
    );
    if (e.profile.examples !== undefined) expect(p.examples).toEqual(e.profile.examples);
  });
}

describe('describe_sheet profiles of CSV files', () => {
  for (const [name, c] of Object.entries(spec.cases as Record<string, { file: string; format: string; sheet: string; dataRows: number; columns: ExpectedColumn[] }>)) {
    it(name, () => {
      const out = run({ file: c.file });
      const structured = describeSheetOutput.parse(out.structured);
      expect(structured.format).toBe(c.format);
      expect(structured.sheet).toBe(c.sheet);
      expect(structured.data_rows).toBe(c.dataRows);
      expect(structured.total).toBe(c.columns.length);
      checkColumns(structured, c.columns);
      expect(out.text).toContain(c.columns[0]!.header);
    });
  }
});

describe('describe_sheet on delimited text', () => {
  it.each(spec.delimited.files as { file: string; sheet: string; delimiter: string; format: string }[])('detects the delimiter of $file', (f) => {
    const structured = describeSheetOutput.parse(run({ file: f.file }).structured);
    expect(structured).toMatchObject({ format: f.format, sheet: f.sheet, delimiter: f.delimiter, data_rows: spec.delimited.dataRows });
    expect(structured.columns.map((c) => c.header)).toEqual(spec.delimited.headers);
  });

  it('a pipe inside a comma-named .dat file is detected, and an explicit delimiter overrides detection', () => {
    const p = spec.delimited.pipeInCommaDat;
    const detected = describeSheetOutput.parse(run({ file: p.file }).structured);
    expect(detected).toMatchObject({ delimiter: p.detected.delimiter, data_rows: p.detected.dataRows });
    expect(detected.columns.map((c) => c.header)).toEqual(p.detected.headers);
    const forced = describeSheetOutput.parse(run({ file: p.file, delimiter: p.overrideComma.delimiter }).structured);
    expect(forced).toMatchObject({ delimiter: p.overrideComma.delimiter, data_rows: p.overrideComma.dataRows });
    expect(forced.columns.map((c) => c.header)).toEqual(p.overrideComma.headers);
  });

  it('reads a UTF-8 file with a byte order mark', () => {
    const b = spec.delimited.utf8BomCsv;
    const structured = describeSheetOutput.parse(run({ file: b.file }).structured);
    expect(structured.sheet).toBe(b.sheet);
    expect(structured.columns.map((c) => c.header)).toEqual(b.headers);
  });
});

describe('describe_sheet on a workbook', () => {
  let dir: string;
  beforeAll(() => {
    dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-describe-')));
    writeWorkbook(path.join(dir, spec.workbook.file), spec.workbook.sheets);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('asks for a sheet when there are several, naming them', () => {
    try {
      run({ file: spec.workbook.file }, [dir]);
      throw new Error('expected a ToolError');
    } catch (error) {
      expect(error).toBeInstanceOf(ToolError);
      for (const sheet of spec.workbook.expect.tables) expect((error as Error).message).toContain(sheet);
    }
  });

  for (const sheet of ['Data', 'Other'] as const) {
    it(`profiles ${sheet}`, () => {
      const e = spec.workbook.expect[sheet];
      const out = run({ file: spec.workbook.file, sheet }, [dir]);
      const structured = describeSheetOutput.parse(out.structured);
      expect(structured).toMatchObject({ format: e.format, sheet, tables: spec.workbook.expect.tables, data_rows: e.dataRows, hidden_rows: e.hiddenRows, merged_cells_note: e.mergedNote });
      checkColumns(structured, e.columns);
      if (e.mergedNote) expect(out.text).toContain(e.mergedNote);
    });
  }

  it('says a sheet that is not there is not there, and lists the sheets', () => {
    expect(() => run({ file: spec.workbook.file, sheet: 'Nope' }, [dir])).toThrow(/Data/);
  });
});

describe('messages Pramaan words', () => {
  let dir: string;
  beforeAll(() => {
    dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-messages-')));
    writeFileSync(path.join(dir, 'bad.xlsx'), 'this is not a workbook\n');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("an unreadable workbook gives Pramaan's own message", () => {
    expect(() => run({ file: 'bad.xlsx' }, [dir])).toThrow(UNREADABLE_MESSAGE);
  });
  it('the unreadable message is the one of the app', () => expect(UNREADABLE_MESSAGE).toBe("Can't read this file"));
  it("the merged-cells note equals the string of Pramaan's own function for the same sheet", () => {
    const wbDir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-merged-')));
    try {
      writeWorkbook(path.join(wbDir, 'book.xlsx'), spec.workbook.sheets);
      const read = readSheet('book.xlsx', new Uint8Array(readFileSync(path.join(wbDir, 'book.xlsx'))), 'Data');
      if (!read.ok) throw new Error('Pramaan could not read the test workbook');
      const note = mergedCellsNote(read.sheet);
      expect(note).not.toBeNull();
      const structured = describeSheetOutput.parse(run({ file: 'book.xlsx', sheet: 'Data' }, [wbDir]).structured);
      expect(structured.merged_cells_note).toBe(note);
    } finally {
      rmSync(wbDir, { recursive: true, force: true });
    }
  });
});

describe('column selection', () => {
  it('profiles only the named columns, in the table order, and says which were asked for', () => {
    const out = run({ file: 'vendor/pramaan/test-data/Comparison.csv', columns: ['book', 'Trade ID'] });
    const structured = describeSheetOutput.parse(out.structured);
    expect(structured.columns.map((c) => c.header)).toEqual(['Trade ID', 'Book']);
    expect(structured.total).toBe(2);
  });
  it('refuses a header the table does not have, naming it', () => {
    expect(() => run({ file: 'vendor/pramaan/test-data/Comparison.csv', columns: ['Nope'] })).toThrow(/Nope/);
  });
});
