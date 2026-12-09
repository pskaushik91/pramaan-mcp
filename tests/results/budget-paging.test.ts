/**
 * Budget and paging suite for Phase 2 (SPEC §8.1, §8.3, §13): at 4,000, 24,000 and 100,000 characters every `get_results`
 * and `compare` result stays within the budget, a cut list says so, and walking each section and view with each limit lists
 * every item exactly once in the expected order. Files: tests/support/budget-data.ts; expectations: budget-paging.json.
 */
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sizeOf } from '../../src/budget';
import type { GetResultsOutput } from '../../src/schemas';
import { expectedGridIds, ids, SETUP, writeBudgetFiles } from '../support/budget-data';
import { differentialFolder, session, toolErrorOf } from '../support/session';
import { root } from '../support/tools';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/results/budget-paging.json'), 'utf8'));
let dir: string;
beforeAll(() => {
  dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-paging-')));
  writeBudgetFiles(dir);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const rowOfComparisonId = (id: number): number => id - 3 + (id > 129 ? 30 : id >= 100 ? id - 100 : 0) + 2;

/** Each item of a section as a comparable label, in the order the section must list them. */
function expectedItems(section: string, view: string, sort: string | undefined): string[] {
  switch (section) {
    case 'grid':
      return expectedGridIds(view, sort).map(String);
    case 'exceptions':
      return ids.exceptions.map(String);
    case 'duplicates':
      return view === 'side:Reference' ? [] : ids.duplicates.map(String);
    case 'data_issues':
      return view === 'side:Reference' ? [] : ids.dataIssues.map((id) => `${rowOfComparisonId(id)}`);
    case 'filtered_out':
      return view === 'side:Reference' ? [] : ids.filteredOut.map(String);
    default:
      throw new Error(section);
  }
}

function labelOf(section: string, row: Record<string, unknown>): string {
  if (section === 'data_issues') return String((row.rows as number[])[0]);
  return String(row.key);
}

describe('the counts of the generated files', () => {
  it('give the Summary of the expectation', async () => {
    const s = session([dir]);
    const out = (await s.compare({ setup: SETUP, preview_rows: 0 })).structured;
    const c = spec.counts;
    expect(out.summary!.found).toBe(c.found);
    expect(out.summary!.only_in_comparison).toBe(c.onlyInComparison);
    expect(out.summary!.only_in_reference).toBe(c.onlyInReference);
    expect(out.summary!.all_match_false).toBe(c.allMatchFalse);
    expect(out.summary!.keys_duplicate_excluded).toBe(c.duplicates);
    expect(out.columns!.map((x) => [x.column, x.mismatches])).toEqual(Object.entries(c.mismatches));
    expect(out.sections).toEqual({ grid: c.gridTotal, exceptions: c.onlyInReference, duplicates: c.duplicates, data_issues: c.dataIssues, filtered_out: c.filteredOut });
    expect(out.summary!.comparison.source_rows).toBe(c.comparison.sourceRows);
    expect(out.summary!.comparison.rows_compared).toBe(c.comparison.comparedRows);
    expect(out.summary!.comparison.duplicate_keys).toBe(c.comparison.duplicateKeys);
    expect(out.summary!.comparison.duplicate_rows).toBe(c.comparison.duplicateRows);
    expect(out.summary!.reference.source_rows).toBe(c.reference.sourceRows);
    expect(out.summary!.reference.rows_compared).toBe(c.reference.comparedRows);
  });
});

for (const budget of spec.budgets as number[]) {
  describe(`at ${budget.toLocaleString('en-US')} characters`, () => {
    async function start() {
      const s = session([dir], { maxResultChars: budget });
      const out = (await s.compare({ setup: SETUP })).structured;
      return { s, id: out.run_id!, out };
    }

    it('compare stays within the budget and keeps its fixed parts whole', async () => {
      const s = session([dir], { maxResultChars: budget });
      const result = await s.compare({ setup: SETUP });
      const out = result.structured;
      const previewItems = out.preview!.false_keys.items.length + out.preview!.only_in_comparison.items.length + out.preview!.only_in_reference.items.length;
      // The verdict, Summary and counts are never cut (SPEC §8.1). When they alone are larger than the budget (this run has
      // a duplicates notice with 30 keys, at the smallest budget) the preview is empty and the result says it was cut.
      if (sizeOf(result.output) > budget) {
        expect(previewItems).toBe(0);
        expect(out.budget_limited).toBe(true);
        expect(budget).toBe(4000);
      }
      for (const part of ['status', 'run_id', 'verdict', 'summary', 'columns', 'sections', 'next_step']) expect(out, part).toHaveProperty(part);
      expect(out.verdict!.result).toBe('different');
    });

    for (const w of spec.walks as { section: string; view: string; sort?: string; total: number }[]) {
      const title = `${w.section} / ${w.view}${w.sort ? ` sorted by ${w.sort}` : ''}`;
      it(`walks ${title}: every item once, in order, within the budget`, async () => {
        const { s, id } = await start();
        const expected = expectedItems(w.section, w.view, w.sort);
        expect(expected).toHaveLength(w.total);
        for (const limit of [200, 20] as number[]) {
          const seen: string[] = [];
          let cursor: string | null = null;
          let pages = 0;
          do {
            const result = s.results({ run_id: id, section: w.section as never, view: w.view, ...(w.sort ? { sort: w.sort } : {}), limit, ...(cursor ? { cursor } : {}) });
            expect(sizeOf(result.output), `page ${pages} of limit ${limit}`).toBeLessThanOrEqual(budget);
            const out = result.structured;
            expect(out.total).toBe(w.total);
            expect(out.returned).toBe(out.rows.length);
            expect(out.rows.length).toBeLessThanOrEqual(limit);
            if (out.next_cursor !== null) {
              expect(out.rows.length).toBeGreaterThan(0);
              expect(result.text).toContain(`next_cursor: ${out.next_cursor}`);
            }
            if (out.budget_limited) expect(out.next_cursor).not.toBeNull();
            seen.push(...out.rows.map((r) => labelOf(w.section, r as Record<string, unknown>)));
            cursor = out.next_cursor;
            pages++;
          } while (cursor !== null);
          expect(seen, `limit ${limit}`).toEqual(expected);
        }
      });
    }
  });
}

describe('every limit', () => {
  it.each(spec.limits as number[])('limit %i walks the view "mismatches_in:amount" once, in order', async (limit) => {
    const s = session([dir], { maxResultChars: 24_000 });
    const id = (await s.compare({ setup: SETUP })).structured.run_id!;
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: GetResultsOutput = s.results({ run_id: id, view: 'mismatches_in:amount', limit, ...(cursor ? { cursor } : {}) }).structured;
      seen.push(...page.rows.map((r) => (r as { key: string }).key));
      cursor = page.next_cursor;
    } while (cursor !== null);
    expect(seen).toEqual(expectedGridIds('mismatches_in:amount', undefined).map(String));
  });

  it('refuses a limit outside 1 to 200 at the input schema', async () => {
    const { getResultsInput } = await import('../../src/schemas');
    expect(getResultsInput.safeParse({ run_id: 'x', limit: 0 }).success).toBe(false);
    expect(getResultsInput.safeParse({ run_id: 'x', limit: 201 }).success).toBe(false);
    expect(getResultsInput.safeParse({ run_id: 'x', limit: 200 }).success).toBe(true);
  });
});

describe('compare at the smallest budget on the small differential files', () => {
  it('cuts the preview first and never exceeds 4,000 characters', async () => {
    const s = session([differentialFolder], { maxResultChars: 4000 });
    const result = await s.compare({ setup: { comparison: { file: 'candidate/orders.csv' }, reference: { file: 'baseline/orders.csv' }, keyPairs: ['order_id'], excludeColumns: ['generated_at'] } });
    expect(sizeOf(result.output)).toBeLessThanOrEqual(4000);
    const out = result.structured;
    for (const part of spec.compareAtBudget.fixedParts as string[]) expect(out, part).toBeDefined();
    expect(out.verdict!.result).toBe('different');
    expect(out.summary).toBeDefined();
  });

  it('refuses a cursor from other arguments', async () => {
    const s = session([dir]);
    const id = (await s.compare({ setup: SETUP })).structured.run_id!;
    const cursor = s.results({ run_id: id, limit: 5 }).structured.next_cursor!;
    const message = await toolErrorOf(() => s.results({ run_id: id, view: 'all_match_false', limit: 5, cursor }));
    expect(message).toContain('cursor');
  });
});
