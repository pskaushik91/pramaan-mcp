/**
 * Mismatch details suite (SPEC §8.4, §13): a detail exists exactly when the engine's match is FALSE, and its kind
 * agrees with the engine's reading of the two values. Hand-written cases: tests/expected/results/mismatch-details.json.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { valuesMatch, type Value } from '../../vendor/pramaan/src/engine/index';
import { mismatchDetail } from '../../src/mismatch';

const expected = JSON.parse(readFileSync(new URL('../expected/results/mismatch-details.json', import.meta.url), 'utf8'));

describe('mismatch detail of one pair of values (hand-written cases)', () => {
  it.each(expected.cases as any[])('$name', (c) => {
    const settings = { threshold: 0, ignoreSign: false, ...(c.settings ?? {}) };
    const reference = { value: c.reference as Value, date1904: false };
    const comparison = { value: c.comparison as Value, date1904: false };
    const match = valuesMatch(reference, comparison, settings);
    expect(match, 'the engine agrees with the expectation on TRUE or FALSE').toBe(c.match);
    if (!match) expect(mismatchDetail(reference, comparison, settings)).toEqual(c.detail);
    else expect(c.detail).toBeNull();
  });
});
