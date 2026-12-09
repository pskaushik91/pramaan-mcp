/**
 * Time of day (SPEC §9.3). Pramaan compares only the date part of dates and date-like text (Pramaan §8.3), so two
 * values on the same day match whatever their times. `compare` warns about it and counts, per compare column, the
 * keys whose values match on the date but have different times. Rules (the owner's answers to Pramaan issue 20,
 * 2026-12-09): no time is midnight; times compare to whole seconds (fractions are cut); the clock time is taken as
 * written and offsets must match exactly (`Z` and `+00:00` are the same offset; no offset differs from any offset);
 * no tolerance; an impossible time (25:00) is not read as a time. This only describes the data: it never changes a
 * status or a match.
 */
import { cleanText, parseDateText, type Value } from '../vendor/pramaan/src/engine/index';

export interface TimeReading {
  /** Seconds since midnight, 0 to 86399. */
  seconds: number;
  /** The offset as `+hh:mm` (`Z` is `+00:00`), or null when the value has none. */
  offset: string | null;
}

const TIME_AT_END = /[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?: ?([AaPp][Mm]))?(Z|[+-]\d{2}:?\d{2})?$/;

/** The time of day of a value that is a date or date-like text, or null when it is not one or its time is impossible. */
export function timeOfDay(value: Value): TimeReading | null {
  if (value.type === 'date') {
    const fraction = value.serial - Math.floor(value.serial);
    return { seconds: Math.min(86399, Math.round(fraction * 86400)), offset: null };
  }
  if (value.type !== 'text') return null;
  const text = cleanText(value.text);
  if (parseDateText(text) === null) return null;
  const match = TIME_AT_END.exec(text);
  if (match === null) return { seconds: 0, offset: null };
  const [, h, m, s, meridiem, zone] = match;
  let hours = Number(h);
  const minutes = Number(m);
  const seconds = s === undefined ? 0 : Number(s);
  if (minutes > 59 || seconds > 59) return null;
  if (meridiem !== undefined) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0);
  } else if (hours > 23) {
    return null;
  }
  let offset: string | null = null;
  if (zone !== undefined) offset = zone === 'Z' ? '+00:00' : `${zone[0]}${zone.slice(1).replace(':', '').replace(/^(\d{2})(\d{2})$/, '$1:$2')}`;
  return { seconds: hours * 3600 + minutes * 60 + seconds, offset };
}

/** True when two readings are different times of day (different clock seconds, or different offsets). */
export function timesDiffer(reference: TimeReading, comparison: TimeReading): boolean {
  return reference.seconds !== comparison.seconds || reference.offset !== comparison.offset;
}

export function timeOfDayWarning(column: string, keys: number, formatCount: (n: number) => string): string {
  return keys === 1
    ? `Pramaan compares dates only. In ${column}, 1 key matches on the date but has a different time.`
    : `Pramaan compares dates only. In ${column}, ${formatCount(keys)} keys match on the date but have different times.`;
}
