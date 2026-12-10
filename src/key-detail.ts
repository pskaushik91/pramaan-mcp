/**
 * One key in detail (SPEC §7.6): its row in the grid, the source rows behind each side's values with their locations
 * (Pramaan's `drillDown`, §9.2), and, when the key is a duplicate key, the Duplicate Review for it (Pramaan §6.7, built
 * with Pramaan's `duplicateReview`, which needs the sheets again: they are read from the run's source files).
 */
import { duplicateReview, type Results, type Side } from '../vendor/pramaan/src/engine/index';
import { drillDown, valueText } from '../vendor/pramaan/src/ui/state/results';
import { labelOf } from '../vendor/pramaan/src/ui/state/labels';
import type { ToolContext } from './context';
import { ToolError } from './errors';
import { cutValue } from './render';
import { gridRowOut, exceptionOut, locationOf, type ExceptionOut, type GridRowOut } from './results-view';
import { sourcesChanged, type StoredRun } from './runs';
import { loadTable, type FormatName } from './tables';

export interface SourceRowsOut {
  side: Side;
  label: string;
  aggregated: boolean;
  /** The compare headers of this side, in Compare Pairs order. */
  columns: string[];
  functions: (string | null)[];
  rows: { location: string; key: string; values: string[] }[];
  /** How many rows the side has for the key, when `rows` was cut. */
  rows_total?: number;
  /** The values compared for the key: the aggregated results on an aggregated side; null when the side has no row. */
  result: string[] | null;
}

export interface DuplicateReviewOut {
  columns: string[];
  rows: { side: Side; location: string; values: (string | null)[] }[];
  total_rows: number;
  /** Per column: true when it stays the same in every row of the key (Pramaan §6.7). */
  same: boolean[];
}

export interface DetailOut {
  key: string;
  status: 'Found' | 'Only in Comparison' | 'Only in Reference' | 'Duplicate';
  grid_row: GridRowOut | null;
  exception: ExceptionOut | null;
  source_rows: SourceRowsOut[];
  duplicate_review: DuplicateReviewOut | null;
}

const REVIEW_ROWS_CAP = 30;

function sourceRowsOf(run: StoredRun, key: string): SourceRowsOut[] {
  const { results, labels } = run;
  const grid = results.grid.find((row) => row.key === key);
  if (grid) {
    return drillDown(results, grid, labels).sides.map((side) => ({
      side: side.side,
      label: side.label,
      aggregated: side.aggregated,
      columns: side.columns,
      functions: side.functions,
      rows: side.rows.map((row) => ({ location: locationOf(row.row, run.sources[side.side === 'Comparison' ? 'comparison' : 'reference'].locations), key: cutValue(row.key), values: row.values.map((v) => cutValue(valueText(v))) })),
      result: side.result === null ? null : side.result.map((v) => cutValue(valueText(v))),
    }));
  }
  const exception = results.exceptions.find((row) => row.key === key);
  const duplicate = results.duplicates.find((row) => row.displayedKey === key);
  const compositeKey = exception?.compositeKey ?? duplicate?.compositeKey;
  return (['Comparison', 'Reference'] as const).map((side) => {
    const pick = side === 'Comparison' ? 'comparison' : 'reference';
    const resultsSide = results[pick];
    const rows = compositeKey === undefined ? [] : resultsSide.rows.filter((row) => row.compositeKey === compositeKey);
    return {
      side,
      label: labelOf(side, labels),
      aggregated: resultsSide.aggregated,
      columns: resultsSide.compareColumns.map((c) => resultsSide.headers[c]!),
      functions: results.setup.comparePairs.map((pair) => (resultsSide.aggregated ? pair.function : null)),
      rows: rows.map((row) => ({ location: locationOf(row.row, run.sources[pick].locations), key: cutValue(row.displayedKey), values: row.values.map((v) => cutValue(valueText(v))) })),
      result: side === 'Reference' && exception ? exception.values.map((v) => cutValue(valueText(v.reference))) : null,
    };
  });
}

function reviewOf(run: StoredRun, key: string, context: ToolContext): DuplicateReviewOut | null {
  if (!run.results.duplicates.some((row) => row.displayedKey === key) || sourcesChanged(run)) return null;
  try {
    const load = (side: 'comparison' | 'reference') => {
      const source = run.sources[side];
      const table = loadTable(
        { file: source.path, sheet: source.table, format: source.format as FormatName, ...(source.delimiter ? { delimiter: source.delimiter as never } : {}), ...(source.records !== undefined ? { records: source.records } : {}), ...(source.layout !== undefined ? { layout: source.layout } : {}) },
        context,
      );
      return { sheet: table.sheet, aggregation: run.setup[side].aggregation, duplicateHandling: run.setup[side].duplicateHandling, filters: run.setup[side].filters };
    };
    const review = duplicateReview({
      comparison: load('comparison'),
      reference: load('reference'),
      keyPairs: run.setup.keyPairs,
      comparePairs: run.setup.comparePairs,
      settings: { threshold: run.setup.threshold, ignoreSign: run.setup.ignoreSign },
    });
    const found = review?.keys.find((candidate) => candidate.displayedKey === key);
    if (!review || !found) return null;
    return {
      columns: review.columns.map((column) => cutValue(column.label)),
      rows: found.rows.slice(0, REVIEW_ROWS_CAP).map((row) => ({
        side: row.side,
        location: locationOf(row.row, run.sources[row.side === 'Comparison' ? 'comparison' : 'reference'].locations),
        values: row.values.map((value) => (value === null ? null : cutValue(valueText(value)))),
      })),
      total_rows: found.rows.length,
      same: found.same,
    };
  } catch (error) {
    if (error instanceof ToolError) return null;
    throw error;
  }
}

/** The key in detail, or null when the run has no key with exactly this displayed key. */
export function keyDetail(run: StoredRun, key: string, context: ToolContext): DetailOut | null {
  const results: Results = run.results;
  const grid = results.grid.find((row) => row.key === key) ?? null;
  const exception = results.exceptions.find((row) => row.key === key) ?? null;
  const duplicate = results.duplicates.some((row) => row.displayedKey === key);
  if (grid === null && exception === null && !duplicate) return null;
  return {
    key: cutValue(key),
    status: grid ? grid.keyStatus : exception ? 'Only in Reference' : 'Duplicate',
    grid_row: grid ? gridRowOut(results, grid, run.labels, 'all') : null,
    exception: exception ? exceptionOut(exception, run.sources.reference.locations) : null,
    source_rows: sourceRowsOf(run, key),
    duplicate_review: reviewOf(run, key, context),
  };
}
