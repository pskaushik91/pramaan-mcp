/**
 * The compact text form of result rows (SPEC §8.2): rows as Markdown tables, values as the app displays them, a value
 * over 120 characters cut with its full length, `|` and line breaks escaped. Values go only in table cells.
 */
import type { MismatchDetail } from './mismatch';
import { cell, formatCount, table } from './render';
import type { CellOut, DataIssueOut, DuplicateOut, ExceptionOut, FilteredOutOut, GridRowOut } from './results-view';
import { locationsOf } from './results-view';
import type { DetailOut } from './key-detail';

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

/** A mismatch detail in words, for the text form. */
export function detailText(detail: MismatchDetail): string {
  switch (detail.kind) {
    case 'number':
      return `number, difference ${signed(detail.difference)}`;
    case 'date':
      return `date, ${signed(detail.days)} ${Math.abs(detail.days) === 1 ? 'day' : 'days'}`;
    case 'text':
      return 'text';
    case 'blank':
      return 'blank on one side';
    case 'type':
      return `${detail.reference_kind} against ${detail.comparison_kind}`;
    case 'error':
      return `error ${[detail.reference_error, detail.comparison_error].map((e) => e ?? 'none').join(' against ')}`;
  }
}

/** One cell in the wide form: the Comparison value; for a FALSE cell `Reference ≠ Comparison (detail)`. */
function wideCell(c: CellOut): string {
  if (c.reference === null) return cell(c.comparison);
  if (c.match === false) return `${cell(c.reference)} ≠ ${cell(c.comparison)}${c.detail ? ` (${detailText(c.detail)})` : ''}`;
  return cell(c.comparison);
}

/**
 * Grid rows. With `falseOnly` each FALSE cell is a line of its own (Key, Column, Reference, Comparison, Difference), the form
 * that suits the views of differences; otherwise one line per key with a column for each compare column shown.
 */
export function gridTable(rows: readonly GridRowOut[], falseOnly: boolean): string {
  if (rows.length === 0) return 'No rows.';
  if (falseOnly) {
    const lines = rows.flatMap((row) =>
      row.columns.length === 0
        ? [[cell(row.key), row.key_status, '', '', '', '']]
        : row.columns.map((c) => [cell(row.key), row.key_status, cell(c.column), c.reference === null ? '' : cell(c.reference), cell(c.comparison), c.detail ? detailText(c.detail) : '']),
    );
    return table(['Key', 'Key Status', 'Column', 'Reference', 'Comparison', 'Difference'], lines);
  }
  const columns = rows[0]!.columns.map((c) => c.column);
  return table(
    ['Key', 'Key Status', 'All Match', ...columns.map(cell)],
    rows.map((row) => [cell(row.key), row.key_status, row.all_match === null ? '' : row.all_match ? 'TRUE' : 'FALSE', ...row.columns.map(wideCell)]),
  );
}

export function exceptionTable(rows: readonly ExceptionOut[]): string {
  if (rows.length === 0) return 'No rows.';
  const columns = rows[0]!.values.map((v) => v.column);
  const native = rows.some((row) => row.locations !== undefined);
  return table(
    ['Key', native ? 'Locations' : 'Source rows', ...columns.map(cell)],
    rows.map((row) => [cell(row.key), (row.locations ?? row.source_rows).join(', '), ...row.values.map((v) => cell(v.reference))]),
  );
}

export function duplicateTable(rows: readonly DuplicateOut[]): string {
  if (rows.length === 0) return 'No rows.';
  return table(['Key', 'Repeats on', 'Comparison rows', 'Reference rows', 'Handling'], rows.map((r) => [cell(r.key), cell(r.repeats_on), formatCount(r.comparison_rows), formatCount(r.reference_rows), r.handling]));
}

export function dataIssueTable(rows: readonly DataIssueOut[]): string {
  if (rows.length === 0) return 'No rows.';
  const native = rows.some((r) => r.locations !== undefined);
  return table(
    ['Side', native ? 'Locations' : 'Rows', 'Column', 'Value', 'Type'],
    rows.map((r) => [cell(r.side_label), r.locations !== undefined ? r.locations.join(', ') : locationsOf(r.rows), cell(r.column), cell(r.value), r.type]),
  );
}

export function filteredOutTable(rows: readonly FilteredOutOut[]): string {
  if (rows.length === 0) return 'No rows.';
  return table(['Side', 'Key', 'Location'], rows.map((r) => [cell(r.side_label), cell(r.key), r.location ?? locationsOf([r.row])]));
}

export function detailLines(detail: DetailOut): string[] {
  const lines: string[] = [`Key ${cell(detail.key)}: ${detail.status}`];
  for (const side of detail.source_rows) {
    lines.push('', `${cell(side.label)}${side.aggregated ? ' (aggregated)' : ''}:`);
    if (side.rows.length === 0) lines.push('No rows.');
    else lines.push(table(['Location', 'Key', ...side.columns.map(cell)], side.rows.map((r) => [r.location, cell(r.key), ...r.values.map(cell)])));
    if (side.aggregated && side.result) lines.push(`Aggregated: ${side.columns.map((c, i) => `${cell(c)} = ${cell(side.result![i] ?? '')}${side.functions[i] ? ` (${side.functions[i]})` : ''}`).join('; ')}`);
  }
  if (detail.duplicate_review) {
    const review = detail.duplicate_review;
    lines.push('', `Duplicate Review (${formatCount(review.total_rows)} rows${review.total_rows > review.rows.length ? `, first ${review.rows.length} shown` : ''}); columns that stay the same in every row are marked =:`);
    lines.push(table(['Side', 'Location', ...review.columns.map((c, i) => `${cell(c)}${review.same[i] ? ' =' : ''}`)], review.rows.map((r) => [r.side, r.location, ...r.values.map((v) => (v === null ? '' : cell(v)))])));
  }
  return lines;
}
