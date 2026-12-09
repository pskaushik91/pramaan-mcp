/**
 * Phase 1 criterion 4: suggest_setup matches every hand-written expectation in tests/expected/suggest/ (key, alternatives,
 * confidence and reasons, possible pairs, volatile columns, the aggregate alternative). The expectations were written from
 * SPEC §7.3 and the decisions of docs/phase-1-report.md before this code existed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { suggestSetup } from '../../src/tools/suggest-setup';
import { ALL_TOOLS, context, root } from '../support/tools';

const dir = path.join(root, 'tests/expected/suggest');
const cases = readdirSync(dir)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({ name: name.replace(/\.json$/, ''), spec: JSON.parse(readFileSync(path.join(dir, name), 'utf8')) }));

describe('suggest_setup against the hand-written expectations', () => {
  it('has the thirteen cases', () => expect(cases).toHaveLength(13));

  it.each(cases)('$name', ({ spec }) => {
    const out = suggestSetup({ comparison: spec.comparison, reference: spec.reference, excludeColumns: spec.excludeColumns }, context(), ALL_TOOLS);
    const result = out.structured as any;
    const e = spec.expect;

    expect(result.confidence).toBe(e.confidence);
    expect(result.reasons.map((r: any) => (r.side ? { code: r.code, side: r.side } : { code: r.code }))).toEqual(e.reasons);

    if (e.setup === null) {
      expect(result.setup).toBeNull();
      expect(result.key).toBeNull();
    } else {
      expect(result.setup.keyPairs).toEqual(e.keyPairs);
      expect(result.setup.comparePairs.map(({ comparison, reference }: any) => ({ comparison, reference }))).toEqual(e.comparePairs);
      expect(result.compare_pairs_omitted).toBe(false);
      const key = result.key;
      expect(key.columns).toEqual(e.keyPairs);
      expect({
        rows: key.rows,
        duplicateKeys: key.duplicate_keys,
        blankKeys: key.blank_keys,
        foundOnBoth: key.found_on_both,
        onlyInComparison: key.only_in_comparison,
        onlyInReference: key.only_in_reference,
        coverage: key.coverage,
      }).toEqual(e.key);
    }

    expect(
      result.alternatives.map((a: any) => ({
        keyPairs: a.key.columns,
        key: {
          rows: a.key.rows,
          duplicateKeys: a.key.duplicate_keys,
          blankKeys: a.key.blank_keys,
          foundOnBoth: a.key.found_on_both,
          onlyInComparison: a.key.only_in_comparison,
          onlyInReference: a.key.only_in_reference,
          coverage: a.key.coverage,
        },
      })),
    ).toEqual(e.alternatives);

    expect(result.unpaired_headers.comparison.items).toEqual(e.unpaired.comparison);
    expect(result.unpaired_headers.reference.items).toEqual(e.unpaired.reference);
    expect(result.possible_pairs.items.map(({ comparison, reference }: any) => ({ comparison, reference }))).toEqual(e.possiblePairs);
    expect(
      result.volatile_columns.items.map((v: any) => ({ column: v.column, suggestedExclude: v.suggested_exclude, differingKeys: v.differing_keys, ofKeys: v.of_keys, looksLike: v.looks_like })),
    ).toEqual(e.volatile);

    if (e.aggregateAlternative === null) expect(result.aggregate_alternative).toBeNull();
    else {
      const a = result.aggregate_alternative;
      expect(a.sides).toEqual(e.aggregateAlternative.sides);
      expect(a.setup.comparePairs).toEqual(e.aggregateAlternative.comparePairs);
      expect(a.left_out).toEqual(e.aggregateAlternative.leftOut);
      for (const side of e.aggregateAlternative.sides) expect(a.setup[side.toLowerCase()].aggregation).toBe('Aggregate by key');
    }
  });

  it('puts the Setup with absolute file paths and the text and structured content in agreement', () => {
    const spec = cases.find((c) => c.name === 'main-csv')!.spec;
    const out = suggestSetup({ comparison: spec.comparison, reference: spec.reference }, context(), ALL_TOOLS);
    const setup = (out.structured as any).setup;
    expect(path.isAbsolute(setup.comparison.file)).toBe(true);
    expect(setup.comparison.file).toBe(path.join(root, 'vendor/pramaan/test-data/Comparison.csv'));
    expect(out.text).toContain(JSON.stringify(setup));
    expect(out.text).toContain('Confidence: medium');
  });

  it('says so when the search for a longer key runs out of time, and does not claim a key it did not find', () => {
    const spec = cases.find((c) => c.name === 'composite')!.spec;
    const out = suggestSetup({ comparison: spec.comparison, reference: spec.reference }, context(), ALL_TOOLS, { timeLimitMs: 0 });
    const result = out.structured as any;
    expect(result.search.stopped_early).toBe(true);
    expect(result.reasons.map((r: any) => r.code)).toContain('search_stopped_early');
    expect(result.confidence).toBe('low');
  });
});
