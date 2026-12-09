/**
 * `check_setup` (SPEC §7.4): what the app shows before Run, without comparing: every validation problem as Pramaan words
 * it (Pramaan §4.8), the live key check lines (§6.4), the row filter effects (F31), example keys (F19) and column drift
 * (SPEC §9.2). It reads both files, so it runs where `compare` runs (a worker thread in the built server).
 */
import type { ToolOutput } from '../budget';
import type { ToolContext } from '../context';
import { checkSetupNextStep, type ToolSet } from '../next-steps';
import { cell, formatCount } from '../render';
import type { CheckSetupOutput } from '../schemas';
import type { SetupInput } from '../setup-input';
import type { Executor } from '../worker';

export async function checkSetup(args: SetupInput, context: ToolContext, tools: ToolSet, executor: Executor, signal?: AbortSignal): Promise<ToolOutput> {
  const result = await executor(
    { input: args, folders: [...context.folders], ...(context.homeFolder !== undefined ? { homeFolder: context.homeFolder } : {}), config: context.config, mode: 'check', onDuplicates: 'proceed' },
    signal ? { signal } : {},
  );
  if (result.kind !== 'check') throw new Error('check_setup got the result of another job');
  const { info } = result;
  const { labels, drift } = info;

  const structured: CheckSetupOutput = {
    ready: info.ready,
    sides: labels,
    problems: info.failures.map((f) => ({ problem: f.problem, table: f.table, ...(f.row !== undefined ? { row: f.row } : {}), ...(f.side !== undefined ? { side: f.side } : {}), ...(f.header !== undefined ? { header: f.header } : {}), message: f.message })),
    key_check: info.keyCheckLines,
    example_keys: info.exampleKeys,
    row_filters: info.rowFilters,
    column_drift: drift,
    compare_pairs: { made_by_server: info.generatedComparePairs, pairs: info.comparePairs },
    next_step: checkSetupNextStep(tools, info.ready),
  };

  const lines: string[] = [info.ready ? 'Setup check: ready to compare.' : `Setup check: ${formatCount(info.failures.length)} ${info.failures.length === 1 ? 'problem stops' : 'problems stop'} the run.`];
  lines.push(`Comparison: ${cell(labels.comparison)}; Reference: ${cell(labels.reference)}`);
  if (info.failures.length > 0) {
    lines.push('', 'Problems (as Pramaan words them):');
    for (const f of info.failures) lines.push(`- ${cell(f.message)} [${f.table}${f.row !== undefined ? `, row ${f.row}` : ''}]`);
  }
  if (info.keyCheckLines.length > 0) {
    lines.push('', 'Key check:');
    for (const line of info.keyCheckLines) lines.push(`- ${cell(line)}`);
  }
  if (info.exampleKeys.length > 0) {
    lines.push('', `Example keys: ${info.exampleKeys.map((k) => `${k.side === 'Comparison' ? cell(labels.comparison) : cell(labels.reference)} (row ${k.row}): ${cell(k.key)}`).join('; ')}`);
  }
  for (const filter of info.rowFilters) {
    lines.push('', `Row filters, ${filter.side === 'Comparison' ? cell(labels.comparison) : cell(labels.reference)}: ${cell(filter.total)}`);
    filter.lines.forEach((line, i) => lines.push(`- Filter ${i + 1}: ${cell(line)}`));
  }
  const alone = (names: string[]) => names.map(cell).join(', ');
  if (drift.only_in_comparison.length > 0 || drift.only_in_reference.length > 0) lines.push('');
  if (drift.only_in_comparison.length > 0) lines.push(`Columns only in ${cell(labels.comparison)}: ${alone(drift.only_in_comparison)}`);
  if (drift.only_in_reference.length > 0) lines.push(`Columns only in ${cell(labels.reference)}: ${alone(drift.only_in_reference)}`);
  if (drift.excluded.length > 0) lines.push(`Columns left out by excludeColumns: ${alone(drift.excluded)}`);
  if (info.comparePairs.length > 0) {
    lines.push('', `Compare Pairs${info.generatedComparePairs ? ' (made by the server from the headers found on both sides)' : ''}: ${info.comparePairs.map((p) => (p.comparison === p.reference ? cell(p.comparison) : `${cell(p.comparison)} / ${cell(p.reference)}`)).join(', ')}`);
  }
  lines.push('', `Next: ${structured.next_step}`);
  return { text: lines.join('\n'), structured: structured as unknown as Record<string, unknown> };
}
