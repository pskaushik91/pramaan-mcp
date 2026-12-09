/**
 * Delimited text (SPEC §6.3): decoded and parsed by Pramaan's own CSV code (strict UTF-8 with the BOM removed, falling
 * back to Windows-1252, every value kept as raw text), with the delimiter detected among comma, semicolon, tab and
 * pipe (Pramaan decision F35) or given with the side's `delimiter` option. Line 1 is the header row.
 *
 * Pramaan's own reader (`readSheet`) squares the rows into a `Sheet` the same way; it is not exported, so this module
 * does the same. A conformance test reads every CSV file of Pramaan's test data both ways and requires equal tables.
 */
import {
  BLANK,
  CSV_DELIMITERS,
  DELIMITED_TEXT_DELIMITERS,
  decodeCsv,
  detectDelimiter,
  parseCsv,
  type Delimiter,
  type Sheet,
  type Value,
} from '../../vendor/pramaan/src/engine/index';

export type { Delimiter };

export interface DelimitedRead {
  sheet: Sheet;
  delimiter: Delimiter;
  encoding: 'utf-8' | 'windows-1252';
}

/** Squares the rows off: every row gets as many cells as the widest row. */
function squared(name: string, rows: Value[][]): Sheet {
  let columnCount = 0;
  for (const row of rows) columnCount = Math.max(columnCount, row.length);
  return {
    name,
    rows: rows.map((row) => Array.from({ length: columnCount }, (_, c) => row[c] ?? BLANK)),
    columnCount,
    merges: [],
    hiddenRows: [],
    date1904: false,
  };
}

/**
 * Reads delimited text into a table named `name`. `candidates` are the delimiters detection may pick: Pramaan's three
 * for a `.csv` file, and the four of `DELIMITED_TEXT_DELIMITERS` for other delimited text.
 */
export function readDelimited(bytes: Uint8Array, name: string, options: { delimiter?: Delimiter; candidates?: readonly Delimiter[] } = {}): DelimitedRead {
  const { text, encoding } = decodeCsv(bytes);
  const delimiter = options.delimiter ?? detectDelimiter(text, options.candidates ?? DELIMITED_TEXT_DELIMITERS);
  return { sheet: squared(name, parseCsv(text, delimiter)), delimiter, encoding };
}

/** The delimiter Pramaan's reader detects for a `.csv` file (comma, semicolon or tab). */
export function detectCsvDelimiter(bytes: Uint8Array): Delimiter {
  return detectDelimiter(decodeCsv(bytes).text, CSV_DELIMITERS);
}
