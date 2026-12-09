/**
 * Phase 1 gate G6, the Budget and paging suite (SPEC §8.1 to §8.3): at 4,000, 24,000 and 100,000 characters every result
 * stays within the budget, a list that is cut says so with `total`, `returned` and `next_cursor`, paging covers every item
 * exactly once, and a cursor from another call or from before a file changed is refused. Expectations: budget.json.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sizeOf } from '../../src/budget';
import { describeSheetOutput, listFilesOutput, suggestSetupOutput } from '../../src/schemas';
import { describeSheet } from '../../src/tools/describe-sheet';
import { listFiles } from '../../src/tools/list-files';
import { suggestSetup } from '../../src/tools/suggest-setup';
import { ALL_TOOLS, context, root } from '../support/tools';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/discovery/budget.json'), 'utf8'));
const pad = (n: number, width = 3): string => String(n).padStart(width, '0');

let dir: string;
beforeAll(() => {
  dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-budget-')));
  // wide.csv: 150 columns, 3 rows, col_<n> headers, v<r>_<n> values.
  const w = spec.describeSheet.wideTable;
  const header = Array.from({ length: w.columns }, (_, i) => `col_${pad(i + 1)}`).join(',');
  const rows = Array.from({ length: w.dataRows }, (_, r) => Array.from({ length: w.columns }, (_, i) => `v${r + 1}_${i + 1}`).join(','));
  writeFileSync(path.join(dir, 'wide.csv'), [header, ...rows].join('\n') + '\n');
  // 230 small files.
  mkdirSync(path.join(dir, 'many'));
  for (let i = 1; i <= spec.listFiles.files; i++) writeFileSync(path.join(dir, 'many', `f${pad(i)}.csv`), 'k\n1\n');
  // The two 400-column tables for suggest_setup.
  const s = spec.suggestSetup.wideTable;
  const sHeader = Array.from({ length: s.columns }, (_, i) => `col_${pad(i + 1)}`).join(',');
  for (const name of ['c.csv', 'r.csv']) {
    const sRows = Array.from({ length: s.dataRows }, (_, r) => Array.from({ length: s.columns }, (_, i) => (i === 0 ? `k${r + 1}` : `x${r + 1}_${i + 1}`)).join(','));
    writeFileSync(path.join(dir, name), [sHeader, ...sRows].join('\n') + '\n');
  }
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.each(spec.budgets as number[])('at a budget of %i characters', (budget) => {
  const ctx = () => context([dir], { maxResultChars: budget });

  it('describe_sheet pages through every column once, each page within the budget', () => {
    const headers: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    let previousTotal = -1;
    do {
      const out = describeSheet({ file: 'wide.csv', cursor }, ctx(), ALL_TOOLS);
      const structured = describeSheetOutput.parse(out.structured);
      expect(sizeOf(out)).toBeLessThanOrEqual(budget);
      expect(structured.total).toBe(spec.describeSheet.wideTable.columns);
      expect(structured.returned).toBe(structured.columns.length);
      expect(structured.returned).toBeGreaterThan(0);
      expect(structured.returned).toBeLessThanOrEqual(spec.describeSheet.maxProfilesPerPage);
      if (previousTotal >= 0) expect(structured.total).toBe(previousTotal);
      previousTotal = structured.total;
      headers.push(...structured.columns.map((c) => c.header));
      cursor = structured.next_cursor ?? undefined;
      expect(structured.next_cursor === null).toBe(headers.length === structured.total);
      if (structured.next_cursor !== null) expect(out.text).toContain('next_cursor');
      pages++;
    } while (cursor !== undefined && pages < 200);
    expect(headers).toEqual(Array.from({ length: spec.describeSheet.wideTable.columns }, (_, i) => `col_${pad(i + 1)}`));
    if (budget === 100000) expect(pages).toBe(spec.describeSheet.pagesAt100000.length);
  });

  it('describe_sheet says when the budget, not the page cap, cut a page', () => {
    const out = describeSheet({ file: 'wide.csv' }, ctx(), ALL_TOOLS);
    const structured = describeSheetOutput.parse(out.structured);
    expect(structured.budget_limited).toBe(structured.returned < Math.min(spec.describeSheet.maxProfilesPerPage, structured.total));
  });

  it('list_files pages through every file once, each page within the budget', () => {
    const names: string[] = [];
    const pageSizes: number[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const out = listFiles({ folder: 'many', cursor }, ctx(), ALL_TOOLS);
      const structured = listFilesOutput.parse(out.structured);
      expect(sizeOf(out)).toBeLessThanOrEqual(budget);
      expect(structured.total).toBe(spec.listFiles.files);
      const files = structured.folders.flatMap((f) => f.files);
      expect(structured.returned).toBe(files.length);
      expect(files.length).toBeLessThanOrEqual(spec.listFiles.maxFilesPerPage);
      names.push(...files.map((f) => f.name));
      pageSizes.push(files.length);
      cursor = structured.next_cursor ?? undefined;
      pages++;
    } while (cursor !== undefined && pages < 500);
    expect(names).toEqual(Array.from({ length: spec.listFiles.files }, (_, i) => `f${pad(i + 1)}.csv`));
    if (budget === 100000) expect(pageSizes).toEqual(spec.listFiles.pagesAt100000);
  });

  it('suggest_setup keeps its fixed parts and cuts only the lists, saying what it cut', () => {
    const out = suggestSetup({ comparison: { file: 'c.csv' }, reference: { file: 'r.csv' } }, ctx(), ALL_TOOLS);
    const structured = suggestSetupOutput.parse(out.structured);
    expect(sizeOf(out)).toBeLessThanOrEqual(budget);
    expect(structured.confidence).toBe('high');
    expect(structured.reasons.length).toBeGreaterThan(0);
    expect(structured.key?.columns).toEqual([{ comparison: 'col_001', reference: 'col_001' }]);
    expect(structured.setup?.keyPairs).toEqual([{ comparison: 'col_001', reference: 'col_001' }]);
    expect(structured.sides).toEqual({ comparison: 'c', reference: 'r' }); // Pramaan's side labels (the CSV sheet names here)
    expect(structured.next_step.length).toBeGreaterThan(0);
    const compareCount = structured.setup?.comparePairs?.length ?? 0;
    if (structured.compare_pairs_omitted) {
      expect(structured.setup?.comparePairs).toBeUndefined();
      expect(out.text).toContain('omitted');
    } else {
      expect(compareCount).toBe(spec.suggestSetup.wideTable.columns - 1);
    }
  });
});

describe('cursors', () => {
  const ctx = () => context([dir], { maxResultChars: 4000 });
  const first = () => (describeSheetOutput.parse(describeSheet({ file: 'wide.csv' }, ctx(), ALL_TOOLS).structured).next_cursor)!;

  it('a cursor is refused for other arguments, another tool, and text that is not a cursor', () => {
    const cursor = first();
    expect(() => describeSheet({ file: 'wide.csv', columns: ['col_001', 'col_002'], cursor }, ctx(), ALL_TOOLS)).toThrow(new RegExp(spec.cursor.mismatchedErrorContains[0]));
    expect(() => listFiles({ folder: 'many', cursor }, ctx(), ALL_TOOLS)).toThrow(/cursor/);
    expect(() => describeSheet({ file: 'wide.csv', cursor: 'not-a-cursor' }, ctx(), ALL_TOOLS)).toThrow(/cursor/);
    expect(() => describeSheet({ file: 'wide.csv', cursor: 'pm1.%%%' }, ctx(), ALL_TOOLS)).toThrow(/cursor/);
  });

  it('a cursor is refused once the file has changed', () => {
    const file = path.join(dir, 'changing.csv');
    writeFileSync(file, readFileSync(path.join(dir, 'wide.csv')));
    const cursor = describeSheetOutput.parse(describeSheet({ file: 'changing.csv' }, ctx(), ALL_TOOLS).structured).next_cursor!;
    const later = new Date(Date.now() + 5000);
    utimesSync(file, later, later);
    expect(() => describeSheet({ file: 'changing.csv', cursor }, ctx(), ALL_TOOLS)).toThrow(new RegExp(spec.cursor.changedFileErrorContains[0]));
  });
});
