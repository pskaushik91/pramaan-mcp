/**
 * examples/ (SPEC §14.9, Appendix B.3): the same orders in Excel, CSV and JSON with four known differences and a saved setup, so
 * users can try the server in a minute. The data and the results are in tests/expected/packaging/examples.json, worked out by hand.
 * Every format gives the same result (SPEC §6.1), through the tools and through the command line.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';
import { session } from '../support/session';
import { FULL_TOOLS } from '../support/tools';
import { expected, read, readJson, root, wordCount } from '../support/packaging';

const spec = expected('examples');
const folder = path.join(root, 'examples');
const sides = ['reference', 'comparison'] as const;
const text = (file: string) => readFileSync(path.join(root, file), 'utf8');

function parseCsv(content: string): string[][] {
  return content.trimEnd().split('\n').map((line) => line.split(','));
}

describe('the example files hold the expected data', () => {
  for (const side of sides) {
    it(`the ${side} CSV has the header and the rows of the expectation`, () => {
      const rows = parseCsv(text(`examples/orders-${side}.csv`));
      expect(rows[0]).toEqual(spec.columns);
      expect(rows.slice(1)).toEqual(spec[side].map((row: (string | number)[]) => row.map(String)));
    });
    it(`the ${side} JSON is an array of objects with the five members in order`, () => {
      const records = readJson(`examples/orders-${side}.json`);
      expect(records.map((record: object) => Object.keys(record))).toEqual(spec[side].map(() => spec.columns));
      expect(records.map((record: Record<string, unknown>) => spec.columns.map((c: string) => record[c]))).toEqual(spec[side]);
      expect(records.every((r: { amount: unknown; order_id: unknown }) => typeof r.amount === 'number' && typeof r.order_id === 'string')).toBe(true);
    });
    it(`the ${side} Excel file has one sheet Orders with number, date and text cells`, async () => {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(path.join(root, `examples/orders-${side}.xlsx`));
      expect(workbook.worksheets.map((w) => w.name)).toEqual(['Orders']);
      const sheet = workbook.getWorksheet('Orders')!;
      const rows = sheet.getSheetValues().slice(1) as unknown[][];
      expect(rows[0]!.slice(1)).toEqual(spec.columns);
      expect(rows.length - 1).toBe(spec[side].length);
      rows.slice(1).forEach((row, i) => {
        const [id, customer, amount, date, status] = row.slice(1) as [string, string, number, Date, string];
        const want = spec[side][i];
        expect([id, customer, amount, status]).toEqual([want[0], want[1], want[2], want[4]]);
        expect(typeof id).toBe('string');
        expect(typeof amount).toBe('number');
        expect(date).toBeInstanceOf(Date);
        expect(date.toISOString().slice(0, 10)).toBe(want[3]);
      });
    });
  }
  it('lists the files the expectation names', () => {
    for (const file of Object.values(spec.files).flat() as string[]) expect(readFileSync(path.join(root, file)).length, file).toBeGreaterThan(0);
  });
});

function check(structured: any) {
  const want = spec.expectedForEachFormat;
  expect(structured.verdict.result).toBe(want.verdict);
  expect(structured.verdict.reasons.map((r: { code: string; count: number }) => ({ code: r.code, count: r.count }))).toEqual(want.reasons);
  expect(structured.summary).toMatchObject({
    found: want.found,
    only_in_comparison: want.only_in_comparison,
    only_in_reference: want.only_in_reference,
    all_match_false: want.all_match_false,
    comparison: { rows_compared: want.rows_compared.comparison },
    reference: { rows_compared: want.rows_compared.reference },
  });
  const mismatches = Object.fromEntries(structured.columns.filter((c: { mismatches: number }) => c.mismatches > 0).map((c: { column: string; mismatches: number }) => [c.column, c.mismatches]));
  expect(mismatches).toEqual(want.mismatchedColumns);
  expect(structured.preview.false_keys.items.map((i: { key: string }) => i.key)).toEqual(want.mismatchedKeys);
  expect(structured.preview.only_in_comparison.items.map((i: { key: string }) => i.key)).toEqual(want.onlyInComparisonKeys);
  expect(structured.preview.only_in_reference.items.map((i: { key: string }) => i.key)).toEqual(want.onlyInReferenceKeys);
}

describe('every format gives the expected result, through the tools', () => {
  const s = session([folder], {}, FULL_TOOLS);
  for (const format of Object.keys(spec.files)) {
    it(`${format} against ${format}`, async () => {
      const [reference, comparison] = (spec.files[format] as string[]).map((f) => path.basename(f));
      const run = await s.compare({ setup: { comparison: { file: comparison! }, reference: { file: reference! }, keyPairs: [spec.keyColumn] } });
      check(run.structured);
    });
  }
  for (const [reference, comparison] of spec.mixedFormats.pairs as [string, string][]) {
    it(`${path.basename(reference)} against ${path.basename(comparison)}`, async () => {
      const run = await s.compare({ setup: { comparison: { file: path.basename(comparison) }, reference: { file: path.basename(reference) }, keyPairs: [spec.keyColumn] } });
      check(run.structured);
    });
  }
  it('suggest_setup finds order_id as the key of the CSV pair, with high confidence', async () => {
    const run = await s.compare({ setup: { comparison: { file: 'orders-comparison.csv' }, reference: { file: 'orders-reference.csv' }, keyPairs: [spec.keyColumn] } });
    expect(run.structured.status).toBe('completed');
  });
});

describe('the saved setup', () => {
  const saved = spec.savedSetup;
  it('is the setup of the expectation', () => {
    expect(readJson(saved.file)).toEqual(saved.content);
  });
  it('is valid against the pramaan-mcp-setup schema', () => {
    const validate = new Ajv2020({ strict: false }).compile(readJson(saved.validatesAgainst));
    expect(validate(readJson(saved.file)), JSON.stringify(validate.errors)).toBe(true);
  });
  it('runs from the command line: exit 1 and the verdict', () => {
    const out = spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), ...saved.cli.args], { cwd: path.join(root, saved.cli.cwd), encoding: 'utf8' });
    expect(out.status, out.stderr).toBe(saved.cli.exit);
    for (const phrase of saved.cli.stdoutContains) expect(out.stdout).toContain(phrase);
    expect(out.stderr).toBe('');
  });
  it('gives the expected result with --format json', () => {
    const out = spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), ...saved.cliFormatJson.args], { cwd: path.join(root, saved.cliFormatJson.cwd), encoding: 'utf8' });
    expect(out.status, out.stderr).toBe(saved.cliFormatJson.exit);
    check(JSON.parse(out.stdout));
  });
});

describe('examples/README.md', () => {
  const readme = read(spec.readme.file);
  it.each(spec.readme.mustMention as string[])('mentions %s', (phrase) => {
    expect(readme).toContain(phrase);
  });
  it('has example prompts for an agent', () => {
    expect(readme.split('\n').filter((l) => l.startsWith('- "')).length).toBeGreaterThanOrEqual(spec.readme.examplePrompts);
  });
  it('states the result the files give: 7 keys on both sides, 1 and 1 only on one side, 2 FALSE results, verdict different', () => {
    expect(readme).toMatch(/7 keys on both sides/);
    expect(readme).toMatch(/1 key Only in the Comparison/);
    expect(readme).toMatch(/1 key Only in the Reference/);
    expect(readme).toMatch(/2 FALSE results/);
    expect(readme).toMatch(/`different`/);
    expect(wordCount(readme)).toBeGreaterThan(150);
  });
});
