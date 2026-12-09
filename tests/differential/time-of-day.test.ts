/**
 * Time of day (SPEC §9.3): the reading of a time from a value and the decision that two readings differ.
 * Hand-written cases: tests/expected/results/time-of-day.json.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { interpret, valuesMatch, type Value } from '../../vendor/pramaan/src/engine/index';
import { timeOfDay, timeOfDayWarning, timesDiffer } from '../../src/timeofday';

const expected = JSON.parse(readFileSync(new URL('../expected/results/time-of-day.json', import.meta.url), 'utf8'));
const asValue = (v: unknown): Value => (typeof v === 'string' ? { type: 'text', text: v } : (v as Value));

describe('times of day that differ on the same date', () => {
  it.each(expected.cases as any[])('$name', (c) => {
    const reference = asValue(c.reference);
    const comparison = asValue(c.comparison);
    const dateMatches = valuesMatch({ value: reference, date1904: false }, { value: comparison, date1904: false }, { threshold: 0, ignoreSign: false });
    expect(dateMatches, 'the engine matches the dates').toBe(c.dateMatches ?? true);
    const r = timeOfDay(reference);
    const k = timeOfDay(comparison);
    const counted = dateMatches && interpret(reference).kind === 'date' && interpret(comparison).kind === 'date' && r !== null && k !== null && timesDiffer(r, k);
    expect(counted).toBe(c.differs);
  });
});

describe('the warning text', () => {
  const count = (n: number) => String(n);
  it('words one key and many keys', () => {
    expect(timeOfDayWarning('placed_on', 1, count)).toBe(expected.warningText.one);
    expect(timeOfDayWarning('placed_on', 41, count)).toBe(expected.warningText.many);
  });
});
