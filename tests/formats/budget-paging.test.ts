/**
 * Budget and paging suite extended to JSON and JSON Lines (SPEC §8.1, §8.3, §18.3). The budget data of Phase 2 is written
 * as JSON and as JSON Lines and compared with the same Setup: every count and every page walk equals the CSV expectation
 * (tests/expected/results/budget-paging.json), because a format changes no result; only the location text differs
 * (tests/expected/formats/paging.json).
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sizeOf } from '../../src/budget';
import { expectedGridIds, ids, writeBudgetFiles } from '../support/budget-data';
import { session } from '../support/session';
import { root } from '../support/tools';

const csvSpec = JSON.parse(readFileSync(path.join(root, 'tests/expected/results/budget-paging.json'), 'utf8'));
const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/paging.json'), 'utf8'));

const folders = { json: '', jsonl: '' };
let temp: string;
beforeAll(() => {
  temp = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-json-paging-')));
  const csv = path.join(temp, 'csv');
  writeBudgetFiles(csv);
  for (const format of ['json', 'jsonl'] as const) {
    const folder = path.join(temp, format);
    mkdirSync(folder);
    for (const side of ['reference', 'comparison']) {
      const [, ...lines] = readFileSync(path.join(csv, `${side}.csv`), 'utf8').trim().split('\n');
      const records = lines.map((line) => {
        const [id, amount, label] = line.split(',');
        return { id: Number(id), amount: Number(amount), label };
      });
      writeFileSync(path.join(folder, `${side}.${format}`), format === 'json' ? JSON.stringify(records, null, 1) : `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
    }
    folders[format] = folder;
  }
});
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const setupFor = (format: 'json' | 'jsonl') => ({
  comparison: { file: `comparison.${format}`, filters: [{ column: 'label', condition: 'Does not contain' as const, values: ['item-50'] }] },
  reference: { file: `reference.${format}` },
  keyPairs: ['id'],
});

const rowOfComparisonId = (id: number): number => id - 3 + (id > 129 ? 30 : id >= 100 ? id - 100 : 0) + 2;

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
const labelOf = (section: string, row: Record<string, unknown>): string => (section === 'data_issues' ? String((row.rows as number[])[0]) : String(row.key));

for (const format of ['json', 'jsonl'] as const) {
  describe(`the budget data as ${format}`, () => {
    it('gives the counts of the CSV expectation', async () => {
      const out = (await session([folders[format]]).compare({ setup: setupFor(format), preview_rows: 0 })).structured;
      const c = csvSpec.counts;
      expect(out.summary!.found).toBe(c.found);
      expect(out.summary!.only_in_comparison).toBe(c.onlyInComparison);
      expect(out.summary!.only_in_reference).toBe(c.onlyInReference);
      expect(out.summary!.all_match_false).toBe(c.allMatchFalse);
      expect(out.summary!.keys_duplicate_excluded).toBe(c.duplicates);
      expect(out.columns!.map((x) => [x.column, x.mismatches])).toEqual(Object.entries(c.mismatches));
      expect(out.sections).toEqual({ grid: c.gridTotal, exceptions: c.onlyInReference, duplicates: c.duplicates, data_issues: c.dataIssues, filtered_out: c.filteredOut });
      expect(out.summary!.comparison.source_rows).toBe(c.comparison.sourceRows);
      expect(out.summary!.comparison.rows_compared).toBe(c.comparison.comparedRows);
      expect(out.summary!.reference.rows_compared).toBe(c.reference.comparedRows);
    });

    for (const budget of spec.budgets as number[]) {
      for (const w of csvSpec.walks as { section: string; view: string; sort?: string; total: number }[]) {
        it(`at ${budget} characters walks ${w.section} / ${w.view}${w.sort ? ` sorted by ${w.sort}` : ''}: every item once, in order, within the budget`, async () => {
          const s = session([folders[format]], { maxResultChars: budget });
          const id = (await s.compare({ setup: setupFor(format) })).structured.run_id!;
          const expected = expectedItems(w.section, w.view, w.sort);
          expect(expected).toHaveLength(w.total);
          const seen: string[] = [];
          let cursor: string | null = null;
          do {
            const result = s.results({ run_id: id, section: w.section as never, view: w.view, ...(w.sort ? { sort: w.sort } : {}), limit: 200, ...(cursor ? { cursor } : {}) });
            expect(sizeOf(result.output)).toBeLessThanOrEqual(budget);
            const out = result.structured;
            expect(out.total).toBe(w.total);
            if (out.budget_limited) expect(out.next_cursor).not.toBeNull();
            seen.push(...out.rows.map((r) => labelOf(w.section, r as Record<string, unknown>)));
            cursor = out.next_cursor;
          } while (cursor !== null);
          expect(seen).toEqual(expected);
        });
      }
    }

    it("names a data issue's row in the format's terms, and keeps the engine row", async () => {
      const s = session([folders[format]], { maxResultChars: 100_000 });
      const id = (await s.compare({ setup: setupFor(format) })).structured.run_id!;
      const result = s.results({ run_id: id, section: 'data_issues', limit: 200 });
      const rows = result.structured.rows as { rows: number[]; locations?: string[] }[];
      const first = rows.find((r) => r.rows[0] === spec.locations.engineRow)!;
      expect(first.locations).toEqual([spec.locations[format]]);
      expect(result.text).toContain(spec.locations[format]);
      expect(rows.every((r) => r.locations !== undefined && r.locations.length === r.rows.length)).toBe(true);
    });
  });
}
