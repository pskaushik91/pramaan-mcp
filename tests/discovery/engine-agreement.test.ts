/**
 * Phase 1: where this repository computes something the engine also computes, the two agree. The server adds no comparison
 * logic (CLAUDE.md): suggest_setup's key statistics are read off Pramaan's own key forms, and this test proves it by
 * preparing the suggested Setup with the engine's `prepare` and comparing counts; the delimited text reader equals
 * Pramaan's CSV reader on every CSV file of its test data.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepare, readSheet } from '../../vendor/pramaan/src/engine/index';
import { readDelimited } from '../../src/readers/delimited';
import { normaliseSetup, type InlineSetup } from '../../src/setup-input';
import { similarity, words } from '../../src/suggest';
import { suggestSetup } from '../../src/tools/suggest-setup';
import { ALL_TOOLS, context, root } from '../support/tools';

describe("suggest_setup's key statistics equal the engine's preparation", () => {
  const dir = path.join(root, 'tests/expected/suggest');
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const spec = JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
    if (spec.expect.setup === null) continue;
    it(name.replace(/\.json$/, ''), () => {
      const ctx = context([root]);
      const suggested = (suggestSetup({ comparison: spec.comparison, reference: spec.reference, excludeColumns: spec.excludeColumns }, ctx, ALL_TOOLS).structured as any);
      const setup: InlineSetup = {
        comparison: { file: spec.comparison.file, ...(spec.comparison.filters ? { filters: spec.comparison.filters } : {}) },
        reference: { file: spec.reference.file, ...(spec.reference.filters ? { filters: spec.reference.filters } : {}) },
        keyPairs: suggested.setup.keyPairs,
      } as InlineSetup;
      const normalised = normaliseSetup({ setup }, ctx);
      const prepared = prepare(normalised.setup, { comparison: normalised.tables.comparison.sheet, reference: normalised.tables.reference.sheet });

      const duplicateKeys = (side: 'Comparison' | 'Reference') => prepared.duplicates.filter((d) => d.repeatsOn.includes(side)).length;
      const blankKeys = (side: 'Comparison' | 'Reference') =>
        prepared.dataIssues.filter((i) => i.side === side && (i.type === 'Blank key' || i.type === 'Partly blank key')).reduce((n, i) => n + i.rows.length, 0);
      const keysOf = (side: 'comparison' | 'reference') =>
        new Set([...prepared[side].rows.map((r) => r.compositeKey), ...prepared.duplicates.filter((d) => d.rows[side].length > 0).map((d) => d.compositeKey)]);
      const c = keysOf('comparison');
      const r = keysOf('reference');
      const both = [...c].filter((key) => r.has(key)).length;

      const key = suggested.key;
      expect(key.duplicate_keys).toEqual({ comparison: duplicateKeys('Comparison'), reference: duplicateKeys('Reference') });
      expect(key.blank_keys).toEqual({ comparison: blankKeys('Comparison'), reference: blankKeys('Reference') });
      expect(key.found_on_both).toBe(both);
      expect(key.only_in_comparison).toBe(c.size - both);
      expect(key.only_in_reference).toBe(r.size - both);
    });
  }
});

describe('the delimited text reader equals Pramaan\'s CSV reader', () => {
  const folder = path.join(root, 'vendor/pramaan/test-data');
  const csvs = readdirSync(folder).filter((n) => n.toLowerCase().endsWith('.csv') && !n.startsWith('.') && !n.startsWith('~$'));
  it('has CSV files to read', () => expect(csvs.length).toBeGreaterThan(8));
  it.each(csvs)('%s', (name) => {
    const bytes = new Uint8Array(readFileSync(path.join(folder, name)));
    const theirs = readSheet(name, bytes, name.replace(/\.csv$/i, ''));
    if (!theirs.ok) throw new Error('Pramaan could not read its own test file');
    const ours = readDelimited(bytes, theirs.sheet.name, { candidates: ['\t', ';', ','] }).sheet;
    expect(ours.rows).toEqual(theirs.sheet.rows);
    expect(ours.columnCount).toBe(theirs.sheet.columnCount);
  });
});

describe('header similarity (SPEC §7.3 step 1)', () => {
  it.each([
    ['Notional', 'Notional Amt', 'contains'],
    ['customerId', 'customer_id', 'same_words'],
    ['Customer ID', 'CustomerID', 'same_words'],
    ['Trade Date', 'Date of Trade', 'shared_words'],
    ['Counterparty', 'Counterpart', 'contains'],
    ['Quantity', 'Qantity', 'similar_spelling'],
  ] as const)('%s and %s: %s', (a, b, why) => expect(similarity(a, b)?.why).toBe(why));
  it.each([
    ['Amount', 'Currency'],
    ['ID', 'Name'],
    ['', 'Name'],
    ['Qty', 'Rate'],
  ])('%s and %s do not look alike', (a, b) => expect(similarity(a, b)).toBeNull());
  it('splits words at separators and at lower-to-upper case changes, in lower case', () => {
    expect(words('customerId')).toEqual(['customer', 'id']);
    expect(words('Trade_Date-2')).toEqual(['trade', 'date', '2']);
    expect(words('  ')).toEqual([]);
  });
});
