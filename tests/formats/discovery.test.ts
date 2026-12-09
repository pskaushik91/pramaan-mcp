/**
 * describe_sheet and suggest_setup on JSON and JSON Lines (Phase 3 "their parts of describe_sheet and suggest_setup";
 * SPEC §7.2, §7.3, §6.4). Expectations: tests/expected/formats/describe.json and suggest.json, written by hand first.
 */
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors';
import { describeSheetOutput, suggestSetupOutput } from '../../src/schemas';
import { describeSheet } from '../../src/tools/describe-sheet';
import { suggestSetup } from '../../src/tools/suggest-setup';
import { ALL_TOOLS, context, root } from '../support/tools';

const read = (name: string) => JSON.parse(readFileSync(path.join(root, 'tests/expected/formats', name), 'utf8'));
const describeSpec = read('describe.json');
const suggestSpec = read('suggest.json');
const run = (args: Parameters<typeof describeSheet>[0], folders = [root]) => describeSheet(args, context(folders), ALL_TOOLS);
const at = (file: string) => path.join(root, file);

describe('describe_sheet on JSON and JSON Lines', () => {
  it.each(Object.entries(describeSpec.cases as Record<string, any>))('%s', (_name, c) => {
    const out = run({ file: at(c.file), ...c.options });
    const structured = describeSheetOutput.parse(out.structured);
    const e = c.expect;
    expect(structured).toMatchObject({ format: e.format, sheet: e.sheet, tables: e.tables, data_rows: e.dataRows, delimiter: e.delimiter, hidden_rows: null, merged_cells_note: null });
    expect(structured.records_from ?? null).toEqual(e.recordsFrom);
    expect(structured.duplicate_members).toEqual(e.duplicateMembers);
    expect(structured.duplicate_members_total).toBe(e.duplicateMembers.length);
    for (const text of e.textContains as string[]) expect(out.text).toContain(text);

    if (e.columns) {
      expect(structured.columns).toHaveLength(e.columns.length);
      e.columns.forEach((expected: any, i: number) => {
        const column = structured.columns[i]!;
        expect({ column: column.column, header: column.header }).toEqual({ column: expected.column, header: expected.header });
        const p = column.profile;
        expect({ nonBlank: p.non_blank, distinct: p.distinct, unique: p.unique, numbers: p.numbers, dates: p.dates, text: p.text, blanks: p.blanks, errors: p.errors, longNumbers: p.long_numbers, timeOfDay: p.time_of_day, nulls: p.nulls, missing: p.missing, examples: p.examples }).toEqual(expected.profile);
      });
    } else {
      expect(structured.columns.map((c) => [c.header, c.column])).toEqual(e.headersAndPaths);
      expect(structured.columns.map((c) => [c.profile.nulls, c.profile.missing])).toEqual(e.nullsAndMissing);
      if (e.repeatedHeaders) expect(structured.columns.map((c) => c.repeated_header)).toEqual(e.repeatedHeaders);
    }
  });

  it('flags numbers longer than 15 digits only where they are numbers, not text kept for exactness', () => {
    const l = describeSpec.longNumbers;
    const structured = describeSheetOutput.parse(run({ file: at(l.file) }).structured);
    for (const [header, long] of Object.entries(l.columns as Record<string, boolean>)) {
      expect(structured.columns.find((c) => c.header === header)!.profile.long_numbers, header).toBe(long);
    }
  });

  it('gives no JSON fields for other formats', () => {
    const structured = describeSheetOutput.parse(run({ file: at('tests/data/discovery/describe/profile-basic.csv') }).structured);
    expect(structured.records_from ?? null).toBeNull();
    expect(structured.duplicate_members).toBeUndefined();
    expect(structured.columns[0]!.profile.nulls).toBeUndefined();
  });

  it.each(describeSpec.errors as { name: string; file: string; options: object; message: string }[])('$name', ({ file, options, message }) => {
    let thrown: unknown;
    try {
      run({ file, ...options });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ToolError);
    expect((thrown as ToolError).message).toBe(message);
  });
});

describe('describe_sheet pages a wide JSON file', () => {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-wide-')));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const w = read('paging.json').wide;

  const names = Array.from({ length: w.columns }, (_, c) => `m${String(c + 1).padStart(3, '0')}`);
  const records = Array.from({ length: w.records }, (_, r) => Object.fromEntries(names.map((name, c) => [name, r * 1000 + c])));
  const file = path.join(dir, 'wide.json');
  const walk = (maxResultChars: number) => {
    writeFileSync(file, JSON.stringify(records));
    const pages: ReturnType<typeof describeSheetOutput.parse>[] = [];
    for (let cursor: string | undefined; ; ) {
      const page = describeSheetOutput.parse(describeSheet({ file, ...(cursor ? { cursor } : {}) }, context([dir], { maxResultChars }), ALL_TOOLS).structured);
      pages.push(page);
      if (page.next_cursor === null) return pages;
      cursor = page.next_cursor;
    }
  };

  it('lists 60 profiles with a cursor, then the rest, every column once in order (a budget big enough for 60)', () => {
    const [first, second, third] = walk(100000);
    expect([first!.total, first!.returned]).toEqual([w.columns, w.firstPage]);
    expect(first!.next_cursor).not.toBeNull();
    expect([second!.returned, second!.next_cursor, third]).toEqual([w.secondPage, null, undefined]);
    expect([...first!.columns, ...second!.columns].map((c) => c.header)).toEqual(names);
  });

  it.each([4000, 24000])('walks every column once, in order, at a budget of %i characters', (budget) => {
    const pages = walk(budget);
    expect(pages.flatMap((page) => page.columns.map((c) => c.header))).toEqual(names);
    expect(pages.every((page) => page.returned <= 60)).toBe(true);
  });
});

describe('suggest_setup on JSON and JSON Lines', () => {
  it.each(Object.entries(suggestSpec.cases as Record<string, any>))('%s', (_name, c) => {
    const out = suggestSetup({ comparison: { file: at(c.comparison.file) }, reference: { file: at(c.reference.file) } }, context(), ALL_TOOLS);
    const result = suggestSetupOutput.parse(out.structured) as any;
    const e = c.expect;
    expect(result.confidence).toBe(e.confidence);
    expect(result.reasons.map((r: any) => (r.side ? { code: r.code, side: r.side } : { code: r.code }))).toEqual(e.reasons);
    expect(result.setup.keyPairs).toEqual(e.keyPairs);
    expect(result.setup.comparePairs.map(({ comparison, reference }: any) => ({ comparison, reference }))).toEqual(e.comparePairs);
    expect(result.setup.comparison.records ?? null).toBe(e.setupComparisonRecords);
    expect(result.setup.reference.records ?? null).toBe(e.setupReferenceRecords);
    const stats = (k: any) => ({ rows: k.rows, duplicateKeys: k.duplicate_keys, blankKeys: k.blank_keys, foundOnBoth: k.found_on_both, onlyInComparison: k.only_in_comparison, onlyInReference: k.only_in_reference, coverage: k.coverage });
    expect(stats(result.key)).toEqual(e.key);
    expect(result.alternatives.map((a: any) => ({ keyPairs: a.key.columns, key: stats(a.key) }))).toEqual(e.alternatives);
    expect(result.unpaired_headers.comparison.items).toEqual(e.unpaired.comparison);
    expect(result.unpaired_headers.reference.items).toEqual(e.unpaired.reference);
    expect(result.possible_pairs.items).toEqual(e.possiblePairs);
    expect(result.volatile_columns.items).toEqual(e.volatile);
    expect(result.aggregate_alternative).toBeNull();
  });

  it('the proposed Setup runs: it carries the records pointer that was found', () => {
    const c = suggestSpec.cases['json-with-wrapped-array-against-json-lines'];
    const out = suggestSetup({ comparison: { file: at(c.comparison.file) }, reference: { file: at(c.reference.file) } }, context(), ALL_TOOLS);
    const setup = (out.structured as any).setup;
    expect(setup.comparison).toMatchObject({ file: at(c.comparison.file), records: '/data/orders' });
    expect(out.text).toContain('"records":"/data/orders"');
  });
});
