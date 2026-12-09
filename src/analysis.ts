/**
 * What `compare` adds to the engine's results (SPEC §7.5, §9.2, §9.3): column drift, the verdict, per-column totals
 * and differences, and the time-of-day counts. All of it counts or describes what the engine produced; none of it
 * changes a status or a match.
 */
import { findHeaderColumns, normaliseHeader, type Results } from '../vendor/pramaan/src/engine/index';
import { formatCount } from '../vendor/pramaan/src/ui/state/messages';
import { isExcluded } from './setup-input';
import { numericPair } from './mismatch';
import { timeOfDay, timesDiffer } from './timeofday';

export interface ColumnDrift {
  /** Headers found only in the Comparison table, leaving out those `excludeColumns` left out. */
  only_in_comparison: string[];
  only_in_reference: string[];
  /** Headers that `excludeColumns` left out of the pairs and of this list (SPEC §7.4), on either side. */
  excluded: string[];
}

/**
 * Column drift (SPEC §9.2): the headers found on only one side by the header matching rule, leaving out the ones
 * `excludeColumns` names. A header that a Key Pair or Compare Pair names is paired on purpose, so it is not drift.
 */
export function columnDrift(
  setup: Results['setup'],
  comparisonHeaders: readonly string[],
  referenceHeaders: readonly string[],
  excludeColumns: readonly string[],
): ColumnDrift {
  const named = new Set([...setup.keyPairs, ...setup.comparePairs].flatMap((pair) => [pair.comparison, pair.reference]).filter((h): h is string => h !== null).map(normaliseHeader));
  const alone = (headers: readonly string[], others: readonly string[]) =>
    headers.filter((header) => normaliseHeader(header) !== '' && !named.has(normaliseHeader(header)) && findHeaderColumns(others, header).length === 0 && !isExcluded(excludeColumns, header));
  // Headers `excludeColumns` left out (SPEC §7.4): on either side, whether or not the other side has them.
  const excluded: string[] = [];
  for (const header of [...comparisonHeaders, ...referenceHeaders]) {
    if (normaliseHeader(header) === '' || named.has(normaliseHeader(header)) || !isExcluded(excludeColumns, header)) continue;
    if (!excluded.some((seen) => normaliseHeader(seen) === normaliseHeader(header))) excluded.push(header);
  }
  return { only_in_comparison: alone(comparisonHeaders, referenceHeaders), only_in_reference: alone(referenceHeaders, comparisonHeaders), excluded };
}

export interface VerdictReason {
  code: 'only_in_comparison' | 'only_in_reference' | 'false_results' | 'duplicate_keys' | 'column_only_in_comparison' | 'column_only_in_reference';
  count: number;
  text: string;
  /** For `duplicate_keys`: the side the keys repeat on. */
  side?: 'Comparison' | 'Reference';
}

export interface Verdict {
  result: 'same' | 'different';
  reasons: VerdictReason[];
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);
const NAMED_COLUMNS = 10;

function columnList(columns: readonly string[]): string {
  const shown = columns.slice(0, NAMED_COLUMNS).join(', ');
  return columns.length > NAMED_COLUMNS ? `${shown} and ${formatCount(columns.length - NAMED_COLUMNS)} more` : shown;
}

/**
 * The verdict (SPEC §9.2): `same` when every key is `Found`, no compare cell is FALSE, no key repeats on either side
 * and there is no column drift; otherwise `different`, with one reason per failing condition and its count, naming
 * sides by their side labels.
 */
export function verdictOf(results: Results, labels: { comparison: string; reference: string }, drift: ColumnDrift): Verdict {
  const { summary } = results;
  const reasons: VerdictReason[] = [];
  if (summary.onlyInComparison > 0) {
    reasons.push({ code: 'only_in_comparison', count: summary.onlyInComparison, text: `${formatCount(summary.onlyInComparison)} ${plural(summary.onlyInComparison, 'key', 'keys')} Only in ${labels.comparison}` });
  }
  if (summary.onlyInReference > 0) {
    reasons.push({ code: 'only_in_reference', count: summary.onlyInReference, text: `${formatCount(summary.onlyInReference)} ${plural(summary.onlyInReference, 'key', 'keys')} Only in ${labels.reference}` });
  }
  const falseResults = Object.values(summary.mismatchesByColumn).reduce((sum, n) => sum + n, 0);
  if (falseResults > 0) {
    reasons.push({ code: 'false_results', count: falseResults, text: `${formatCount(falseResults)} FALSE ${plural(falseResults, 'result', 'results')} in total` });
  }
  for (const side of ['Comparison', 'Reference'] as const) {
    const count = summary[side === 'Comparison' ? 'comparison' : 'reference'].duplicateKeys;
    if (count > 0) {
      const label = side === 'Comparison' ? labels.comparison : labels.reference;
      reasons.push({ code: 'duplicate_keys', count, side, text: `${formatCount(count)} duplicate ${plural(count, 'key', 'keys')} in ${label}` });
    }
  }
  if (drift.only_in_comparison.length > 0) {
    const n = drift.only_in_comparison.length;
    reasons.push({ code: 'column_only_in_comparison', count: n, text: `${formatCount(n)} ${plural(n, 'column', 'columns')} only in ${labels.comparison}: ${columnList(drift.only_in_comparison)}` });
  }
  if (drift.only_in_reference.length > 0) {
    const n = drift.only_in_reference.length;
    reasons.push({ code: 'column_only_in_reference', count: n, text: `${formatCount(n)} ${plural(n, 'column', 'columns')} only in ${labels.reference}: ${columnList(drift.only_in_reference)}` });
  }
  return { result: reasons.length === 0 ? 'same' : 'different', reasons };
}

export interface ColumnStats {
  column: string;
  mismatches: number;
  /** Over the `Found` keys where both values are read as numbers: how many, the totals and the total difference (SPEC §7.5, §8.4). Null when no pair is. */
  totals: { pairs: number; reference: number; comparison: number; difference: number } | null;
  /** Found keys whose values match on the date but have different times (SPEC §9.3). */
  time_of_day_keys: number;
}

const round10 = (n: number): number => Math.round((n + Number.EPSILON) * 1e10) / 1e10;

/** Per compare column: mismatches, numeric totals and differences, and the time-of-day count. One pass over the grid. */
export function columnStats(results: Results): ColumnStats[] {
  const ignoreSign = results.setup.ignoreSign;
  const referenceSystem = results.reference.date1904;
  const comparisonSystem = results.comparison.date1904;
  const stats = results.compareColumns.map((column): ColumnStats & { sums: { pairs: number; reference: number; comparison: number; difference: number } } => ({
    column,
    mismatches: results.summary.mismatchesByColumn[column] ?? 0,
    totals: null,
    time_of_day_keys: 0,
    sums: { pairs: 0, reference: 0, comparison: 0, difference: 0 },
  }));
  for (const row of results.grid) {
    if (row.keyStatus !== 'Found') continue;
    row.columns.forEach((cell, i) => {
      const stat = stats[i]!;
      const reference = { value: cell.reference!, date1904: referenceSystem };
      const comparison = { value: cell.comparison, date1904: comparisonSystem };
      const pair = numericPair(reference, comparison, ignoreSign);
      if (pair) {
        stat.sums.pairs += 1;
        stat.sums.reference += pair.reference;
        stat.sums.comparison += pair.comparison;
        stat.sums.difference += pair.difference;
      }
      if (cell.match === true) {
        const r = timeOfDay(cell.reference!);
        const c = r === null ? null : timeOfDay(cell.comparison);
        if (r !== null && c !== null && timesDiffer(r, c)) stat.time_of_day_keys += 1;
      }
    });
  }
  return stats.map(({ sums, ...rest }) => ({
    ...rest,
    totals: sums.pairs > 0 ? { pairs: sums.pairs, reference: round10(sums.reference), comparison: round10(sums.comparison), difference: round10(sums.difference) } : null,
  }));
}
