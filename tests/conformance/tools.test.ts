/**
 * Engine conformance through the tools (SPEC §13, Phase 2): every Pramaan scenario that Pramaan's `test-data/` describes is
 * run with `compare` on its own setup file, and `get_results` is walked page by page. What the tools return must equal
 * Pramaan's `test-data/expected/`: statuses, All Match, every compare value as displayed, source rows, duplicates,
 * exceptions, data issues and the Summary counts. Blocked runs must give a tool error with Pramaan's own messages.
 * Expected results are never changed to make a test pass.
 */
import { cpSync, existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allRuns, expectedFiles, testDataFolder } from '../support/conformance';
import { expectedResultsShape, findRunExpectation } from '../../vendor/pramaan/tests/engine/harness';
import type { RunExpectation } from '../../vendor/pramaan/scripts/test-data/expected-schema';
import { ToolError } from '../../src/errors';
import { cutValue } from '../../src/render';
import { session } from '../support/session';
import type { GetResultsOutput } from '../../src/schemas';

type Full = Extract<RunExpectation, { scope: 'full' }>;

/**
 * A setup file names its files relative to its own folder (SPEC §5.1), and Pramaan's test setups sit in `setups/` while their
 * files are one level up. So the tests copy `test-data/` (2 MB) to a temporary folder and put each setup beside the files.
 */
let work: string;
beforeAll(() => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-scenarios-')));
  cpSync(testDataFolder, work, { recursive: true });
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

function setupFileOf(run: string): string {
  const inSetups = path.join(work, 'setups', `${run}.pramaan.json`);
  const source = existsSync(inSetups) ? inSetups : path.join(work, `${run}.pramaan.json`);
  const beside = path.join(work, `run-${run}.pramaan.json`);
  cpSync(source, beside);
  return beside;
}

/** Every row of a section, by walking its pages. */
function walk(s: ReturnType<typeof session>, runId: string, section: GetResultsOutput['section']): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  let cursor: string | null = null;
  do {
    const page: GetResultsOutput = s.results({ run_id: runId, section, limit: 200, ...(cursor ? { cursor } : {}) }).structured;
    rows.push(...(page.rows as Record<string, unknown>[]));
    cursor = page.next_cursor;
  } while (cursor !== null);
  return rows;
}

const resolve = (expectation: RunExpectation): RunExpectation =>
  expectation.scope === 'sameResultsAs' ? resolve(findRunExpectation(expectation.sameResultsAs, expectedFiles)) : expectation;

describe.each(allRuns)('$id run $name through the tools', ({ run: expectation, name }) => {
  const target = resolve(expectation);
  it(`gives ${target.scope === 'blocked' ? 'the validation failures' : 'the expected results'}`, async () => {
    const s = session([work]);
    if (target.scope === 'blocked') {
      let message = '';
      try {
        await s.compare({ setup_file: setupFileOf(name) });
      } catch (error) {
        expect(error).toBeInstanceOf(ToolError);
        message = (error as ToolError).message;
      }
      expect(message, 'a blocked run is a tool error').not.toBe('');
      for (const want of target.validation) {
        for (const text of want.mustMention) expect(message.toLowerCase()).toContain(text.toLowerCase());
        if (want.message !== undefined) expect(message).toContain(want.message);
      }
      expect(s.store.size).toBe(0);
      return;
    }
    const out = (await s.compare({ setup_file: setupFileOf(name), on_duplicates: 'proceed' })).structured;
    expect(out.status).toBe('completed');
    const id = out.run_id!;
    if (target.scope === 'summary') {
      const e = target.summary as { found: number; onlyInComparison: number; onlyInReference: number; allMatchFalse: number };
      expect(out.summary!.found).toBe(e.found);
      expect(out.summary!.only_in_comparison).toBe(e.onlyInComparison);
      expect(out.summary!.only_in_reference).toBe(e.onlyInReference);
      expect(out.summary!.all_match_false).toBe(e.allMatchFalse);
      return;
    }
    const full = target as Full;
    const expected = expectedResultsShape(full, 'display');
    const grid = walk(s, id, 'grid') as { key: string; key_status: string; duplicate_note: string; all_match: boolean | null; columns: { column: string; reference: string | null; comparison: string; match: boolean | null; detail?: unknown }[]; source_rows: { comparison: number[]; reference: number[] } }[];
    expect(grid.map((r) => r.key)).toEqual(expected.grid.map((r) => r.key));
    expect(grid.map((r) => r.key_status)).toEqual(expected.grid.map((r) => r.keyStatus));
    expect(grid.map((r) => r.all_match)).toEqual(expected.grid.map((r) => (typeof r.allMatch === 'boolean' ? r.allMatch : null)));
    // The engine words a note with the side names; the tools word it with the side labels, as the app does (Pramaan §2).
    const labelled = (note: string) => note.replace(/\b(Comparison|Reference): /g, (_, side: string) => `${side === 'Comparison' ? out.sides.comparison : out.sides.reference}: `);
    expect(grid.map((r) => r.duplicate_note)).toEqual(expected.grid.map((r) => labelled(r.duplicateNote)));
    expect(grid.map((r) => r.columns.map((c) => [c.column, c.match]))).toEqual(expected.grid.map((r) => r.columns.map((c) => [c.column, c.match])));
    expect(grid.map((r) => r.source_rows)).toEqual(expected.grid.map((r) => r.sourceRows));
    // A mismatch detail on every FALSE cell and on no other (SPEC §8.4), of one of the six kinds with its fields.
    for (const row of grid) {
      for (const c of row.columns as { match: boolean | null; detail?: { kind: string; difference?: number; days?: number; reference_kind?: string; comparison_kind?: string } }[]) {
        expect(c.detail !== undefined, `${row.key}: detail only on FALSE`).toBe(c.match === false);
        if (!c.detail) continue;
        expect(['number', 'date', 'text', 'blank', 'type', 'error']).toContain(c.detail.kind);
        if (c.detail.kind === 'number') expect(typeof c.detail.difference).toBe('number');
        if (c.detail.kind === 'date') expect(Number.isInteger(c.detail.days)).toBe(true);
        if (c.detail.kind === 'type') expect([c.detail.reference_kind, c.detail.comparison_kind].every((k) => typeof k === 'string')).toBe(true);
      }
    }
    // Every compare value as displayed (a cell longer than 120 characters is cut, with its full length: SPEC §8.2).
    const shown = (value: unknown) => (value === null ? null : cutValue(String(value)));
    expect(grid.map((r) => r.columns.map((c) => [c.reference, c.comparison]))).toEqual(expected.grid.map((r) => r.columns.map((c) => [shown(c.reference), shown(c.comparison)])));
    expect(out.summary!.all_match_false).toBe(expected.summary.allMatchFalse);
    expect(out.summary!.found).toBe(expected.summary.found);
    expect(out.summary!.only_in_comparison).toBe(expected.summary.onlyInComparison);
    expect(out.summary!.only_in_reference).toBe(expected.summary.onlyInReference);
    expect(out.sections!.grid).toBe(expected.grid.length);
    expect(out.sections!.exceptions).toBe(expected.exceptions.length);
    expect(out.sections!.duplicates).toBe(expected.duplicates.length);
    expect(out.sections!.data_issues).toBe(expected.dataIssues.length);
    expect((walk(s, id, 'exceptions') as { key: string; source_rows: number[] }[]).map((r) => [r.key, r.source_rows])).toEqual(expected.exceptions.map((r) => [r.key, r.sourceRows]));
    expect(walk(s, id, 'duplicates').map((r) => r.key).sort()).toEqual(expected.duplicates.map((r) => r.displayedKey).sort());
    expect(walk(s, id, 'data_issues')).toHaveLength(expected.dataIssues.length);
  });
});
