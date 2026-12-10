/**
 * The Parquet reader (SPEC §6.8). A Parquet file is a table with typed columns, so the top-level columns are the columns
 * of the table and every row is a record; locations are `record N`. Parquet is decoded with `hyparquet`, which has no
 * native code and no WebAssembly here (its Snappy is plain JavaScript, and the other codecs come from the plain
 * JavaScript decoders of `hyparquet-compressors`, imported file by file so that its WebAssembly Snappy is not bundled).
 *
 * `hyparquet` is asynchronous, so this reader is too (docs/phase-8-report.md §5, D-P8 explains how the synchronous
 * file tools use it: `src/parquet-cache.ts`). How a value is shown is decided in `valueOf` below (decisions D-P1 to D-P7
 * of the report): an integer is a number with its digits as its display text, a 64-bit integer beyond 2^53 is text, a FLOAT shows the
 * shortest decimal that gives the same 32-bit float, a DOUBLE shows JavaScript's shortest text, NaN and the infinities
 * are text, a decimal shows exactly its scale's digits, a DATE or time stamp is a date value read as written, a list or
 * a struct is compact JSON, and binary is lower-case hexadecimal text. No JavaScript `Date` is used.
 */
import { parquetMetadata, parquetRead } from 'hyparquet';
import { decompressBrotli } from 'hyparquet-compressors/src/brotli.js';
import { gunzip } from 'hyparquet-compressors/src/gzip.js';
import { decompressLz4, decompressLz4Raw } from 'hyparquet-compressors/src/lz4.js';
import { decompress as decompressZstd } from 'fzstd';
import { BLANK, dateToSerial, formatDate, fromDayNumber, isoDate, type Sheet, type Value } from '../../vendor/pramaan/src/engine/index';
import { ToolError } from '../errors';
import type { RowLocations } from '../locations';

export interface ParquetRead {
  sheet: Sheet;
  locations: RowLocations;
  /** The column names, in file order. */
  columns: string[];
}

const compressors = {
  GZIP: (input: Uint8Array, length: number) => gunzip(input, new Uint8Array(length)),
  BROTLI: decompressBrotli,
  ZSTD: (input: Uint8Array) => decompressZstd(input),
  LZ4: decompressLz4,
  LZ4_RAW: decompressLz4Raw,
};

export const notParquetMessage = (fileName: string): string => `${fileName} is not a Parquet file, or it is damaged.`;

/** A date or time stamp as the parsers below hand it on: its day count and, for a time stamp, the microseconds into that day. */
interface Stamp {
  parquetStamp: true;
  days: number;
  /** Microseconds since the start of the day; null for a DATE. */
  micros: bigint | null;
}

const MICROS_PER_DAY = 86_400_000_000n;

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b < 0n ? q - 1n : q;
}

const stampOf = (units: bigint, perMicro: bigint, multiply: boolean): Stamp => {
  const micros = multiply ? units * perMicro : floorDiv(units, perMicro);
  const days = floorDiv(micros, MICROS_PER_DAY);
  return { parquetStamp: true, days: Number(days), micros: micros - days * MICROS_PER_DAY };
};

const parsers = {
  timestampFromMilliseconds: (millis: bigint): Stamp => stampOf(millis, 1000n, true),
  timestampFromMicroseconds: (micros: bigint): Stamp => stampOf(micros, 1n, true),
  timestampFromNanoseconds: (nanos: bigint): Stamp => stampOf(nanos, 1000n, false),
  dateFromDays: (days: number): Stamp => ({ parquetStamp: true, days, micros: null }),
  jsonFromBytes: (bytes: Uint8Array): unknown => bytes && new TextDecoder().decode(bytes),
};

const isStamp = (value: unknown): value is Stamp => typeof value === 'object' && value !== null && (value as { parquetStamp?: unknown }).parquetStamp === true;

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** The value of a stamp as the engine reads a date cell: the calendar date, and `hh:mm` when there is a time of day (seconds dropped). */
function dateValue(stamp: Stamp): Value {
  const date = fromDayNumber(stamp.days);
  const seconds = stamp.micros === null ? 0 : Math.round(Number(stamp.micros) / 1e6);
  const serialDay = dateToSerial(date, false);
  if (seconds === 0 || seconds >= 86_400) {
    return { type: 'date', date: isoDate(date), display: formatDate(date), serial: serialDay, format: 'dd/mm/yyyy' };
  }
  const minutes = Math.floor(seconds / 60);
  const time = `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
  return { type: 'date', date: isoDate(date), time, display: `${formatDate(date)} ${time}`, serial: serialDay + seconds / 86_400, format: 'dd/mm/yyyy hh:mm' };
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** The two's complement integer of big-endian bytes. */
function unscaledOf(raw: unknown): bigint | null {
  if (typeof raw === 'bigint') return raw;
  if (typeof raw === 'number') return BigInt(raw);
  if (raw instanceof Uint8Array) {
    if (raw.length === 0) return 0n;
    let value = 0n;
    for (const byte of raw) value = value * 256n + BigInt(byte);
    const bits = BigInt(raw.length * 8);
    return value >= 1n << (bits - 1n) ? value - (1n << bits) : value;
  }
  return null;
}

/** An unscaled integer and a scale as exact decimal text with exactly `scale` digits after the point. */
export function decimalText(unscaled: bigint, scale: number): string {
  const negative = unscaled < 0n;
  const digits = (negative ? -unscaled : unscaled).toString();
  if (scale <= 0) return `${negative ? '-' : ''}${digits}${'0'.repeat(-scale)}`;
  const padded = digits.padStart(scale + 1, '0');
  return `${negative ? '-' : ''}${padded.slice(0, padded.length - scale)}.${padded.slice(padded.length - scale)}`;
}

const stripZeros = (text: string): string => (text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text);

const numberCell = (number: number, display: string): Value => ({ type: 'number', number: number === 0 ? 0 : number, display, format: 'General' });

function float32Text(value: number): string {
  for (let precision = 1; precision <= 9; precision++) {
    const candidate = value.toPrecision(precision);
    if (Math.fround(Number(candidate)) === value) return String(Number(candidate));
  }
  return String(value);
}

function doubleValue(value: number, display: string): Value {
  if (Number.isNaN(value)) return { type: 'text', text: 'NaN' };
  if (value === Infinity) return { type: 'text', text: 'Infinity' };
  if (value === -Infinity) return { type: 'text', text: '-Infinity' };
  return numberCell(value, display);
}

/** Compact JSON text of a decoded nested value: object members sorted by name, 64-bit integers and binary written out. */
function jsonOf(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : JSON.stringify(String(value));
  if (isStamp(value)) {
    const v = dateValue(value);
    return JSON.stringify(v.type === 'date' ? v.display : '');
  }
  if (value instanceof Uint8Array) return JSON.stringify(hex(value));
  if (ArrayBuffer.isView(value)) return `[${Array.from(value as unknown as ArrayLike<number | bigint>, (v) => jsonOf(v)).join(',')}]`;
  if (Array.isArray(value)) return `[${value.map(jsonOf).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${jsonOf(v)}`).join(',')}}`;
}

interface Column {
  name: string;
  type: string | undefined;
  /** The scale of a DECIMAL column, else null. */
  scale: number | null;
  nested: boolean;
  isEnum: boolean;
}

function valueOf(raw: unknown, column: Column): Value {
  if (raw === null || raw === undefined) return BLANK;
  if (column.nested) return { type: 'text', text: jsonOf(raw) };
  if (column.scale !== null) {
    const unscaled = unscaledOf(raw);
    if (unscaled === null) return { type: 'text', text: String(raw) };
    const text = decimalText(unscaled, column.scale);
    const n = Number(text);
    return String(n) === stripZeros(text) ? numberCell(n, text) : { type: 'text', text };
  }
  if (isStamp(raw)) return dateValue(raw);
  if (typeof raw === 'boolean') return { type: 'boolean', boolean: raw };
  if (typeof raw === 'string') return { type: 'text', text: raw };
  if (typeof raw === 'bigint') {
    const n = Number(raw);
    return Number.isSafeInteger(n) ? numberCell(n, raw.toString()) : { type: 'text', text: raw.toString() };
  }
  if (typeof raw === 'number') {
    if (column.type === 'FLOAT') {
      if (!Number.isFinite(raw)) return doubleValue(raw, '');
      const shortest = float32Text(raw);
      return numberCell(Number(shortest), shortest);
    }
    if (column.type === 'DOUBLE') return doubleValue(raw, Object.is(raw, -0) ? '-0' : String(raw));
    return numberCell(raw, String(raw));
  }
  if (raw instanceof Uint8Array) {
    if (column.isEnum) return { type: 'text', text: new TextDecoder().decode(raw) };
    return { type: 'text', text: hex(raw) };
  }
  return { type: 'text', text: jsonOf(raw) };
}

interface SchemaElement {
  name: string;
  type?: string;
  converted_type?: string;
  logical_type?: { type: string };
  num_children?: number;
  scale?: number;
}

/** The top-level columns of the schema, with what is needed to show their values. */
function columnsOf(schema: SchemaElement[]): { columns: Column[]; decimalIndexes: number[] } {
  const columns: Column[] = [];
  const decimalIndexes: number[] = [];
  const root = schema[0];
  let i = 1;
  for (let remaining = root?.num_children ?? 0; remaining > 0 && i < schema.length; remaining--) {
    const element = schema[i]!;
    const children = element.num_children ?? 0;
    const nested = children > 0;
    const decimal = !nested && (element.converted_type === 'DECIMAL' || element.logical_type?.type === 'DECIMAL');
    if (decimal) decimalIndexes.push(i);
    columns.push({
      name: element.name,
      type: element.type,
      scale: decimal ? (element.scale ?? 0) : null,
      nested,
      isEnum: element.converted_type === 'ENUM' || element.logical_type?.type === 'ENUM',
    });
    // Skip this column's own descendants.
    let pending = children;
    i++;
    while (pending > 0 && i < schema.length) {
      pending += (schema[i]!.num_children ?? 0) - 1;
      i++;
    }
  }
  return { columns, decimalIndexes };
}

/** Reads a Parquet file into a table named `tableName`. Throws a `ToolError` when the file is not Parquet or is damaged. */
export async function readParquet(bytes: Uint8Array, tableName: string, fileName: string): Promise<ParquetRead> {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  try {
    const metadata = parquetMetadata(buffer);
    const { columns, decimalIndexes } = columnsOf(metadata.schema as SchemaElement[]);
    // A decimal is read as its unscaled integer, so that no digit passes through a floating point number.
    const exact = structuredClone(metadata);
    for (const index of decimalIndexes) {
      const element = exact.schema[index] as unknown as Record<string, unknown>;
      delete element['converted_type'];
      delete element['logical_type'];
    }
    let rows: unknown[][] = [];
    await parquetRead({
      file: buffer,
      metadata: exact,
      parsers,
      compressors,
      utf8: false,
      onComplete: (data: unknown[][]) => {
        rows = data;
      },
    });
    const header: Value[] = columns.map((column): Value => ({ type: 'text', text: column.name }));
    const sheetRows: Value[][] = [header];
    for (const row of rows) sheetRows.push(columns.map((column, c) => valueOf(row[c], column)));
    const sheet: Sheet = { name: tableName, rows: sheetRows, columnCount: columns.length, merges: [], hiddenRows: [], date1904: false };
    return { sheet, locations: { kind: 'records', pointer: null }, columns: columns.map((c) => c.name) };
  } catch (error) {
    if (error instanceof ToolError) throw error;
    throw new ToolError(notParquetMessage(fileName));
  }
}
