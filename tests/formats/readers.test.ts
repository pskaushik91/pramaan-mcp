/**
 * Format readers suite for JSON and JSON Lines (SPEC §6.1, §6.4, §6.5, §13; Phase 3 criteria 2 and 4): each reader gives the
 * tables of tests/expected/formats/readers.json, written by hand before the readers existed: headers, values with kinds and
 * display text, locations, record finding, flattening, arrays, null and missing members, lossless numbers, repeated members,
 * encodings and invalid files with their line and column. The test files are written by scripts/make-format-data.mjs.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { displayText, headerTexts, type Sheet, type Value } from '../../vendor/pramaan/src/engine/index';
import { ToolError } from '../../src/errors';
import { locationOfRow } from '../../src/locations';
import { numberValue, readJson, readJsonLines, type JsonRead } from '../../src/readers/json';
import { loadTable } from '../../src/tables';
import { context, root } from '../support/tools';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/readers.json'), 'utf8'));
const dataDir = path.join(root, 'tests/data/formats');
const stem = (file: string) => path.basename(file).replace(/\.[^.]+$/, '');

/** A value as the expectation writes it. */
function cellOf(value: Value): unknown[] {
  switch (value.type) {
    case 'blank':
      return ['blank'];
    case 'text':
      return ['text', value.text];
    case 'number':
      return ['number', value.number, value.display];
    case 'boolean':
      return ['boolean', value.boolean];
    default:
      return [value.type];
  }
}

const dataRows = (sheet: Sheet): Value[][] => sheet.rows.slice(1);
const locationsOf = (read: JsonRead): string[] => dataRows(read.sheet).map((_, i) => locationOfRow(read.locations, i + 2));

function readFile(file: string, options: { records?: string } = {}): JsonRead {
  const full = path.join(dataDir, file);
  const bytes = new Uint8Array(readFileSync(full));
  return file.endsWith('.jsonl') ? readJsonLines(bytes, stem(file), path.basename(file)) : readJson(bytes, stem(file), path.basename(file), options);
}

describe('the readers give the expected tables', () => {
  it('has the cases', () => expect(spec.cases.length).toBeGreaterThanOrEqual(23));

  it.each(spec.cases as { name: string; file: string; options: { records?: string }; expect: any }[])('$name', ({ file, options, expect: e }) => {
    const read = readFile(file, options);
    expect(headerTexts(read.sheet)).toEqual(e.headers);
    expect(dataRows(read.sheet).map((row) => row.map(cellOf))).toEqual(e.rows);
    expect(read.sheet.columnCount).toBe(e.headers.length);
    expect(read.sheet.rows.every((row) => row.length === e.headers.length)).toBe(true);
    expect(locationsOf(read)).toEqual(e.locations);
    expect(read.recordsFrom).toEqual(e.recordsFrom);
    expect(read.columns.map((c) => ({ header: c.header, nulls: c.nulls, missing: c.missing }))).toEqual(e.columnStats);
    expect(read.duplicateMembers).toEqual(e.duplicateMembers);
    // The text form of every value is what the app shows.
    expect(dataRows(read.sheet).flat().every((value) => typeof displayText(value) === 'string')).toBe(true);
  });

  it('gives the same table through the file tools (loadTable), whatever the extension says', () => {
    const e = spec.cases[0];
    const loaded = loadTable({ file: path.join(dataDir, e.file) }, context([root]));
    expect(loaded.format).toBe('json');
    expect(headerTexts(loaded.sheet)).toEqual(e.expect.headers);
    expect(loaded.tableName).toBe('basic');
    expect(loaded.tables).toEqual(['basic']);
    const jsonl = loadTable({ file: path.join(dataDir, 'jsonl/basic.jsonl') }, context([root]));
    expect(jsonl.format).toBe('jsonl');
    expect(jsonl.locations).toEqual({ kind: 'lines', first: 1, lines: [1, 3, 5] });
  });
});

describe('invalid and unusable files are refused with a message that says where', () => {
  it('has the cases', () => expect(spec.errors.length).toBeGreaterThanOrEqual(30));

  it.each(spec.errors as { name: string; file: string; options: { records?: string }; message: string }[])('$name', ({ file, options, message }) => {
    const full = path.normalize(path.join(dataDir, file));
    let thrown: unknown;
    try {
      loadTable({ file: full, ...options }, context([root]));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ToolError);
    expect((thrown as ToolError).message).toBe(message);
  });
});

describe('JSON numbers (SPEC §6.4)', () => {
  it.each(spec.numbers.cases as [string, 'number' | 'text'][])('%s is %s', (text, kind) => {
    const value = numberValue(text);
    expect(value.type).toBe(kind);
    if (value.type === 'number') {
      expect(value.display).toBe(text);
      expect(value.number).toBe(Number(text) === 0 ? 0 : Number(text));
    } else {
      expect(value).toEqual({ type: 'text', text });
    }
  });
});

describe('reading is deterministic and never uses dates (SPEC §6.1 rule 3)', () => {
  const files = ['json', 'jsonl'].flatMap((dir) => readdirSync(path.join(dataDir, dir)).map((name) => `${dir}/${name}`));

  it('reads every file twice with identical output (or the identical message)', () => {
    for (const file of files) {
      const attempt = () => {
        try {
          return JSON.stringify(readFile(file, file.endsWith('two-arrays.json') ? { records: '/orders' } : {}));
        } catch (error) {
          return (error as Error).message;
        }
      };
      expect(attempt(), file).toBe(attempt());
    }
  });
});

describe('the test files are regenerated identically (SPEC §13)', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-formats-'));
  afterAll(() => rmSync(temp, { recursive: true, force: true }));

  it('scripts/make-format-data.mjs writes the committed files byte for byte', () => {
    execFileSync(process.execPath, [path.join(root, 'scripts/make-format-data.mjs'), temp]);
    const list = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? list(path.join(dir, entry.name)).map((f) => `${entry.name}/${f}`) : [entry.name]));
    const committed = list(dataDir).sort();
    expect(list(temp).sort()).toEqual(committed);
    for (const file of committed) {
      expect(statSync(path.join(temp, file)).size, file).toBe(statSync(path.join(dataDir, file)).size);
      expect(readFileSync(path.join(temp, file)).equals(readFileSync(path.join(dataDir, file))), file).toBe(true);
    }
  });
});
