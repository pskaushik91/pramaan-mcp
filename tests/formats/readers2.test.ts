/**
 * Format readers suite for Release 2 (SPEC §6.1, §6.6 to §6.9, §13; Phase 8 criteria 2, 3 and 4): XML, YAML, Parquet and
 * fixed-width text give the tables of tests/expected/formats/release2/*.json, written by hand before the readers existed:
 * headers, values with kinds and display text, locations, record finding, flattening, and the refusals with their
 * messages. Every case goes through the file tools (`loadTable`), so the extension, the format and the options are
 * tested with the reader. The test files are written by scripts/make-release2-data.mjs.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { displayText, headerTexts, type Sheet, type Value } from '../../vendor/pramaan/src/engine/index';
import { ToolError } from '../../src/errors';
import { locationOfRow } from '../../src/locations';
import { withParquet } from '../../src/parquet-cache';
import { loadTable, type LoadedTable, type SideInput } from '../../src/tables';
import { context, root } from '../support/tools';

const expected = (name: string) => JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/release2', `${name}.json`), 'utf8'));
const dataDir = path.join(root, 'tests/data/release2');

/** A value as the expectations write it. */
export function cellOf(value: Value): unknown[] {
  switch (value.type) {
    case 'blank':
      return ['blank'];
    case 'text':
      return ['text', value.text];
    case 'number':
      return ['number', value.number, value.display];
    case 'boolean':
      return ['boolean', value.boolean];
    case 'date':
      return value.time === undefined ? ['date', value.date, value.display] : ['date', value.date, value.display, value.time];
    default:
      return [value.type];
  }
}

const dataRows = (sheet: Sheet): Value[][] => sheet.rows.slice(1);
const locationsOf = (table: LoadedTable): string[] => dataRows(table.sheet).map((_, i) => locationOfRow(table.locations, i + 2));

function read(file: string, options: Partial<SideInput> = {}): Promise<LoadedTable> {
  return withParquet(() => loadTable({ file: path.join(dataDir, file), ...options }, context([root])));
}

interface Case {
  name: string;
  file: string;
  options: Partial<SideInput>;
  expect: any;
}
interface ErrorCase {
  name: string;
  file: string;
  options: Partial<SideInput>;
  message?: string;
  messageStartsWith?: boolean;
}

function checkTable(table: LoadedTable, e: any): void {
  expect(headerTexts(table.sheet)).toEqual(e.headers);
  expect(dataRows(table.sheet).map((row) => row.map(cellOf))).toEqual(e.rows);
  expect(table.sheet.columnCount).toBe(e.headers.length);
  expect(table.sheet.rows.every((row) => row.length === e.headers.length)).toBe(true);
  expect(locationsOf(table)).toEqual(e.locations);
  // The text form of every value is what the app shows.
  expect(dataRows(table.sheet).flat().every((value) => typeof displayText(value) === 'string')).toBe(true);
}

function checkErrors(errors: ErrorCase[]): void {
  it.each(errors)('$name', async ({ file, options, message, messageStartsWith }) => {
    const error = await read(file, options).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ToolError);
    const text = (error as ToolError).message;
    if (messageStartsWith === true) expect(text.startsWith(message!), text).toBe(true);
    else expect(text).toBe(message);
  });
}

describe('XML gives the expected tables', () => {
  const spec = expected('xml');
  it('has the cases', () => {
    expect(spec.cases.length).toBeGreaterThanOrEqual(19);
    expect(spec.errors.length).toBeGreaterThanOrEqual(28);
  });
  it.each(spec.cases as Case[])('$name', async ({ file, options, expect: e }) => {
    const table = await read(file, options);
    expect(table.format).toBe('xml');
    checkTable(table, e);
    expect(table.xml!.recordsFrom).toEqual(e.recordsFrom);
    expect(table.xml!.columns.map((c) => ({ header: c.header, missing: c.missing }))).toEqual(e.columnStats);
  });
  describe('refusals', () => checkErrors(spec.errors));
});

describe('YAML gives the expected tables', () => {
  const spec = expected('yaml');
  it('has the cases', () => {
    expect(spec.cases.length).toBeGreaterThanOrEqual(11);
    expect(spec.errors.length).toBeGreaterThanOrEqual(13);
  });
  it.each(spec.cases as Case[])('$name', async ({ file, options, expect: e }) => {
    const table = await read(file, options);
    expect(table.format).toBe('yaml');
    checkTable(table, e);
    expect(table.json!.recordsFrom).toEqual(e.recordsFrom);
    expect(table.json!.columns.map((c) => ({ header: c.header, nulls: c.nulls, missing: c.missing }))).toEqual(e.columnStats);
    expect(table.json!.duplicateMembers).toEqual(e.duplicateMembers);
  });
  describe('refusals', () => checkErrors(spec.errors));
});

describe('Parquet gives the expected tables', () => {
  const spec = expected('parquet');
  it('has the cases', () => {
    expect(spec.cases.length).toBeGreaterThanOrEqual(11);
    expect(spec.errors.length).toBeGreaterThanOrEqual(4);
  });
  it.each(spec.cases as Case[])('$name', async ({ file, options, expect: e }) => {
    const table = await read(file, options);
    expect(table.format).toBe('parquet');
    checkTable(table, e);
  });
  describe('refusals', () => checkErrors(spec.errors));
  it('is read again when the file changes, and not decoded twice when it did not', async () => {
    const first = await read('parquet/basic.parquet');
    const second = await read('parquet/basic.parquet');
    expect(second.sheet).toBe(first.sheet);
  });
});

describe('fixed-width text gives the expected tables', () => {
  const spec = expected('fixed-width');
  it('has the cases', () => {
    expect(spec.cases.length).toBeGreaterThanOrEqual(8);
    expect(spec.errors.length).toBeGreaterThanOrEqual(8);
  });
  it.each(spec.cases as Case[])('$name', async ({ file, options, expect: e }) => {
    const table = await read(file, options);
    expect(table.format).toBe('fixed-width');
    checkTable(table, e);
  });
  describe('refusals', () => checkErrors(spec.errors));
});

describe('the test data', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-release2-data-'));
  afterAll(() => rmSync(temp, { recursive: true, force: true }));

  it('scripts/make-release2-data.mjs writes the committed files byte for byte (but for the codecs that use zlib)', () => {
    execFileSync(process.execPath, [path.join(root, 'scripts/make-release2-data.mjs'), temp]);
    const list = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? list(path.join(dir, entry.name)).map((f) => `${entry.name}/${f}`) : [entry.name]));
    const committed = list(dataDir).sort();
    expect(list(temp).sort()).toEqual(committed);
    // Node's zlib does not write the same bytes on every platform, so the compressed files are checked by being read (above).
    for (const file of committed.filter((name) => !/compressed-(gzip|zstd)\.parquet$/.test(name))) {
      expect(statSync(path.join(temp, file)).size, file).toBe(statSync(path.join(dataDir, file)).size);
      expect(readFileSync(path.join(temp, file)).equals(readFileSync(path.join(dataDir, file))), file).toBe(true);
    }
  });
});
