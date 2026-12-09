/**
 * `compare` (SPEC §7.5): runs the comparison and returns the verdict, Pramaan's Summary, totals and differences per numeric
 * column, the time-of-day warning and a short preview, and keeps the run for `get_results` (SPEC §8.6). A result begins
 * with the duplicates notice when keys repeat. The verdict and the Summary are never cut to fit the budget; the preview
 * is cut first (SPEC §8.1). `compare` writes nothing.
 */
import { formatCount } from '../../vendor/pramaan/src/ui/state/messages';
import { summaryModel } from '../../vendor/pramaan/src/ui/state/results';
import { legendItems } from '../../vendor/pramaan/src/ui/state/labels';
import { sizeOf, type ToolOutput } from '../budget';
import type { ToolContext } from '../context';
import { ToolError } from '../errors';
import { compareNextStep, type ToolSet } from '../next-steps';
import { cell, table } from '../render';
import { exceptionTable, gridTable } from '../render-rows';
import { exceptionOut, gridRowOut, type ExceptionOut, type GridRowOut } from '../results-view';
import type { CompareOutput } from '../schemas';
import type { SetupInput } from '../setup-input';
import { timeOfDayWarning } from '../timeofday';
import type { RunStore, StoredRun } from '../runs';
import type { Executor } from '../worker';
import type { ProgressStep } from '../run-job';

export interface CompareArgs extends SetupInput {
  on_duplicates?: 'proceed' | 'stop' | undefined;
  preview_rows?: number | undefined;
}

export interface CompareDeps {
  executor: Executor;
  store: RunStore;
  progress?: ((step: ProgressStep, message: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}

const ONLY_IN_PREVIEW = 5;
const WAYS_ON = [
  'Call compare again with on_duplicates "proceed" to apply each side\'s duplicate handling and see the results.',
  'Change a side\'s duplicateHandling (Exclude, First occurrence or Last occurrence).',
  'Set a side to aggregation "Aggregate by key" to add up the rows of each key.',
];

type PreviewItem = { kind: 'false' | 'only_c'; row: GridRowOut } | { kind: 'only_r'; row: ExceptionOut };

function counts(run: StoredRun) {
  const { summary } = run.results;
  return { false: summary.allMatchFalse, onlyC: summary.onlyInComparison, onlyR: summary.onlyInReference };
}

/** The Summary as Pramaan words it, in compact lines (Pramaan §9.1, built with `summaryModel`). */
function summaryLines(run: StoredRun): string[] {
  const model = summaryModel({ results: run.results, ranAt: run.ranAt }, run.labels);
  const join = (lines: { label: string; value: string }[]) => lines.map((l) => `${l.label} ${l.value}`).join(', ');
  const lines: string[] = ['Summary:'];
  for (const side of model.rowCounts) lines.push(`- ${cell(side.label)}: ${join(side.lines)}`);
  lines.push(`- Keys: ${join(model.keyCounts)}`);
  lines.push(`- Mismatches per column: ${model.mismatches.map((m) => `${cell(m.label)} ${m.value}`).join(', ')}; keys where All Match is FALSE: ${model.allMatchFalse}`);
  lines.push(`- Data issues: ${model.dataIssues.length === 0 ? 'none' : join(model.dataIssues)}`);
  if (run.hasExcelSide) lines.push(`- ${model.hiddenRowsNote}`);
  const s = model.settings;
  const pairs = (list: { comparison: string; reference: string; function: string | null }[]) =>
    list.map((p) => `${p.comparison === p.reference ? cell(p.comparison) : `${cell(p.comparison)} / ${cell(p.reference)}`}${p.function ? ` (${p.function})` : ''}`).join(', ');
  const legend = legendItems({ comparison: run.setup.comparison, reference: run.setup.reference });
  lines.push(`- Run settings: ${legend.map((item) => `${item.role} (${cell(item.text)})`).join('; ')}; Key Pairs: ${pairs(s.keyPairs)}; Compare Pairs: ${pairs(s.comparePairs)}`);
  if (s.filters.length > 0) lines.push(`- Row filters: ${s.filters.map((f) => `${f.side} ${f.number}: ${cell(f.text)}`).join('; ')}`);
  lines.push(`- ${s.sides.map((l) => `${l.label} ${l.value}`).join('; ')}; Threshold ${s.shared[0]!.value}; Ignore sign ${s.shared[1]!.value}; run at ${s.ranAt}`);
  return lines;
}

export async function compare(args: CompareArgs, context: ToolContext, tools: ToolSet, deps: CompareDeps): Promise<ToolOutput> {
  const onDuplicates = args.on_duplicates ?? 'proceed';
  const previewRows = args.preview_rows ?? 10;
  const result = await deps.executor(
    {
      input: { ...(args.setup_file !== undefined ? { setup_file: args.setup_file } : {}), ...(args.setup !== undefined ? { setup: args.setup } : {}) },
      folders: [...context.folders],
      ...(context.homeFolder !== undefined ? { homeFolder: context.homeFolder } : {}),
      config: context.config,
      mode: 'compare',
      onDuplicates,
    },
    { ...(deps.progress ? { progress: deps.progress } : {}), ...(deps.signal ? { signal: deps.signal } : {}) },
  );

  if (result.kind === 'failed') {
    throw new ToolError(
      `The Setup cannot run. Pramaan's validation found ${formatCount(result.failures.length)} ${result.failures.length === 1 ? 'problem' : 'problems'}:\n${result.failures.map((f) => `- ${f.message}`).join('\n')}\nUse check_setup to see them with the key check, and describe_sheet to see each file's headers.`,
    );
  }

  if (result.kind === 'stopped') {
    const structured: CompareOutput = {
      status: 'stopped_for_duplicates',
      sides: result.labels,
      stopped: { text: result.popupText, counts: result.counts, key_check: result.keyCheckLines, handling: result.handling, ways_on: WAYS_ON },
      budget_limited: false,
      next_step: 'No run was stored. Choose one of the ways on in stopped.ways_on.',
    };
    const lines = [result.popupText, '', 'Key check:', ...result.keyCheckLines.map((line) => `- ${cell(line)}`), '', 'Handling applied if you proceed: ' + result.handling.map((h) => `${cell(result.labels[h.side === 'Comparison' ? 'comparison' : 'reference'])}: ${h.handling}`).join('; '), '', 'Ways on (no run was stored):', ...WAYS_ON.map((w, i) => `${i + 1}. ${w}`)];
    return { text: lines.join('\n'), structured: structured as unknown as Record<string, unknown> };
  }
  if (result.kind !== 'completed') throw new Error('compare got the result of another job');

  const run = deps.store.add(result.run);
  const { results } = run;
  const c = counts(run);
  const stats = run.columns;
  const timeOfDay = stats.filter((s) => s.time_of_day_keys > 0).map((s) => ({ column: s.column, keys: s.time_of_day_keys, text: timeOfDayWarning(s.column, s.time_of_day_keys, formatCount) }));

  // The preview, in the order it is cut from the end: FALSE keys, then keys Only in Comparison, then keys Only in Reference.
  const falseKeys = results.grid.filter((row) => row.allMatch === false).slice(0, previewRows);
  const onlyC = results.grid.filter((row) => row.keyStatus === 'Only in Comparison').slice(0, ONLY_IN_PREVIEW);
  const onlyR = results.exceptions.slice(0, ONLY_IN_PREVIEW);
  const previewItems: PreviewItem[] = [
    ...falseKeys.map((row): PreviewItem => ({ kind: 'false', row: gridRowOut(results, row, run.labels, 'false') })),
    ...onlyC.map((row): PreviewItem => ({ kind: 'only_c', row: gridRowOut(results, row, run.labels, 'all') })),
    ...onlyR.map((row): PreviewItem => ({ kind: 'only_r', row: exceptionOut(row) })),
  ];

  const next = compareNextStep(tools, run.verdict.result === 'same', c.false > 0, c.onlyR > 0);
  const build = (take: number): ToolOutput => {
    const items = previewItems.slice(0, take);
    const preview = {
      false_keys: { items: items.flatMap((i) => (i.kind === 'false' ? [i.row] : [])), total: c.false },
      only_in_comparison: { items: items.flatMap((i) => (i.kind === 'only_c' ? [i.row] : [])), total: c.onlyC },
      only_in_reference: { items: items.flatMap((i) => (i.kind === 'only_r' ? [i.row] : [])), total: c.onlyR },
    };
    const sideSummary = (s: typeof results.summary.comparison) => ({
      source_rows: s.sourceRows,
      removed_by_filters: s.filteredOutRows,
      rows_compared: s.comparedRows,
      duplicate_keys: s.duplicateKeys,
      duplicate_rows: s.duplicateRows,
      hidden_rows: s.hiddenRows,
    });
    const structured: CompareOutput = {
      status: 'completed',
      run_id: run.id,
      sides: run.labels,
      ...(run.duplicateNotice ? { duplicates_notice: { text: run.duplicateNotice.text, handling: run.duplicateNotice.handling, key_check: run.duplicateNotice.keyCheckLines } } : {}),
      verdict: run.verdict,
      column_drift: run.drift,
      summary: {
        comparison: sideSummary(results.summary.comparison),
        reference: sideSummary(results.summary.reference),
        found: results.summary.found,
        only_in_comparison: results.summary.onlyInComparison,
        only_in_reference: results.summary.onlyInReference,
        keys_duplicate_excluded: results.summary.duplicateExcludedKeys,
        rows_duplicate_not_used: results.summary.duplicateNotUsedRows,
        all_match_false: results.summary.allMatchFalse,
        data_issues: Object.fromEntries(Object.entries(results.summary.dataIssuesByType)) as Record<string, number>,
        threshold: run.setup.threshold,
        ignore_sign: run.setup.ignoreSign,
      },
      columns: stats.map((s) => ({ column: s.column, mismatches: s.mismatches, ...(s.totals ? { totals: s.totals } : {}) })),
      time_of_day: timeOfDay,
      preview,
      sections: {
        grid: results.grid.length,
        exceptions: results.exceptions.length,
        duplicates: results.duplicates.length,
        data_issues: results.dataIssues.length,
        filtered_out: results.comparison.filteredOutRows.length + results.reference.filteredOutRows.length,
      },
      ...(run.generatedComparePairs ? { compare_pairs: { pairs: run.setup.comparePairs.map((p) => ({ comparison: p.comparison ?? '', reference: p.reference ?? '' })), excluded: run.drift.excluded } } : {}),
      budget_limited: take < previewItems.length,
      next_step: next,
    };

    const lines: string[] = [];
    if (run.duplicateNotice) {
      lines.push(run.duplicateNotice.text, `Handling applied: ${run.duplicateNotice.handling.map((h) => `${cell(run.labels[h.side === 'Comparison' ? 'comparison' : 'reference'])}: ${h.handling}`).join('; ')}`);
      for (const line of run.duplicateNotice.keyCheckLines) lines.push(`- ${cell(line)}`);
      lines.push('');
    }
    lines.push(`Run ${run.id}. Verdict: ${run.verdict.result}.`);
    for (const reason of run.verdict.reasons) lines.push(`- ${cell(reason.text)}`);
    lines.push('', ...summaryLines(run));
    lines.push('', 'Per compare column:');
    lines.push(
      table(
        ['Column', 'FALSE', 'Reference total', 'Comparison total', 'Difference', 'Keys'],
        stats.map((s) => [cell(s.column), formatCount(s.mismatches), s.totals ? String(s.totals.reference) : '', s.totals ? String(s.totals.comparison) : '', s.totals ? (s.totals.difference > 0 ? `+${s.totals.difference}` : String(s.totals.difference)) : '', s.totals ? formatCount(s.totals.pairs) : '']),
      ),
    );
    for (const warning of timeOfDay) lines.push(cell(warning.text));
    if (run.generatedComparePairs) lines.push(`Compare Pairs made by the server: ${run.setup.comparePairs.map((p) => (p.comparison === p.reference ? cell(p.comparison ?? '') : `${cell(p.comparison ?? '')} / ${cell(p.reference ?? '')}`)).join(', ')}${run.drift.excluded.length > 0 ? `; left out by excludeColumns: ${run.drift.excluded.map(cell).join(', ')}` : ''}`);
    lines.push(`Sections: grid ${formatCount(structured.sections!.grid)}, exceptions ${formatCount(structured.sections!.exceptions)}, duplicates ${formatCount(structured.sections!.duplicates)}, data_issues ${formatCount(structured.sections!.data_issues)}, filtered_out ${formatCount(structured.sections!.filtered_out)}.`);
    if (items.length > 0) {
      lines.push('');
      if (preview.false_keys.items.length > 0) lines.push(`Keys where All Match is FALSE (${preview.false_keys.items.length} of ${formatCount(c.false)}; only the FALSE columns):`, gridTable(preview.false_keys.items, true));
      if (preview.only_in_comparison.items.length > 0) lines.push(`Keys Only in ${cell(run.labels.comparison)} (${preview.only_in_comparison.items.length} of ${formatCount(c.onlyC)}):`, gridTable(preview.only_in_comparison.items, false));
      if (preview.only_in_reference.items.length > 0) lines.push(`Keys Only in ${cell(run.labels.reference)} (${preview.only_in_reference.items.length} of ${formatCount(c.onlyR)}):`, exceptionTable(preview.only_in_reference.items));
    }
    if (take < previewItems.length) lines.push('', 'The preview was cut to fit the response budget; get_results has the rest.');
    lines.push('', `Next: ${next}`);
    return { text: lines.join('\n'), structured: structured as unknown as Record<string, unknown> };
  };

  // The preview is cut first: the most items that fit the budget (none, when the fixed parts alone fill it).
  const budget = context.config.maxResultChars;
  let low = 0;
  let high = previewItems.length;
  if (sizeOf(build(high)) > budget) {
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (sizeOf(build(middle)) <= budget) low = middle;
      else high = middle - 1;
    }
    return build(low);
  }
  return build(high);
}

