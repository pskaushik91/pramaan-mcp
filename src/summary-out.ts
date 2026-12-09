/**
 * The Summary counts of a run as `compare` and the JSON results file give them (SPEC §7.5, §7.7): Pramaan's own counts
 * under snake_case names. One function, so a results file and a `compare` result can never disagree.
 */
import type { Results } from '../vendor/pramaan/src/engine/index';
import type { CompareOutput } from './schemas';

type SideSummary = Results['summary']['comparison'];

const sideSummary = (s: SideSummary) => ({
  source_rows: s.sourceRows,
  removed_by_filters: s.filteredOutRows,
  rows_compared: s.comparedRows,
  duplicate_keys: s.duplicateKeys,
  duplicate_rows: s.duplicateRows,
  hidden_rows: s.hiddenRows,
});

export function summaryOut(results: Results): NonNullable<CompareOutput['summary']> {
  const { summary, setup } = results;
  return {
    comparison: sideSummary(summary.comparison),
    reference: sideSummary(summary.reference),
    found: summary.found,
    only_in_comparison: summary.onlyInComparison,
    only_in_reference: summary.onlyInReference,
    keys_duplicate_excluded: summary.duplicateExcludedKeys,
    rows_duplicate_not_used: summary.duplicateNotUsedRows,
    all_match_false: summary.allMatchFalse,
    data_issues: Object.fromEntries(Object.entries(summary.dataIssuesByType)) as Record<string, number>,
    threshold: setup.threshold,
    ignore_sign: setup.ignoreSign,
  };
}
