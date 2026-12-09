/**
 * Column profiles for `describe_sheet` (SPEC §7.2). A profile describes the data; it never changes how the comparison
 * reads it. Every reading is the engine's own: `interpret` gives the kind of a value (Pramaan §8), `keyText` and
 * `compositeKey` the form in which a value is a key (Pramaan §6.1), `dataRows` the rows after empty rows are skipped
 * (Pramaan §4.7 step 3.2) with merged cells filled (§5).
 */
import {
  checkHeaderRow,
  cleanText,
  compositeKey,
  dataRows,
  displayText,
  headerTexts,
  interpret,
  keyText,
  normaliseHeader,
  parseDateText,
  type Sheet,
  type Value,
} from '../vendor/pramaan/src/engine/index';

export interface ColumnProfile {
  /** Rows whose value the engine does not read as blank (placeholders such as `N/A` are blank). */
  nonBlank: number;
  /** Distinct non-blank values as a key sees them: dates in any format are one value per day, text ignores case. */
  distinct: number;
  /** True when every non-blank value is distinct (a column with no non-blank value is unique). */
  unique: boolean;
  numbers: number;
  dates: number;
  text: number;
  blanks: number;
  errors: number;
  /** Holds numbers longer than 15 digits, or shown in scientific notation (Pramaan §6.8). */
  longNumbers: boolean;
  /** Holds dates with a time of day (SPEC §9.3). */
  timeOfDay: boolean;
  /** The first distinct non-blank original values, each cut to 60 characters. */
  examples: string[];
}

export interface HeaderInfo {
  /** Column letters, `A`, `B`, ..., `AA`. */
  column: string;
  index: number;
  header: string;
  blankHeader: boolean;
  /** The header matches another column's header under the header matching rule (Pramaan §4.8: unusable in pairs). */
  repeatedHeader: boolean;
}

export const EXAMPLE_COUNT = 5;
export const EXAMPLE_MAX_CHARS = 60;

/** The column letters of a 0-based column: 0 is `A`, 26 is `AA`. */
export function columnLetters(index: number): string {
  let letters = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

/** Cuts text to `max` characters, ending with `…` when cut (counted in code points). */
export function cutText(text: string, max: number): string {
  const characters = Array.from(text);
  return characters.length <= max ? text : `${characters.slice(0, max - 1).join('')}…`;
}

export function headerInfo(sheet: Sheet): HeaderInfo[] {
  const headers = headerTexts(sheet);
  const counts = new Map<string, number>();
  for (const header of headers) {
    const key = normaliseHeader(header);
    if (key !== '') counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return headers.map((header, index) => ({
    column: columnLetters(index),
    index,
    header,
    blankHeader: cleanText(header) === '',
    repeatedHeader: (counts.get(normaliseHeader(header)) ?? 0) > 1,
  }));
}

/** Number cells with more than 15 digits in the integer part, or shown in scientific notation (Pramaan §6.8). */
export function isLongNumber(value: Value): boolean {
  if (value.type !== 'number') return false;
  const digits = Number.isFinite(value.number) ? BigInt(Math.trunc(Math.abs(value.number))).toString().length : 0;
  return digits > 15 || /\d[Ee][+-]?\d/.test(value.display);
}

const TIME_PART = /\d{1,2}:\d{2}/;

/** A date cell with a time part, or date-like text (Pramaan §8.3) followed by a time. */
export function hasTimeOfDay(value: Value): boolean {
  if (value.type === 'date') return value.time !== undefined;
  if (value.type !== 'text') return false;
  return parseDateText(value.text) !== null && TIME_PART.test(value.text);
}

/** The profile of each requested column (0-based), in the order given. */
export function profileColumns(sheet: Sheet, columns: readonly number[]): ColumnProfile[] {
  const { rows } = dataRows(sheet);
  return columns.map((c) => {
    const seen = new Set<string>();
    const profile: ColumnProfile = { nonBlank: 0, distinct: 0, unique: true, numbers: 0, dates: 0, text: 0, blanks: 0, errors: 0, longNumbers: false, timeOfDay: false, examples: [] };
    for (const { cells } of rows) {
      const value = cells[c] ?? ({ type: 'blank' } as Value);
      const reading = interpret(value);
      if (reading.kind === 'blank') {
        profile.blanks++;
        continue;
      }
      profile.nonBlank++;
      if (reading.kind === 'number') profile.numbers++;
      else if (reading.kind === 'date') profile.dates++;
      else if (reading.kind === 'error') profile.errors++;
      else profile.text++;
      if (isLongNumber(value)) profile.longNumbers = true;
      if (hasTimeOfDay(value)) profile.timeOfDay = true;
      const key = compositeKey([keyText(value)]);
      if (!seen.has(key)) {
        seen.add(key);
        if (profile.examples.length < EXAMPLE_COUNT) profile.examples.push(cutText(displayText(value), EXAMPLE_MAX_CHARS));
      }
    }
    profile.distinct = seen.size;
    profile.unique = seen.size === profile.nonBlank;
    return profile;
  });
}

/** The data row count after empty rows are skipped. */
export function dataRowCount(sheet: Sheet): number {
  return dataRows(sheet).rows.length;
}

/** The message Pramaan gives when row 1 cannot be the header row (empty, or merged), or null. */
export function headerRowProblem(sheet: Sheet): string | null {
  return checkHeaderRow(sheet, 'Comparison')?.message ?? null;
}
