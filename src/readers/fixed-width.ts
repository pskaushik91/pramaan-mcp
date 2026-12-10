/**
 * Fixed-width text (SPEC §6.9): the side gives a layout (its `layout` option; the SPEC calls it `columns`, which
 * `describe_sheet` already uses for another purpose, docs/phase-8-report.md §4): a list of `{ header, start, width }`
 * counted in characters from 1. Every line of the file is a data row; a line of no characters is skipped. The file is
 * decoded as delimited text is (strict UTF-8 with a byte order mark removed, Windows-1252 otherwise). Every value is
 * text: the field with its padding (spaces and tabs) removed at both ends, and blank when nothing is left or the line
 * ends before the field starts. Locations are line numbers.
 */
import { BLANK, decodeCsv, type Sheet, type Value } from '../../vendor/pramaan/src/engine/index';
import { ToolError } from '../errors';
import { lineLocations, type RowLocations } from '../locations';

export interface LayoutColumn {
  header: string;
  start: number;
  width: number;
}

export interface FixedWidthRead {
  sheet: Sheet;
  locations: RowLocations;
  layout: LayoutColumn[];
}

/** The messages of an unusable layout. */
export const LAYOUT_ONLY_FIXED_WIDTH_MESSAGE = 'The layout option applies only to fixed-width text.';
export const LAYOUT_MISSING_MESSAGE = 'The fixed-width format needs the layout option: a list of columns, each with a header, a start and a width.';

const whole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1;

/** Checks a layout and returns it as plain columns. Throws a `ToolError` that says which column is wrong. */
export function validateLayout(layout: unknown): LayoutColumn[] {
  if (!Array.isArray(layout) || layout.length === 0) throw new ToolError('The layout option needs at least one column.');
  return layout.map((entry: unknown, i): LayoutColumn => {
    const column = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : {};
    const header = column['header'];
    if (typeof header !== 'string' || header === '') throw new ToolError(`The layout option is not valid: column ${i + 1} needs a header.`);
    if (!whole(column['start']) || !whole(column['width'])) {
      throw new ToolError(`The layout option is not valid: column ${i + 1} (${JSON.stringify(header)}) needs a start and a width that are whole numbers of 1 or more.`);
    }
    return { header, start: column['start'], width: column['width'] };
  });
}

const trimmed = (text: string): string => text.replace(/^[ \t]+|[ \t]+$/g, '');

/** Reads fixed-width text into a table named `name`. */
export function readFixedWidth(bytes: Uint8Array, name: string, layoutInput: unknown): FixedWidthRead {
  const layout = validateLayout(layoutInput);
  const { text } = decodeCsv(bytes);
  const header: Value[] = layout.map((column): Value => ({ type: 'text', text: column.header }));
  const rows: Value[][] = [header];
  const lines: number[] = [];
  let lineNumber = 0;
  for (let start = 0; start < text.length; ) {
    let end = start;
    while (end < text.length && text.charCodeAt(end) !== 0x0a && text.charCodeAt(end) !== 0x0d) end++;
    lineNumber++;
    const line = text.slice(start, end);
    // CRLF, LF and a lone CR each end a line.
    start = end + (text.charCodeAt(end) === 0x0d && text.charCodeAt(end + 1) === 0x0a ? 2 : 1);
    if (line === '') continue;
    const characters = Array.from(line);
    rows.push(
      layout.map((column): Value => {
        const field = trimmed(characters.slice(column.start - 1, column.start - 1 + column.width).join(''));
        return field === '' ? BLANK : { type: 'text', text: field };
      }),
    );
    lines.push(lineNumber);
  }
  const sheet: Sheet = { name, rows, columnCount: layout.length, merges: [], hiddenRows: [], date1904: false };
  return { sheet, locations: lineLocations(lines), layout };
}
