/**
 * `suggest_setup` (SPEC §7.3): a proposed Setup with its evidence, for the agent to check with the user. The result's
 * fixed parts (confidence, reasons, the key and the proposed Key Pairs) are never cut; the lists that can grow with the
 * tables (unpaired headers, possible pairs, volatile columns and, last of all, the Compare Pairs) are cut to fit the
 * response budget, and `total` and `returned` say what was cut (SPEC §8.1).
 */
import { findHeaderColumns, type RowFilter } from '../../vendor/pramaan/src/engine/index';
import { sideLabels } from '../../vendor/pramaan/src/ui/state/labels';
import { sizeOf, type ToolOutput } from '../budget';
import type { ToolContext } from '../context';
import { suggestNextStep, type ToolSet } from '../next-steps';
import { cell, formatCount, table } from '../render';
import type { KeyStats, SetupOut, SuggestSetupOutput } from '../schemas';
import { suggest, type Candidate, type Reason, type Stats, type Suggestion } from '../suggest';
import { loadTable, type LoadedTable, type SideInput } from '../tables';

export interface SuggestSideArgs extends SideInput {
  filters?: { column: string; condition: RowFilter['condition']; values?: string[] | undefined }[] | undefined;
}

export interface SuggestSetupArgs {
  comparison: SuggestSideArgs;
  reference: SuggestSideArgs;
  excludeColumns?: string[] | undefined;
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

function statsOut(candidate: Candidate, s: Suggestion): KeyStats {
  const st: Stats = candidate.stats;
  return {
    columns: candidate.pairs.map((i) => ({ comparison: s.comparisonHeaders[s.pairs[i]!.comparison]!, reference: s.referenceHeaders[s.pairs[i]!.reference]! })),
    rows: st.rows,
    duplicate_keys: st.duplicateKeys,
    blank_keys: st.blankKeys,
    found_on_both: st.foundOnBoth,
    only_in_comparison: st.onlyInComparison,
    only_in_reference: st.onlyInReference,
    coverage: round3(st.coverage),
  };
}

const percent = (coverage: number): string => `${Math.round(coverage * 1000) / 10}%`;

function reasonText(reason: Reason, s: Suggestion, labels: { comparison: string; reference: string }): string {
  const side = reason.side === 'Comparison' ? labels.comparison : labels.reference;
  const coverage = s.best ? percent(s.best.stats.coverage) : '0%';
  switch (reason.code) {
    case 'key_unique_both':
      return 'The key is unique on both sides and has no blank values.';
    case 'key_duplicates':
      return `The key repeats on the ${side} side.`;
    case 'key_blank':
      return `The key has blank values on the ${side} side.`;
    case 'coverage_high':
      return `${coverage} of the keys are found on both sides (high).`;
    case 'coverage_medium':
      return `${coverage} of the keys are found on both sides (medium: between 50% and 90%).`;
    case 'coverage_low':
      return `${coverage} of the keys are found on both sides (low: under 50%), so the files may not hold the same rows.`;
    case 'possible_pairs':
      return 'Some columns have different names but look alike. They are not used in the proposed Setup until the user confirms the pairs listed in possible_pairs.';
    case 'search_stopped_early':
      return 'The search for a composite key stopped at its time limit, so a better key may exist.';
    case 'no_paired_headers':
      return 'No header is found on both sides, so no key can be proposed. Check that the two files hold the same kind of data; possible_pairs lists headers that look alike.';
    case 'no_key_columns':
      return 'Every header found on both sides is left out by excludeColumns, so no key can be proposed.';
  }
}

interface Caps {
  unpairedComparison: number;
  unpairedReference: number;
  possible: number;
  volatile: number;
  omitComparePairs: boolean;
}

function proposedSetup(args: SuggestSetupArgs, comparison: LoadedTable, reference: LoadedTable, s: Suggestion, keyPairs: number[], comparePairs: number[] | null, aggregation?: { sides: ('Comparison' | 'Reference')[]; functionSum: boolean }): SetupOut {
  const side = (a: SuggestSideArgs, t: LoadedTable, aggregated: boolean): SetupOut['comparison'] => ({
    file: t.path,
    ...(t.tables.length > 1 || a.sheet !== undefined ? { sheet: t.tableName } : {}),
    ...(a.format !== undefined ? { format: a.format } : {}),
    // The records option as given, or the array the reader found within two levels, so the Setup that runs is what was read (SPEC §6.4).
    ...(a.records !== undefined && a.records !== ''
      ? { records: a.records }
      : t.json?.recordsFrom?.how === 'found within two levels'
        ? { records: t.json.recordsFrom.pointer }
        : t.xml?.recordsFrom.how === 'repeated under the root'
          ? { records: t.xml.recordsFrom.pointer }
          : {}),
    ...(a.delimiter !== undefined ? { delimiter: a.delimiter } : {}),
    ...(a.layout !== undefined ? { layout: a.layout.map((c) => ({ header: c.header, start: c.start, width: c.width })) } : {}),
    ...(aggregated ? { aggregation: 'Aggregate by key' as const } : {}),
    ...(a.filters !== undefined && a.filters.length > 0 ? { filters: a.filters.map((f) => ({ column: f.column, condition: f.condition, ...(f.values !== undefined ? { values: f.values } : {}) })) } : {}),
  });
  const pairOf = (i: number) => ({ comparison: s.comparisonHeaders[s.pairs[i]!.comparison]!, reference: s.referenceHeaders[s.pairs[i]!.reference]! });
  return {
    comparison: side(args.comparison, comparison, aggregation?.sides.includes('Comparison') ?? false),
    reference: side(args.reference, reference, aggregation?.sides.includes('Reference') ?? false),
    keyPairs: keyPairs.map(pairOf),
    ...(comparePairs !== null ? { comparePairs: comparePairs.map((i) => ({ ...pairOf(i), ...(aggregation?.functionSum ? { function: 'Sum' as const } : {}) })) } : {}),
    ...(args.excludeColumns !== undefined && args.excludeColumns.length > 0 ? { excludeColumns: args.excludeColumns } : {}),
  };
}

export function suggestSetup(args: SuggestSetupArgs, context: ToolContext, tools: ToolSet, options: { timeLimitMs?: number; clock?: () => number } = {}): ToolOutput {
  const comparison = loadTable(args.comparison, context);
  const reference = loadTable(args.reference, context);
  const cHeaders = comparison.sheet.rows[0] ? undefined : undefined;
  void cHeaders;
  const resolveFilters = (side: SuggestSideArgs, table_: LoadedTable): RowFilter[] => {
    const headers = (table_.sheet.rows[0] ?? []).map((value) => (value.type === 'blank' ? '' : value.type === 'text' ? value.text : value.type === 'number' || value.type === 'date' ? value.display : value.type === 'boolean' ? (value.boolean ? 'TRUE' : 'FALSE') : value.error));
    return (side.filters ?? []).map((filter) => {
      const found = findHeaderColumns(headers, filter.column);
      return { column: found.length === 1 ? headers[found[0]!]! : filter.column, condition: filter.condition, values: filter.values ?? [] };
    });
  };
  const s = suggest(
    { sheet: comparison.sheet, filters: resolveFilters(args.comparison, comparison) },
    { sheet: reference.sheet, filters: resolveFilters(args.reference, reference) },
    { excludeColumns: args.excludeColumns ?? [], ...options },
  );
  const labels = sideLabels({ comparison: { file: comparison.fileName, sheet: comparison.tableName }, reference: { file: reference.fileName, sheet: reference.tableName } });

  const build = (caps: Caps): ToolOutput => {
    const cut = <T,>(items: T[], cap: number) => ({ items: items.slice(0, cap), total: items.length, returned: Math.min(cap, items.length) });
    const best = s.best;
    const keyPairs = best ? best.pairs : [];
    const setup = best ? proposedSetup(args, comparison, reference, s, keyPairs, caps.omitComparePairs ? null : s.comparePairs) : null;
    const aggregate =
      s.aggregate && best
        ? {
            sides: s.aggregate.sides,
            setup: proposedSetup(args, comparison, reference, s, keyPairs, s.aggregate.comparePairs, { sides: s.aggregate.sides, functionSum: true }),
            left_out: s.aggregate.leftOut.map((c) => s.comparisonHeaders[c]!),
          }
        : null;
    const reasons = s.reasons.map((reason) => ({ code: reason.code, ...(reason.side ? { side: reason.side } : {}), text: reasonText(reason, s, labels) }));
    const structured: SuggestSetupOutput = {
      sides: labels,
      confidence: s.confidence,
      reasons,
      setup,
      compare_pairs_omitted: best !== null && caps.omitComparePairs,
      key: best ? statsOut(best, s) : null,
      alternatives: s.alternatives.map((candidate) => ({ key: statsOut(candidate, s) })),
      unpaired_headers: {
        comparison: cut(s.unpaired.comparison.map((c) => s.comparisonHeaders[c]!), caps.unpairedComparison),
        reference: cut(s.unpaired.reference.map((c) => s.referenceHeaders[c]!), caps.unpairedReference),
      },
      possible_pairs: cut(
        s.possiblePairs.map((p) => ({ comparison: s.comparisonHeaders[p.comparison]!, reference: s.referenceHeaders[p.reference]!, why: p.why })),
        caps.possible,
      ),
      volatile_columns: cut(
        s.volatile.map((v) => ({ column: s.comparisonHeaders[v.column]!, suggested_exclude: s.comparisonHeaders[v.column]!, differing_keys: v.differingKeys, of_keys: v.ofKeys, looks_like: v.looksLike })),
        caps.volatile,
      ),
      aggregate_alternative: aggregate,
      search: { candidates_scored: s.candidatesScored, stopped_early: s.stoppedEarly },
      next_step: suggestNextStep(tools, s.confidence, setup !== null, aggregate !== null),
    };
    return { text: renderText(structured, labels), structured: structured as unknown as Record<string, unknown> };
  };

  // Cut the lists that grow with the tables, a half at a time, then the Compare Pairs, until the result fits (SPEC §8.1).
  const budget = context.config.maxResultChars;
  const caps: Caps = { unpairedComparison: Infinity, unpairedReference: Infinity, possible: Infinity, volatile: Infinity, omitComparePairs: false };
  let output = build(caps);
  for (let round = 0; round < 40 && sizeOf(output) > budget; round++) {
    const half = (cap: number, length: number) => Math.floor(Math.min(cap, length) / 2);
    caps.unpairedComparison = half(caps.unpairedComparison, s.unpaired.comparison.length);
    caps.unpairedReference = half(caps.unpairedReference, s.unpaired.reference.length);
    caps.possible = half(caps.possible, s.possiblePairs.length);
    caps.volatile = half(caps.volatile, s.volatile.length);
    if (caps.unpairedComparison === 0 && caps.unpairedReference === 0 && caps.possible === 0 && caps.volatile === 0) caps.omitComparePairs = true;
    output = build(caps);
  }
  return output;
}

const WHY_TEXT: Record<string, string> = {
  same_words: 'the same words, spelled differently',
  contains: 'one name contains the other',
  shared_words: 'most words are shared',
  similar_spelling: 'the spelling is close',
};

function pairText(pair: { comparison: string; reference: string }): string {
  return pair.comparison === pair.reference ? cell(pair.comparison) : `${cell(pair.comparison)} ↔ ${cell(pair.reference)}`;
}

function statsRows(key: KeyStats, labels: { comparison: string; reference: string }): string[] {
  return [
    `- Rows: ${labels.comparison} ${formatCount(key.rows.comparison)}, ${labels.reference} ${formatCount(key.rows.reference)}`,
    `- Repeated keys: ${labels.comparison} ${formatCount(key.duplicate_keys.comparison)}, ${labels.reference} ${formatCount(key.duplicate_keys.reference)}`,
    `- Rows with a blank key part: ${labels.comparison} ${formatCount(key.blank_keys.comparison)}, ${labels.reference} ${formatCount(key.blank_keys.reference)}`,
    `- Keys found on both sides: ${formatCount(key.found_on_both)}; only in ${labels.comparison}: ${formatCount(key.only_in_comparison)}; only in ${labels.reference}: ${formatCount(key.only_in_reference)}; coverage ${percent(key.coverage)}`,
  ];
}

function renderText(out: SuggestSetupOutput, labels: { comparison: string; reference: string }): string {
  const lines: string[] = [];
  lines.push(`Confidence: ${out.confidence}`);
  for (const reason of out.reasons) lines.push(`- ${reason.text}`);
  if (out.key && out.setup) {
    lines.push('', 'Proposed key:', ...[`Key columns (Comparison ↔ Reference): ${out.key.columns.map(pairText).join('; ')}`], ...statsRows(out.key, labels));
    if (out.setup.comparePairs) {
      lines.push('', `Compare Pairs (${formatCount(out.setup.comparePairs.length)}): ${out.setup.comparePairs.map(pairText).join('; ') || 'none'}`);
    } else {
      lines.push('', 'Compare Pairs: every other header found on both sides, left out of setup to save space (comparePairs omitted means exactly that).');
    }
  } else {
    lines.push('', 'No Setup proposed.');
  }
  if (out.alternatives.length > 0) {
    lines.push('', 'Alternative keys:');
    for (const alternative of out.alternatives) lines.push(`- ${alternative.key.columns.map(pairText).join('; ')}`, ...statsRows(alternative.key, labels).map((line) => `  ${line}`));
  }
  const unpaired = out.unpaired_headers;
  if (unpaired.comparison.total > 0 || unpaired.reference.total > 0) {
    lines.push(
      '',
      `Headers found on only one side: ${labels.comparison}: ${formatCount(unpaired.comparison.total)}, ${labels.reference}: ${formatCount(unpaired.reference.total)}`,
      table(
        [labels.comparison, labels.reference],
        Array.from({ length: Math.max(unpaired.comparison.items.length, unpaired.reference.items.length) }, (_, i) => [cell(unpaired.comparison.items[i] ?? ''), cell(unpaired.reference.items[i] ?? '')]),
      ),
    );
    if (unpaired.comparison.returned < unpaired.comparison.total || unpaired.reference.returned < unpaired.reference.total) lines.push('(Lists cut to fit the response budget; describe_sheet shows every header.)');
  }
  if (out.possible_pairs.total > 0) {
    lines.push('', `Possible pairs (need the user's confirmation): ${formatCount(out.possible_pairs.total)}`, table(['Comparison', 'Reference', 'Why they look alike'], out.possible_pairs.items.map((p) => [cell(p.comparison), cell(p.reference), WHY_TEXT[p.why] ?? p.why])));
  }
  if (out.volatile_columns.total > 0) {
    lines.push(
      '',
      `Possibly volatile columns (they differ on almost every key and look like time stamps or generated IDs; leave them out with excludeColumns if the user agrees): ${formatCount(out.volatile_columns.total)}`,
      table(['Column', 'Suggested excludeColumns entry', 'Keys that differ', 'Looks like'], out.volatile_columns.items.map((v) => [cell(v.column), cell(v.suggested_exclude), `${formatCount(v.differing_keys)} of ${formatCount(v.of_keys)}`, v.looks_like])),
    );
  }
  if (out.aggregate_alternative) {
    const a = out.aggregate_alternative;
    lines.push(
      '',
      `Aggregate alternative: the key repeats on ${a.sides.map((side) => (side === 'Comparison' ? labels.comparison : labels.reference)).join(' and ')}. aggregate_alternative.setup sets ${a.sides.length === 1 ? 'that side' : 'those sides'} to Aggregate by key and adds up (Sum) the numeric columns${a.left_out.length > 0 ? `; ${formatCount(a.left_out.length)} non-numeric column(s) are left out: ${a.left_out.map(cell).join('; ')}` : ''}.`,
    );
  }
  lines.push('', `Search: ${formatCount(out.search.candidates_scored)} key candidates scored${out.search.stopped_early ? ' (stopped at the time limit)' : ''}.`);
  lines.push('', 'The proposed Setup, as JSON for compare, is in structuredContent.setup:');
  lines.push(JSON.stringify(out.setup));
  lines.push('', `Next: ${out.next_step}`);
  return lines.join('\n');
}
