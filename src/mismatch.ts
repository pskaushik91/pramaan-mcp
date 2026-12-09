/**
 * Mismatch details (SPEC §8.4): what kind of difference a FALSE cell is, from the engine's own reading of the two
 * values (Pramaan §8, order of rules). A detail describes a FALSE result and never decides one: the callers ask only
 * for cells the engine marked FALSE, and none for a TRUE cell. This module adds no comparison logic; it reads each
 * value with the engine's `interpret`.
 */
import { dayNumber, interpret, round10, serialToDate, type CompareSettings, type Interpreted, type SideValue } from '../vendor/pramaan/src/engine/index';

export type ReadingKind = Interpreted['kind'];

export type MismatchDetail =
  | { kind: 'number'; difference: number }
  | { kind: 'date'; days: number }
  | { kind: 'text' }
  | { kind: 'blank' }
  | { kind: 'type'; reference_kind: ReadingKind; comparison_kind: ReadingKind }
  | { kind: 'error'; reference_error: string | null; comparison_error: string | null };

/** The calendar day number of a value the engine reads as a date, or of a number read as that workbook's date serial. */
function dayOf(reading: Interpreted, date1904: boolean): number | null {
  if (reading.kind === 'date') {
    const [year, month, day] = reading.date.split('-').map(Number) as [number, number, number];
    return dayNumber({ year, month, day });
  }
  if (reading.kind === 'number') return dayNumber(serialToDate(reading.number, date1904));
  return null;
}

/** Comparison minus Reference, rounded to 10 decimals as the match rule rounds (Pramaan §8.2); of the absolute values with Ignore sign. */
export function numberDifference(reference: number, comparison: number, ignoreSign: boolean): number {
  const r = round10(reference);
  const c = round10(comparison);
  return round10(ignoreSign ? Math.abs(c) - Math.abs(r) : c - r);
}

/** The detail of a cell the engine marked FALSE, by the first rule of Pramaan §8 that fits. */
export function mismatchDetail(reference: SideValue, comparison: SideValue, settings: CompareSettings): MismatchDetail {
  const r = interpret(reference.value);
  const c = interpret(comparison.value);
  if (r.kind === 'error' || c.kind === 'error') {
    return { kind: 'error', reference_error: r.kind === 'error' ? r.error : null, comparison_error: c.kind === 'error' ? c.error : null };
  }
  if (r.kind === 'blank' || c.kind === 'blank') return { kind: 'blank' };
  if (r.kind === 'date' || c.kind === 'date') {
    const rDay = dayOf(r, reference.date1904);
    const cDay = dayOf(c, comparison.date1904);
    if (rDay !== null && cDay !== null) return { kind: 'date', days: cDay - rDay };
    return { kind: 'type', reference_kind: r.kind, comparison_kind: c.kind };
  }
  if (r.kind === 'number' && c.kind === 'number') return { kind: 'number', difference: numberDifference(r.number, c.number, settings.ignoreSign) };
  if (r.kind === 'text' && c.kind === 'text') return { kind: 'text' };
  return { kind: 'type', reference_kind: r.kind, comparison_kind: c.kind };
}

/** The numeric reading of a pair, or null when the engine does not read both values as numbers (for totals and sorting, SPEC §8.4). */
export function numericPair(
  reference: SideValue,
  comparison: SideValue,
  ignoreSign: boolean,
): { reference: number; comparison: number; difference: number } | null {
  const r = interpret(reference.value);
  const c = interpret(comparison.value);
  if (r.kind !== 'number' || c.kind !== 'number') return null;
  return { reference: round10(r.number), comparison: round10(c.number), difference: numberDifference(r.number, c.number, ignoreSign) };
}
