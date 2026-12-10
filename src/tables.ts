/**
 * Opening a file and reading one table from it (SPEC §6, §7.2). Excel (and the other spreadsheet formats SheetJS reads)
 * and CSV go through Pramaan's reader; delimited text through `src/readers/delimited.ts`; JSON and JSON Lines through
 * `src/readers/json.ts`; XML, YAML, Parquet and fixed-width text through their own readers (Release 2, SPEC §6.6 to §6.9).
 */
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { UNREADABLE_MESSAGE, csvSheetName, listSheets, readSheet, sameName, type Sheet } from '../vendor/pramaan/src/engine/index';
import type { ToolContext } from './context';
import { ToolError } from './errors';
import { resolveAllowedPath } from './paths';
import { ROW_LOCATIONS, type RowLocations } from './locations';
import { detectCsvDelimiter, readDelimited, type Delimiter } from './readers/delimited';
import { readJson, readJsonLines, type JsonRead } from './readers/json';
import { LAYOUT_MISSING_MESSAGE, LAYOUT_ONLY_FIXED_WIDTH_MESSAGE, readFixedWidth, validateLayout, type LayoutColumn } from './readers/fixed-width';
import { readXml, type XmlRead } from './readers/xml';
import { readYaml } from './readers/yaml';
import { ParquetPending, cachedParquet } from './parquet-cache';
import type { ParquetRead } from './readers/parquet';
import { CSV_DELIMITERS } from '../vendor/pramaan/src/engine/index';

export type FormatName = 'excel' | 'csv' | 'delimited' | 'json' | 'jsonl' | 'xml' | 'yaml' | 'parquet' | 'fixed-width';

/** One side of a comparison, or the one file `describe_sheet` reads (SPEC Appendix A.2 `Side`). */
export interface SideInput {
  file: string;
  sheet?: string | undefined;
  format?: FormatName | undefined;
  records?: string | undefined;
  delimiter?: Delimiter | undefined;
  /** The columns of fixed-width text: a header, a start and a width in characters (SPEC §6.9). */
  layout?: LayoutColumn[] | undefined;
}

const EXTENSIONS: Record<string, FormatName> = {
  xlsx: 'excel',
  xlsm: 'excel',
  xls: 'excel',
  xlsb: 'excel',
  ods: 'excel',
  numbers: 'excel',
  csv: 'csv',
  tsv: 'delimited',
  tab: 'delimited',
  txt: 'delimited',
  psv: 'delimited',
  dat: 'delimited',
  json: 'json',
  jsonl: 'jsonl',
  ndjson: 'jsonl',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  parquet: 'parquet',
};

/** The format a file name's extension gives (SPEC §6.2), or null. */
export function formatOfName(fileName: string): FormatName | null {
  const extension = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase();
  return extension === undefined ? null : (EXTENSIONS[extension] ?? null);
}

export const RECORDS_ONLY_JSON_MESSAGE = 'The records option applies only to JSON, YAML and XML files.';

export function megabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return Number.isInteger(mb) ? String(mb) : mb.toFixed(2).replace(/\.?0+$/, '');
}

export function sizeLimitMessage(limit: number): string {
  return `The file is over the size limit of ${megabytes(limit)} MB, so it was not read. The user can raise it with --max-file-mb or PRAMAAN_MCP_MAX_FILE_MB.`;
}

/** The name Pramaan's reader needs to pick the reader for `format`, whatever the file's own extension is. */
function engineName(fileName: string, format: FormatName): string {
  const stem = csvSheetName(fileName);
  // Pramaan's reader dispatches on .xlsx, .xlsm and .xls, then on the content: the other spreadsheet formats go in as .xlsx.
  if (format === 'excel') return /\.(xlsx|xlsm|xls)$/i.test(fileName) ? fileName : `${stem}.xlsx`;
  if (format === 'csv') return formatOfName(fileName) === 'csv' ? fileName : `${stem}.csv`;
  return fileName;
}

export interface TableSource {
  path: string;
  fileName: string;
  format: FormatName;
  size: number;
  mtimeMs: number;
  bytes: Uint8Array;
}

/** Finds a file inside the allowed folders, checks its size and reads its bytes. Throws a `ToolError`. */
export function openSource(input: { file: string; format?: FormatName | undefined }, context: ToolContext): TableSource {
  const resolved = resolveAllowedPath(input.file, 'file', { folders: context.folders, ...(context.homeFolder ? { homeFolder: context.homeFolder } : {}) });
  const fileName = path.basename(resolved.path);
  const format = input.format ?? formatOfName(fileName);
  if (format === null) {
    throw new ToolError(
      `The file type of ${fileName} is not supported. Pramaan reads Excel (.xlsx, .xlsm, .xls, .xlsb, .ods, .numbers), CSV (.csv), delimited text (.tsv, .tab, .txt, .psv, .dat), JSON (.json), JSON Lines (.jsonl, .ndjson), XML (.xml), YAML (.yaml, .yml) and Parquet (.parquet), and fixed-width text with the format option fixed-width; use the format option for a file with another extension.`,
    );
  }
  const stat = statSync(resolved.path);
  if (stat.size > context.config.maxFileBytes) throw new ToolError(sizeLimitMessage(context.config.maxFileBytes));
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(resolved.path));
  } catch {
    throw new ToolError(`${UNREADABLE_MESSAGE}: ${fileName}.`, 'unreadable');
  }
  return { path: resolved.path, fileName, format, size: stat.size, mtimeMs: stat.mtimeMs, bytes };
}

export type TableNames = { ok: true; names: string[] } | { ok: false };

/** The table names of a file: sheet names for Excel, the file's name without its extension for every other format. */
export function tableNames(source: Pick<TableSource, 'fileName' | 'format' | 'bytes'>): TableNames {
  if (source.format === 'excel') {
    const listed = listSheets(engineName(source.fileName, 'excel'), source.bytes);
    return listed.ok ? { ok: true, names: listed.sheetNames } : { ok: false };
  }
  return { ok: true, names: [csvSheetName(source.fileName)] };
}

export interface LoadedTable extends TableSource {
  sheet: Sheet;
  /** The table that was read. */
  tableName: string;
  /** Every table of the file, in file order. */
  tables: string[];
  /** The delimiter used, for CSV and delimited text. */
  delimiter?: Delimiter;
  /** Where each data row came from, in the format's own terms (SPEC §6.1 rule 4). */
  locations: RowLocations;
  /** What the JSON reader found: records, null and missing counts, repeated members. Only for JSON and JSON Lines. */
  json?: JsonRead;
  /** What the XML reader found. Only for XML. */
  xml?: XmlRead;
  /** The `records` option as given, for reading the same table again. */
  records?: string;
  /** The layout as given, for fixed-width text. */
  layout?: LayoutColumn[];
}

/** Reads one table (SPEC §5.3: `sheet` may be left out only when the file has one table). Throws a `ToolError`. */
export function loadTable(input: SideInput, context: ToolContext): LoadedTable {
  const source = openSource(input, context);
  const hasRecords = input.records !== undefined && input.records !== '';
  if (hasRecords && source.format !== 'json' && source.format !== 'yaml' && source.format !== 'xml') throw new ToolError(RECORDS_ONLY_JSON_MESSAGE);
  if (input.layout !== undefined && source.format !== 'fixed-width') throw new ToolError(LAYOUT_ONLY_FIXED_WIDTH_MESSAGE);
  if (source.format === 'fixed-width' && input.layout === undefined) throw new ToolError(LAYOUT_MISSING_MESSAGE);
  const names = tableNames(source);
  if (!names.ok) throw new ToolError(`${UNREADABLE_MESSAGE}: ${source.fileName}.`, 'unreadable');
  const tables = names.names;

  let tableName: string;
  if (input.sheet === undefined || input.sheet === '') {
    if (tables.length !== 1) {
      throw new ToolError(`${source.fileName} has ${tables.length} sheets; choose one with the sheet option. Sheets: ${tables.join(', ')}.`);
    }
    tableName = tables[0]!;
  } else {
    const wanted = input.sheet;
    const found = tables.find((name) => sameName(name, wanted));
    if (found === undefined) throw new ToolError(`Sheet not found in ${source.fileName}: ${wanted}. Sheets: ${tables.join(', ')}.`, 'sheet_missing');
    tableName = found;
  }

  if (source.format === 'excel' || (source.format === 'csv' && input.delimiter === undefined)) {
    const read = readSheet(engineName(source.fileName, source.format), source.bytes, tableName);
    if (!read.ok) throw new ToolError(`${UNREADABLE_MESSAGE}: ${source.fileName}.`, 'unreadable');
    const delimiter = source.format === 'csv' ? detectCsvDelimiter(source.bytes) : undefined;
    return { ...source, sheet: read.sheet, tableName, tables, locations: ROW_LOCATIONS, ...(delimiter ? { delimiter } : {}) };
  }
  if (source.format === 'json' || source.format === 'jsonl') {
    const read = source.format === 'json' ? readJson(source.bytes, tableName, source.fileName, { records: input.records }) : readJsonLines(source.bytes, tableName, source.fileName);
    return {
      ...source,
      sheet: read.sheet,
      tableName,
      tables,
      locations: read.locations,
      json: read,
      ...(source.format === 'json' && hasRecords ? { records: input.records! } : {}),
    };
  }
  if (source.format === 'xml') {
    const read = readXml(source.bytes, tableName, source.fileName, { records: input.records });
    return { ...source, sheet: read.sheet, tableName, tables, locations: read.locations, xml: read, ...(hasRecords ? { records: input.records! } : {}) };
  }
  if (source.format === 'yaml') {
    const read = readYaml(source.bytes, tableName, source.fileName, { records: input.records });
    return { ...source, sheet: read.sheet, tableName, tables, locations: read.locations, json: read, ...(hasRecords ? { records: input.records! } : {}) };
  }
  if (source.format === 'fixed-width') {
    const layout = validateLayout(input.layout);
    const read = readFixedWidth(source.bytes, tableName, layout);
    return { ...source, sheet: read.sheet, tableName, tables, locations: read.locations, layout };
  }
  if (source.format === 'parquet') {
    const read: ParquetRead | undefined = cachedParquet({ path: source.path, fileName: source.fileName, size: source.size, mtimeMs: source.mtimeMs, bytes: source.bytes, tableName });
    if (read === undefined) throw new ParquetPending({ path: source.path, fileName: source.fileName, size: source.size, mtimeMs: source.mtimeMs, bytes: source.bytes, tableName });
    return { ...source, sheet: read.sheet, tableName, tables, locations: read.locations };
  }
  const read = readDelimited(source.bytes, tableName, {
    ...(input.delimiter ? { delimiter: input.delimiter } : {}),
    ...(source.format === 'csv' ? { candidates: CSV_DELIMITERS } : {}),
  });
  return { ...source, sheet: read.sheet, tableName, tables, delimiter: read.delimiter, locations: ROW_LOCATIONS };
}
