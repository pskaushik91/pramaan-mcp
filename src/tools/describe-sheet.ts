/**
 * `describe_sheet` (SPEC §7.2): one table's headers and a profile of each column. A table of more than 60 columns
 * returns the first 60 profiles and a cursor. The profile describes the data; it never changes how a comparison reads it.
 */
import { createHash } from 'node:crypto';
import { findHeaderColumns } from '../../vendor/pramaan/src/engine/index';
import { mergedCellsNote } from '../../vendor/pramaan/src/ui/state/messages';
import { cursorPosition, fitPage, makeCursor, type ToolOutput } from '../budget';
import type { ToolContext } from '../context';
import { ToolError } from '../errors';
import { describeSheetNextStep, type ToolSet } from '../next-steps';
import { dataRowCount, headerInfo, headerRowProblem, profileColumns, type ColumnProfile, type HeaderInfo } from '../profile';
import { cell, formatCount, table, yesNo } from '../render';
import type { DescribeSheetOutput } from '../schemas';
import { encodePointer, type JsonColumn, type RecordsFrom } from '../readers/json';
import type { XmlColumn, XmlRecordsFrom } from '../readers/xml';
import { loadTable, type SideInput } from '../tables';

/** At most this many column profiles in one page (SPEC §7.2). */
export const PROFILE_PAGE_CAP = 60;
const TABLES_LISTED = 50;
/** At most this many repeated member names are listed. */
const DUPLICATES_LISTED = 50;

export interface DescribeSheetArgs extends SideInput {
  columns?: string[] | undefined;
  cursor?: string | undefined;
}

const delimiterName = (delimiter: string): string => (delimiter === '\t' ? 'tab' : delimiter === ',' ? 'comma' : delimiter === ';' ? 'semicolon' : 'pipe');

type ColumnOut = DescribeSheetOutput['columns'][number];

/** For JSON and JSON Lines the column is the member path as a relative JSON Pointer, which tells `a.b` the member from `a` then `b`. */
function columnOut(info: HeaderInfo, p: ColumnProfile, json: JsonColumn | undefined, xml: XmlColumn | undefined): ColumnOut {
  return {
    column: json ? encodePointer(json.path) : xml ? xml.path : info.column,
    header: info.header,
    blank_header: info.blankHeader,
    repeated_header: info.repeatedHeader,
    profile: {
      non_blank: p.nonBlank,
      distinct: p.distinct,
      unique: p.unique,
      numbers: p.numbers,
      dates: p.dates,
      text: p.text,
      blanks: p.blanks,
      errors: p.errors,
      long_numbers: p.longNumbers,
      time_of_day: p.timeOfDay,
      examples: p.examples,
      ...(json ? { nulls: json.nulls, missing: json.missing } : xml ? { missing: xml.missing } : {}),
    },
  };
}

const records = (n: number): string => `${formatCount(n)} ${n === 1 ? 'record' : 'records'}`;

/** The `Records:` line of the text form (SPEC §6.4: the result says where the records came from). */
function recordsLine(from: RecordsFrom | XmlRecordsFrom): string {
  if (from.how === 'documents') return `Records: one per document (${records(from.records)})`;
  if (from.how === 'top-level array') return `Records: the top-level array (${records(from.records)})`;
  if (from.how === 'single object') return `Records: the single object (${records(from.records)})`;
  return `Records: ${from.pointer} (${from.how}, ${records(from.records)})`;
}

export function describeSheet(args: DescribeSheetArgs, context: ToolContext, tools: ToolSet): ToolOutput {
  const loaded = loadTable(args, context);
  const { sheet } = loaded;
  const infos = headerInfo(sheet);

  let selected: HeaderInfo[] = infos;
  if (args.columns !== undefined && args.columns.length > 0) {
    const wanted = new Set<number>();
    const headers = infos.map((info) => info.header);
    for (const name of args.columns) for (const index of findHeaderColumns(headers, name)) wanted.add(index);
    if (wanted.size === 0) {
      throw new ToolError(`None of the requested columns matched a header: ${args.columns.join(', ')}. Call describe_sheet without columns to see the headers.`);
    }
    selected = infos.filter((info) => wanted.has(info.index));
  }

  const scope = createHash('sha256')
    .update(JSON.stringify([loaded.path, loaded.tableName, selected.map((info) => info.index), loaded.delimiter ?? null]))
    .digest('hex')
    .slice(0, 24);
  const stamp = `${loaded.size}:${Math.round(loaded.mtimeMs)}`;
  const start = cursorPosition(args.cursor, 'describe_sheet', scope, stamp);
  const windowInfos = selected.slice(start, start + PROFILE_PAGE_CAP);
  const profiles = profileColumns(sheet, windowInfos.map((info) => info.index));
  const json = loaded.json;
  const xml = loaded.xml;
  const items = windowInfos.map((info, i) => columnOut(info, profiles[i]!, json?.columns[info.index], xml?.columns[info.index]));
  const repeated = json?.duplicateMembers ?? [];

  const base = {
    file: loaded.path,
    format: loaded.format,
    sheet: loaded.tableName,
    tables: loaded.tables.slice(0, TABLES_LISTED),
    tables_total: loaded.tables.length,
    delimiter: loaded.delimiter ?? null,
    ...(json ? { records_from: json.recordsFrom, duplicate_members: repeated.slice(0, DUPLICATES_LISTED), duplicate_members_total: repeated.length } : xml ? { records_from: xml.recordsFrom } : {}),
    data_rows: dataRowCount(sheet),
    hidden_rows: loaded.format === 'excel' ? sheet.hiddenRows.length : null,
    merged_cells_note: mergedCellsNote(sheet),
    header_row_problem: headerRowProblem(sheet),
  };

  const build = (page: ColumnOut[], limited: boolean): ToolOutput => {
    const more = start + page.length < selected.length;
    const next = more ? makeCursor('describe_sheet', scope, start + page.length, stamp) : null;
    const structured: DescribeSheetOutput = {
      ...base,
      columns: page,
      total: selected.length,
      returned: page.length,
      next_cursor: next,
      budget_limited: limited,
      next_step: describeSheetNextStep(tools, more ? Math.min(PROFILE_PAGE_CAP, selected.length - start - page.length) : null),
    };
    const lines: string[] = [];
    lines.push(`File: ${cell(loaded.path)}`);
    lines.push(`Format: ${loaded.format}${loaded.delimiter ? `, delimiter ${delimiterName(loaded.delimiter)}` : ''}`);
    lines.push(`Sheet: ${cell(loaded.tableName)}${loaded.tables.length > 1 ? ` (the file has ${formatCount(loaded.tables.length)} sheets: ${loaded.tables.slice(0, TABLES_LISTED).map(cell).join('; ')}${loaded.tables.length > TABLES_LISTED ? '; …' : ''})` : ''}`);
    if (json?.recordsFrom) lines.push(recordsLine(json.recordsFrom));
    if (xml) lines.push(recordsLine(xml.recordsFrom));
    lines.push(`Data rows: ${formatCount(base.data_rows)} (empty rows skipped)`);
    if (repeated.length > 0) {
      lines.push(
        `Member names used twice in an object (the last value is used): ${repeated.slice(0, DUPLICATES_LISTED).map((r) => `${cell(r.name)} (${records(r.records)})`).join(', ')}${repeated.length > DUPLICATES_LISTED ? `, … (${formatCount(repeated.length)} in all)` : ''}`,
      );
    }
    if (base.hidden_rows !== null && base.hidden_rows > 0) lines.push(`Hidden or filtered rows: ${formatCount(base.hidden_rows)} (they are compared like any other row)`);
    if (base.merged_cells_note) lines.push(base.merged_cells_note);
    if (base.header_row_problem) lines.push(`Header row problem: ${cell(base.header_row_problem)}`);
    lines.push(
      '',
      `Columns: showing ${formatCount(page.length)} of ${formatCount(selected.length)}${limited ? ' (cut to fit the response budget)' : ''}.`,
      table(
        ['Col', 'Header', 'Non-blank', 'Distinct', 'Unique', 'Numbers', 'Dates', 'Text', 'Blanks', ...(json ? ['Nulls', 'Missing'] : xml ? ['Missing'] : []), 'Errors', 'Long numbers', 'Time of day', 'Examples'],
        page.map((column) => [
          cell(column.column),
          `${cell(column.header)}${column.blank_header ? '(blank header)' : ''}${column.repeated_header ? ' (repeated header)' : ''}`,
          formatCount(column.profile.non_blank),
          formatCount(column.profile.distinct),
          yesNo(column.profile.unique),
          formatCount(column.profile.numbers),
          formatCount(column.profile.dates),
          formatCount(column.profile.text),
          formatCount(column.profile.blanks),
          ...(json ? [formatCount(column.profile.nulls ?? 0), formatCount(column.profile.missing ?? 0)] : xml ? [formatCount(column.profile.missing ?? 0)] : []),
          formatCount(column.profile.errors),
          yesNo(column.profile.long_numbers),
          yesNo(column.profile.time_of_day),
          column.profile.examples.map(cell).join('; '),
        ]),
      ),
    );
    if (next !== null) lines.push('', `next_cursor: ${next}`);
    lines.push('', `Next: ${structured.next_step}`);
    return { text: lines.join('\n'), structured: structured as unknown as Record<string, unknown> };
  };

  return fitPage(items, PROFILE_PAGE_CAP, context.config.maxResultChars, build).output;
}
