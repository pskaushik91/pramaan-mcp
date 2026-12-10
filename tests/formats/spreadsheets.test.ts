/**
 * Format readers suite, other spreadsheet formats (SPEC §6.2; Phase 8 criterion 2): `.ods` and `.xlsb` workbooks, built by
 * the test with SheetJS from tests/expected/formats/release2/spreadsheets.json, read through the file tools give the table
 * of the expectation; a damaged workbook is refused like a damaged `.xlsx`; the extensions map to the formats the
 * expectation lists. `.numbers` is accepted by extension only (docs/phase-8-report.md §7: no Numbers file could be made).
 */
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { headerTexts, type Value } from '../../vendor/pramaan/src/engine/index';
import { ToolError } from '../../src/errors';
import { formatOfName, loadTable } from '../../src/tables';
import { context, root } from '../support/tools';
import { writeWorkbook } from '../support/workbook';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/release2/spreadsheets.json'), 'utf8'));
let dir: string;
beforeAll(() => {
  dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-sheets-')));
  for (const type of spec.formats as ('ods' | 'xlsb')[]) {
    writeWorkbook(path.join(dir, `book.${type}`), Object.fromEntries(Object.entries(spec.workbook as Record<string, any[][]>).map(([name, rows]) => [name, { rows }])), type);
  }
  for (const extension of spec.unreadable.extensions as string[]) writeFileSync(path.join(dir, `broken.${extension}`), spec.unreadable.bytes);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const cellOf = (value: Value): unknown[] => {
  switch (value.type) {
    case 'text':
      return ['text', value.text];
    case 'number':
      return ['number', value.number];
    case 'boolean':
      return ['boolean', value.boolean];
    case 'date':
      return ['date', value.date];
    default:
      return ['blank'];
  }
};
const read = (file: string, options: object = {}) => loadTable({ file: path.join(dir, file), ...options }, context([dir]));
const messageOf = (action: () => unknown): string => {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    return (error as ToolError).message;
  }
  throw new Error('did not throw');
};

describe.each(spec.formats as string[])('.%s workbooks', (type) => {
  it('lists their sheets and reads the named one as the expectation says', () => {
    const table = read(`book.${type}`, { sheet: spec.expect.sheet });
    expect(table.format).toBe('excel');
    expect(table.tables).toEqual(spec.expect.tables);
    expect(table.locations).toEqual({ kind: 'rows' });
    expect(headerTexts(table.sheet)).toEqual(spec.expect.headers);
    expect(table.sheet.rows.slice(1).map((row) => row.map(cellOf))).toEqual(spec.expect.rows);
  });

  it.each(spec.errors as { name: string; options: object; message: string }[])('$name', ({ options, message }) => {
    expect(messageOf(() => read(`book.${type}`, options))).toBe(message.replace('%s', type));
  });
});

describe('damaged workbooks', () => {
  it.each(spec.unreadable.extensions as string[])('a damaged .%s file is unreadable, like a damaged .xlsx', (extension) => {
    expect(messageOf(() => read(`broken.${extension}`))).toBe(spec.unreadable.message.replace('%s', extension));
  });
});

describe('extensions', () => {
  it.each(Object.entries(spec.extensions as Record<string, string>))('.%s is read as %s', (extension, format) => {
    expect(formatOfName(`x.${extension}`)).toBe(format);
    expect(formatOfName(`x.${extension.toUpperCase()}`)).toBe(format);
  });
});
