/**
 * Where a data row came from, in the format's own terms (SPEC §6.1 rule 4, §8.5): `row 12` for sheets and delimited
 * text, `line 12` for JSON Lines, `record 7 (/data/orders/6)` for JSON. The engine keeps its own row numbers (the header
 * is row 1, so data row `r` is record or line number `r - 1`); a reader gives the mapping as plain data, so it can cross
 * the worker thread boundary with the rest of a run.
 */

export type RowLocations =
  /** Rows of a sheet or of delimited text: the engine's row number is the location. */
  | { kind: 'rows' }
  /** JSON Lines: `first` is the line of the first record; `lines` lists each record's line when they are not consecutive. */
  | { kind: 'lines'; first: number; lines?: number[] }
  /** JSON: `pointer` is the RFC 6901 pointer of the records array (`''` for a top-level array); null when the file is one object. */
  | { kind: 'records'; pointer: string | null }
  /** XML: the element path of each record, such as `/Orders/Order[3]` (SPEC §6.6). */
  | { kind: 'elements'; paths: string[] }
  /** YAML with several documents: the number of the document each record came from (SPEC §6.7). */
  | { kind: 'documents'; numbers: number[] };

export const ROW_LOCATIONS: RowLocations = { kind: 'rows' };

/** True when locations are the engine's own row numbers, so structured output needs no extra text. */
export const isRowBased = (locations: RowLocations): boolean => locations.kind === 'rows';

/** The most compact `RowLocations` for the given line numbers (one per record, in order). */
export function lineLocations(lines: readonly number[]): RowLocations {
  const first = lines[0] ?? 1;
  const consecutive = lines.every((line, i) => line === first + i);
  return consecutive ? { kind: 'lines', first } : { kind: 'lines', first, lines: [...lines] };
}

/** The location of an engine row (2 or more: the header is row 1) as text. */
export function locationOfRow(locations: RowLocations, row: number): string {
  const index = row - 2;
  switch (locations.kind) {
    case 'rows':
      return `row ${row}`;
    case 'lines':
      return `line ${locations.lines === undefined ? locations.first + index : (locations.lines[index] ?? locations.first + index)}`;
    case 'records':
      return locations.pointer === null ? `record ${index + 1}` : `record ${index + 1} (${locations.pointer}/${index})`;
    case 'elements':
      return `record ${index + 1} (${locations.paths[index] ?? ''})`;
    case 'documents':
      return `record ${index + 1} (document ${locations.numbers[index] ?? index + 1})`;
  }
}
