/** `export_results` (SPEC §7.7, §8.6): the sheets written, a changed source, an aggregated Comparison, JSON locations, and the Budget at 100,000 rows. Expected: tests/expected/exports/writes.json `export`. */
import { appendFileSync, cpSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { session } from '../support/session';
import { FULL_TOOLS, root } from '../support/tools';
import { copyOfDifferential, ORDERS_SETUP, tempFolder } from '../support/writes';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/exports/writes.json'), 'utf8')).export;
const cleanup: string[] = [];
afterEach(() => {
  for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const track = (dir: string) => (cleanup.push(dir), dir);

describe('what an export reports', () => {
  it('xlsx: the six sheets, the size on disk, the engine, and no warning while the sources are unchanged', async () => {
    const dir = track(copyOfDifferential());
    const s = session([dir], {}, FULL_TOOLS);
    const run = await s.compare({ setup: { ...ORDERS_SETUP } });
    const out = await s.exportResults({ run_id: run.structured.run_id! });
    expect((out.structured.written as { sheets: string[] }).sheets).toEqual(expected.xlsx.output.written.sheets);
    expect(out.structured.bytes).toBe(readFileSync(out.structured.path).length);
    expect(out.structured.format).toBe('xlsx');
    expect(out.text).not.toContain(expected.sourceChanged.warning);
    expect(out.output.links).toEqual([expect.objectContaining({ name: path.basename(out.structured.path), mimeType: expected.xlsx.output.linkedResource.mimeType })]);
  });

  it('json: the counts of the results file, and the size on disk', async () => {
    const dir = track(copyOfDifferential());
    const s = session([dir], {}, FULL_TOOLS);
    const run = await s.compare({ setup: { ...ORDERS_SETUP } });
    const out = await s.exportResults({ run_id: run.structured.run_id!, format: 'json' });
    const file = JSON.parse(readFileSync(out.structured.path, 'utf8'));
    expect(out.structured.written).toEqual({ counts: file.counts });
    expect(out.structured.bytes).toBe(readFileSync(out.structured.path).length);
    expect(out.output.links![0]!.mimeType).toBe('application/json');
  });

  it('a source file that changed after the run: still written from the stored run, with the warning', async () => {
    const dir = track(copyOfDifferential());
    const s = session([dir], {}, FULL_TOOLS);
    const run = await s.compare({ setup: { ...ORDERS_SETUP } });
    const source = path.join(dir, 'candidate', 'orders.csv');
    appendFileSync(source, '9999,Late,1,Open,2027-01-01,2027-01-01\n');
    utimesSync(source, new Date(), new Date(Date.now() + 5_000));
    for (const format of ['xlsx', 'json'] as const) {
      const out = await s.exportResults({ run_id: run.structured.run_id!, format });
      expect(out.text).toContain(expected.sourceChanged.warning);
      expect(readFileSync(out.structured.path).length).toBeGreaterThan(0);
    }
    const file = JSON.parse(readFileSync((await s.exportResults({ run_id: run.structured.run_id!, format: 'json' })).structured.path, 'utf8'));
    expect(JSON.stringify(file)).not.toContain('9999');
  });
});

describe('a run whose Comparison is aggregated', () => {
  it('has no Annotated Comparison sheet: the five-sheet list', async () => {
    const dir = track(tempFolder('aggregated'));
    cpSync(path.join(root, 'tests/data/formats/cross/base'), dir, { recursive: true });
    const s = session([dir], {}, FULL_TOOLS);
    const run = await s.compare({ setup: { comparison: { file: 'candidate.csv', aggregation: 'Aggregate by key' }, reference: { file: 'baseline.csv' }, keyPairs: ['id'], comparePairs: [{ comparison: 'amount', reference: 'amount', function: 'Sum' }] } });
    const out = await s.exportResults({ run_id: run.structured.run_id! });
    expect((out.structured.written as { sheets: string[] }).sheets).toEqual(['Summary', 'Results', 'Duplicates', 'Exceptions', 'Data Issues']);
    expect(typeof expected.aggregatedComparison).toBe('string');
  });
});

describe('JSON sources', () => {
  it('the JSON results file adds `locations` in the format\'s own terms beside `source_rows`', async () => {
    const dir = track(tempFolder('jsonl'));
    cpSync(path.join(root, 'tests/data/formats/cross/base'), dir, { recursive: true });
    const s = session([dir], {}, FULL_TOOLS);
    const run = await s.compare({ setup: { comparison: { file: 'candidate.jsonl' }, reference: { file: 'baseline.json' }, keyPairs: ['id'] } });
    const file = JSON.parse(readFileSync((await s.exportResults({ run_id: run.structured.run_id!, format: 'json' })).structured.path, 'utf8'));
    const rows = [...file.differences.mismatches, ...file.differences.only_in_comparison, ...file.differences.only_in_reference];
    expect(rows.length).toBeGreaterThan(0);
    const withLocations = rows.filter((r: any) => r.locations !== undefined);
    expect(withLocations.length).toBe(rows.length);
    for (const r of withLocations) {
      for (const l of r.locations.comparison ?? []) expect(l).toMatch(/^line \d+$/);
      for (const l of r.locations.reference ?? []) expect(l).toMatch(/^record \d+ \(\/.*\)$/);
    }
  });
});

describe('Budget', () => {
  it('the result is under 4,000 characters for a run of 100,000 rows, and the file is not subject to it', async () => {
    const dir = track(tempFolder('big'));
    const make = (name: string, change: boolean) => {
      const lines = ['id,amount'];
      for (let i = 1; i <= 100_000; i++) lines.push(`${i},${change && i % 1000 === 0 ? i + 1 : i}`);
      writeFileSync(path.join(dir, name), `${lines.join('\n')}\n`);
    };
    make('new.csv', true);
    make('old.csv', false);
    const s = session([dir], {}, FULL_TOOLS);
    const run = await s.compare({ setup: { comparison: { file: 'new.csv' }, reference: { file: 'old.csv' }, keyPairs: ['id'] } });
    for (const format of ['xlsx', 'json'] as const) {
      const out = await s.exportResults({ run_id: run.structured.run_id!, format });
      expect(out.text.length).toBeLessThan(4_000);
      expect(JSON.stringify(out.structured).length).toBeLessThan(4_000);
      expect(out.structured.bytes).toBe(readFileSync(out.structured.path).length);
    }
  }, 120_000);
});
