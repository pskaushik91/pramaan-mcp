/**
 * Views over a stored run (SPEC §7.6): which rows each section of `get_results` lists, in which order, and each row as
 * the tool returns it. The engine has already compared everything; nothing here applies a comparison rule. The grid's
 * filters and key search are Pramaan's (`gridRowPasses`), the drill-down is Pramaan's `drillDown`, the Duplicates,
 * Exceptions and Data issues rows are Pramaan's lines. The mismatch detail describes a FALSE cell and never decides one.
 */
import { findHeaderColumns, normaliseHeader, type GridRow, type Results, type Side } from '../vendor/pramaan/src/engine/index';
import { dataIssueLines, duplicateLines, valueText, gridRowPasses } from '../vendor/pramaan/src/ui/state/results';
import { rowStatusText, duplicateNoteText, type SideLabels } from '../vendor/pramaan/src/ui/state/labels';
import { ToolError } from './errors';
import { isRowBased, locationOfRow, ROW_LOCATIONS, type RowLocations } from './locations';
import { mismatchDetail, numericPair, type MismatchDetail } from './mismatch';
import { cutValue } from './render';

export const SECTIONS = ['grid', 'exceptions', 'duplicates', 'data_issues', 'filtered_out'] as const;
export type SectionName = (typeof SECTIONS)[number];

export interface CellOut {
  column: string;
  reference: string | null;
  comparison: string;
  match: boolean | null;
  detail?: MismatchDetail;
}

export interface GridRowOut {
  key: string;
  key_status: 'Found' | 'Only in Comparison';
  duplicate_note: string;
  all_match: boolean | null;
  columns: CellOut[];
  source_rows: { comparison: number[]; reference: number[] };
}

export interface ExceptionOut {
  key: string;
  source_rows: number[];
  /** The rows in the format's own terms (`line 12`, `record 7 (/data/orders/6)`); given for JSON and JSON Lines, where a row number alone would mislead. */
  locations?: string[];
  values: { column: string; reference: string }[];
}

export interface DuplicateOut {
  key: string;
  repeats_on: string;
  comparison_rows: number;
  reference_rows: number;
  handling: string;
}

export interface DataIssueOut {
  side: Side;
  side_label: string;
  rows: number[];
  /** The rows in the format's own terms; given for JSON and JSON Lines. */
  locations?: string[];
  column: string;
  value: string;
  type: string;
}

export interface FilteredOutOut {
  side: Side;
  side_label: string;
  key: string;
  row: number;
  /** The row in the format's own terms; given for JSON and JSON Lines. */
  location?: string;
}

/** The location of a source row in the format's own terms (SPEC §6.1, §8.5): `row 12`, `line 12` or `record 7 (/data/orders/6)`. */
export const locationOf = (row: number, locations: RowLocations = ROW_LOCATIONS): string => locationOfRow(locations, row);
export const locationsOf = (rows: readonly number[]): string => (rows.length === 1 ? `row ${rows[0]}` : `rows ${rows.join(', ')}`);

/** The Locations of each side's rows, as the run's sources give them. */
export type SideLocations = (side: Side) => RowLocations;
export const rowsOnBothSides: SideLocations = () => ROW_LOCATIONS;

// ---- the compare columns a view shows ----

export function resolveColumns(results: Results, requested: readonly string[] | undefined): number[] | null {
  if (requested === undefined || requested.length === 0) return null;
  const indices: number[] = [];
  for (const name of requested) {
    const found = findHeaderColumns(results.compareColumns, name);
    if (found.length !== 1) {
      throw new ToolError(`"${name}" is not a compare column of this run. The compare columns are: ${results.compareColumns.join(', ')}.`);
    }
    if (!indices.includes(found[0]!)) indices.push(found[0]!);
  }
  return indices.sort((a, b) => a - b);
}

// ---- cells and rows ----

export function cellOut(results: Results, row: GridRow, index: number): CellOut {
  const cell = row.columns[index]!;
  const out: CellOut = {
    column: cell.column,
    reference: cell.reference === null ? null : cutValue(valueText(cell.reference)),
    comparison: cutValue(valueText(cell.comparison)),
    match: cell.match,
  };
  // A detail only on a cell the engine marked FALSE (SPEC §8.4).
  if (cell.match === false) {
    out.detail = mismatchDetail(
      { value: cell.reference!, date1904: results.reference.date1904 },
      { value: cell.comparison, date1904: results.comparison.date1904 },
      { threshold: results.setup.threshold, ignoreSign: results.setup.ignoreSign },
    );
  }
  return out;
}

export function gridRowOut(results: Results, row: GridRow, labels: SideLabels, shown: 'false' | 'all' | number[]): GridRowOut {
  const indices =
    shown === 'all' ? row.columns.map((_, i) => i) : shown === 'false' ? row.columns.flatMap((c, i) => (c.match === false ? [i] : [])) : shown;
  return {
    key: cutValue(row.key),
    key_status: row.keyStatus,
    duplicate_note: duplicateNoteText(row.duplicateNoteParts, labels),
    all_match: row.allMatch === 'Only in Comparison' ? null : row.allMatch,
    columns: indices.map((i) => cellOut(results, row, i)),
    source_rows: row.sourceRows,
  };
}

export function exceptionOut(row: Results['exceptions'][number], locations: RowLocations = ROW_LOCATIONS): ExceptionOut {
  return {
    key: cutValue(row.key),
    source_rows: row.sourceRows,
    ...(isRowBased(locations) ? {} : { locations: row.sourceRows.map((r) => locationOfRow(locations, r)) }),
    values: row.values.map((v) => ({ column: v.column, reference: cutValue(valueText(v.reference)) })),
  };
}

// ---- grid views ----

export type GridView = { kind: 'all' } | { kind: 'false' } | { kind: 'only_in_comparison' } | { kind: 'mismatch'; column: number };

const VIEW_HELP = 'Views of the grid: all, all_match_false, only_in_comparison, mismatches_in:<Column>.';

export function parseGridView(results: Results, view: string): GridView {
  if (view === 'all') return { kind: 'all' };
  if (view === 'all_match_false') return { kind: 'false' };
  if (view === 'only_in_comparison') return { kind: 'only_in_comparison' };
  if (view.startsWith('mismatches_in:')) {
    const name = view.slice('mismatches_in:'.length);
    const found = findHeaderColumns(results.compareColumns, name);
    if (found.length !== 1) throw new ToolError(`"${name}" is not a compare column of this run. The compare columns are: ${results.compareColumns.join(', ')}.`);
    return { kind: 'mismatch', column: found[0]! };
  }
  throw new ToolError(`"${view}" is not a view of the grid. ${VIEW_HELP}`);
}

/** Pramaan's grid filter for a view (`gridRowPasses`, Pramaan §9.2), with its key search. */
function gridFilter(view: GridView, search: string): Parameters<typeof gridRowPasses>[1] {
  const base = { search };
  switch (view.kind) {
    case 'all':
      return { ...base, view: 'all' };
    case 'false':
      return { ...base, view: 'all-match-false' };
    case 'only_in_comparison':
      return { ...base, view: 'only-in-comparison' };
    case 'mismatch':
      return { ...base, view: `mismatches:${view.column}` };
  }
}

/** The grid rows of a view, as indices into `results.grid`, in the order asked (SPEC §7.6, §8.4). */
export function gridIndices(results: Results, view: GridView, search: string, sort: string): number[] {
  const filter = gridFilter(view, search);
  const indices: number[] = [];
  results.grid.forEach((row, i) => {
    if (gridRowPasses(row, filter)) indices.push(i);
  });
  if (sort === 'source') return indices;
  if (!sort.startsWith('largest_difference:')) {
    throw new ToolError(`"${sort}" is not a sort. Use source, or largest_difference:<Column> on the grid.`);
  }
  const name = sort.slice('largest_difference:'.length);
  const found = findHeaderColumns(results.compareColumns, name);
  if (found.length !== 1) throw new ToolError(`"${name}" is not a compare column of this run. The compare columns are: ${results.compareColumns.join(', ')}.`);
  const column = found[0]!;
  const size = new Map<number, number>();
  for (const i of indices) {
    const cell = results.grid[i]!.columns[column]!;
    if (cell.reference === null) continue;
    const pair = numericPair({ value: cell.reference, date1904: results.reference.date1904 }, { value: cell.comparison, date1904: results.comparison.date1904 }, results.setup.ignoreSign);
    if (pair !== null) size.set(i, Math.abs(pair.difference));
  }
  // Rows with a numeric difference, largest first (ties in source order); the rest last, in source order.
  return indices
    .map((i, position) => ({ i, position, size: size.get(i) }))
    .sort((a, b) => (a.size === undefined ? 1 : 0) - (b.size === undefined ? 1 : 0) || (b.size ?? 0) - (a.size ?? 0) || a.position - b.position)
    .map((entry) => entry.i);
}

// ---- the other sections ----

export function parseSideView(view: string, labels: SideLabels, section: string): Side | null {
  if (view === 'all') return null;
  if (!view.startsWith('side:')) throw new ToolError(`"${view}" is not a view of ${section}. Views: all, side:Comparison, side:Reference.`);
  const wanted = view.slice('side:'.length).trim().toLowerCase();
  if (wanted === 'comparison' || wanted === labels.comparison.toLowerCase()) return 'Comparison';
  if (wanted === 'reference' || wanted === labels.reference.toLowerCase()) return 'Reference';
  throw new ToolError(`"${view}" names no side. Use side:Comparison or side:Reference.`);
}

export interface DuplicateRef {
  index: number;
}

export function duplicateOut(results: Results, labels: SideLabels): DuplicateOut[] {
  return duplicateLines(results, labels).map((line) => ({
    key: cutValue(line.key),
    repeats_on: line.repeatsOn,
    comparison_rows: line.comparisonRows,
    reference_rows: line.referenceRows,
    handling: line.handling,
  }));
}

export function dataIssueOut(results: Results, labels: SideLabels, locations: SideLocations = rowsOnBothSides): { out: DataIssueOut; side: Side }[] {
  return dataIssueLines(results, labels).map((line, i) => ({
    side: line.side,
    out: {
      side: line.side,
      side_label: line.sideLabel,
      rows: results.dataIssues[i]!.rows,
      ...(isRowBased(locations(line.side)) ? {} : { locations: results.dataIssues[i]!.rows.map((r) => locationOfRow(locations(line.side), r)) }),
      column: cutValue(line.column),
      value: cutValue(line.value),
      type: line.type,
    },
  }));
}

export function filteredOutRows(results: Results, labels: SideLabels, locations: SideLocations = rowsOnBothSides): { out: FilteredOutOut; side: Side }[] {
  return (['Comparison', 'Reference'] as const).flatMap((side) => {
    const pick = side === 'Comparison' ? 'comparison' : 'reference';
    const where = locations(side);
    return results[pick].filteredOutRows.map((row) => ({
      side,
      out: { side, side_label: labels[pick], key: cutValue(row.displayedKey), row: row.row, ...(isRowBased(where) ? {} : { location: locationOfRow(where, row.row) }) },
    }));
  });
}

export const normalisedKeyMatch = (key: string, search: string): boolean => key.toLowerCase().includes(search.trim().toLowerCase());

export { normaliseHeader, rowStatusText };
