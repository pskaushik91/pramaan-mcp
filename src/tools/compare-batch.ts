/**
 * `compare_batch` (SPEC §9.4): pairs the files of two folders (top level only), runs `compare` on each pair with one
 * Setup template, and returns one line per pair (verdict and counts), the files with no partner, the totals and a
 * batch verdict. Each completed run is stored with its own run id; runs that do not fit in the run store are dropped
 * oldest first, and their lines remain. The lines are paged within the response budget; the verdict and the totals are
 * fixed parts, never cut (SPEC §8.1). The command-line `compare-batch` (SPEC §9.5) uses the same code with no budget.
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { SETUP_FILE_MAX_BYTES } from '../../vendor/pramaan/src/setup/setup-file';
import { formatCount } from '../../vendor/pramaan/src/ui/state/messages';
import { BatchStore } from '../batches';
import { decodeCursor, encodeCursor, fitPage, type ToolOutput } from '../budget';
import type { ToolContext } from '../context';
import { ToolError } from '../errors';
import { compareBatchNextStep, type ToolSet } from '../next-steps';
import { resolveAllowedPath } from '../paths';
import { cell, table } from '../render';
import { RunStore, type StoredRun } from '../runs';
import type { BatchLineOut, CompareBatchOutput } from '../schemas';
import { MCP_SETUP_FORMAT, exactlyOne, mcpSetupFileSchema, type InlineSetup, type SetupInput } from '../setup-input';
import { timeOfDayWarning } from '../timeofday';
import type { Executor } from '../worker';
import { entriesOf } from './list-files';

export type MatchMode = 'same_name' | 'same_stem';

export interface CompareBatchArgs extends SetupInput {
  comparison_folder: string;
  reference_folder: string;
  include?: string[] | undefined;
  exclude?: string[] | undefined;
  match?: MatchMode | undefined;
  on_duplicates?: 'proceed' | 'stop' | undefined;
  cursor?: string | undefined;
}

type PairLine = Extract<BatchLineOut, { kind: 'pair' }>;
type UnpairedLine = Extract<BatchLineOut, { kind: 'unpaired' }>;

/** A finished batch: everything but the page. */
export interface BatchResult {
  verdict: CompareBatchOutput['verdict'];
  folders: CompareBatchOutput['folders'];
  match: MatchMode;
  totals: CompareBatchOutput['totals'];
  /** Every line, in the order of SPEC §9.4 as the Phase 5 report words it. */
  lines: BatchLineOut[];
  runsNotKept: number;
}

export interface CompareBatchDeps {
  executor: Executor;
  store: RunStore;
  batches: BatchStore<BatchResult>;
  /** Called after each pair, with the number of pairs done and the number of pairs (SPEC §10). */
  progress?: ((done: number, total: number) => void) | undefined;
  signal?: AbortSignal | undefined;
  /** Called with each completed run, in a store that holds it, before the next pair runs (the command line exports from it). */
  onRun?: ((run: StoredRun, runs: RunStore, line: PairLine) => Promise<void>) | undefined;
  /** True for the command line: every line in one result, no budget (SPEC §9.5). */
  unpaged?: boolean | undefined;
}

/** At most this many lines in one page. */
export const BATCH_PAGE_CAP = 100;

const compareNames = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const nfc = (text: string): string => text.normalize('NFC');
const plural = (count: number, one: string, many: string): string => `${formatCount(count)} ${count === 1 ? one : many}`;

// ---- the template ----

function templateSideError(which: 'Comparison' | 'Reference'): ToolError {
  return new ToolError(
    `The ${which} side of the Setup template names a file. A batch template has no file names: compare_batch pairs the files of the two folders and fills them in. Remove the file.`,
  );
}

function checkTemplate(setup: InlineSetup): InlineSetup {
  if (setup.comparison.file !== undefined && setup.comparison.file !== '') throw templateSideError('Comparison');
  if (setup.reference.file !== undefined && setup.reference.file !== '') throw templateSideError('Reference');
  if (setup.keyPairs.length === 0) {
    throw new ToolError('keyPairs is required: name at least one Key Pair. The server never picks a key unasked; call suggest_setup to get one.');
  }
  return setup;
}

/** The Setup template of a call: the inline `setup`, or the `.pramaan-mcp.json` file `setup_file`, with no `file` on either side. */
export function readTemplate(input: SetupInput, context: ToolContext): InlineSetup {
  exactlyOne(input);
  if (input.setup !== undefined) return checkTemplate(input.setup);
  const resolved = resolveAllowedPath(input.setup_file!, 'file', { folders: context.folders, ...(context.homeFolder ? { homeFolder: context.homeFolder } : {}) });
  if (statSync(resolved.path).size > SETUP_FILE_MAX_BYTES) throw new ToolError('That file is too large to be a setup file.');
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(resolved.path, 'utf8'));
  } catch {
    throw new ToolError('That file is not a setup file: it is not JSON.');
  }
  const format = typeof json === 'object' && json !== null ? (json as { format?: unknown }).format : undefined;
  if (format === 'pramaan-setup') {
    throw new ToolError('That is a Pramaan web app setup file, which names two files. A batch template is a .pramaan-mcp.json file with no file on either side.');
  }
  if (format !== MCP_SETUP_FORMAT) throw new ToolError('That file is not a setup file Pramaan MCP reads. A batch template is a .pramaan-mcp.json file with no file on either side.');
  const parsed = mcpSetupFileSchema.safeParse(json);
  if (!parsed.success) throw new ToolError('That setup file is damaged: it does not match the pramaan-mcp-setup format.');
  const setup: Record<string, unknown> = { ...parsed.data };
  delete setup['format'];
  delete setup['formatVersion'];
  return checkTemplate(setup as unknown as InlineSetup);
}

// ---- pairing ----

/** A file name pattern (`*` stands for any run of characters), matched after NFC normalisation without regard to case. */
function matcher(patterns: readonly string[]): (name: string) => boolean {
  const expressions = patterns.map(
    (pattern) =>
      new RegExp(
        `^${nfc(pattern)
          .split('*')
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('.*')}$`,
        'is',
      ),
  );
  return (name) => expressions.some((expression) => expression.test(nfc(name)));
}

/** A file name without its last extension, as Pramaan words it (a name with no extension, or whose only dot leads it, is its own stem). */
function stemOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

interface Pairing {
  pairs: { key: string; comparison: string; reference: string }[];
  unpaired: UnpairedLine[];
}

function unpairedLine(side: 'Comparison' | 'Reference', file: string, reason: UnpairedLine['reason'], match: MatchMode): UnpairedLine {
  const other = side === 'Comparison' ? 'Reference' : 'Comparison';
  const named = match === 'same_stem' ? 'the same name, ignoring the extension,' : 'the same name';
  const text =
    reason === 'ambiguous'
      ? `Several files have ${named} in the two folders, so this file cannot be paired.`
      : `No file with ${named} in the ${other} folder.`;
  return { kind: 'unpaired', side, file: nfc(file), reason, text };
}

/** Pairs the files by name or by name without extension (SPEC §9.4). A name shared by several files on a side cannot be paired. */
function pair(comparison: readonly string[], reference: readonly string[], match: MatchMode): Pairing {
  const keyOf = (name: string): string => nfc(match === 'same_stem' ? stemOf(name) : name);
  const group = (names: readonly string[]): Map<string, string[]> => {
    const groups = new Map<string, string[]>();
    for (const name of names) groups.set(keyOf(name), [...(groups.get(keyOf(name)) ?? []), name]);
    return groups;
  };
  const c = group(comparison);
  const r = group(reference);
  const result: Pairing = { pairs: [], unpaired: [] };
  const comparisonOnly: UnpairedLine[] = [];
  const referenceOnly: UnpairedLine[] = [];
  for (const key of [...new Set([...c.keys(), ...r.keys()])].sort(compareNames)) {
    const cs = c.get(key) ?? [];
    const rs = r.get(key) ?? [];
    if (cs.length === 1 && rs.length === 1) {
      result.pairs.push({ key, comparison: cs[0]!, reference: rs[0]! });
      continue;
    }
    const reason = cs.length > 0 && rs.length > 0 ? 'ambiguous' : 'no_counterpart';
    for (const name of cs) comparisonOnly.push(unpairedLine('Comparison', name, reason, match));
    for (const name of rs) referenceOnly.push(unpairedLine('Reference', name, reason, match));
  }
  const byFile = (a: UnpairedLine, b: UnpairedLine) => compareNames(a.file, b.file);
  result.unpaired = [...comparisonOnly.sort(byFile), ...referenceOnly.sort(byFile)];
  return result;
}

// ---- running ----

const ORDER: Record<PairLine['result'], number> = { different: 0, could_not_run: 1, stopped_for_duplicates: 1, same: 4 };

function totalsOf(lines: readonly BatchLineOut[]): CompareBatchOutput['totals'] {
  const totals: CompareBatchOutput['totals'] = {
    pairs: 0,
    same: 0,
    different: 0,
    could_not_run: 0,
    stopped_for_duplicates: 0,
    files_only_in_comparison: 0,
    files_only_in_reference: 0,
    keys_found: 0,
    keys_only_in_comparison: 0,
    keys_only_in_reference: 0,
    false_results: 0,
    duplicate_keys: 0,
  };
  for (const line of lines) {
    if (line.kind === 'unpaired') {
      totals[line.side === 'Comparison' ? 'files_only_in_comparison' : 'files_only_in_reference'] += 1;
      continue;
    }
    totals.pairs += 1;
    totals[line.result] += 1;
    totals.keys_found += line.found ?? 0;
    totals.keys_only_in_comparison += line.only_in_comparison ?? 0;
    totals.keys_only_in_reference += line.only_in_reference ?? 0;
    totals.false_results += line.false_results ?? 0;
    totals.duplicate_keys += line.duplicate_keys ?? 0;
  }
  return totals;
}

/** The batch verdict (SPEC §9.4): `same` only when a pair was made, every pair is `same` and no file is unpaired. */
function verdictOf(totals: CompareBatchOutput['totals']): CompareBatchOutput['verdict'] {
  const reasons: CompareBatchOutput['verdict']['reasons'] = [];
  const add = (code: string, count: number, text: string) => {
    if (count > 0) reasons.push({ code, count, text });
  };
  add('pairs_different', totals.different, `${plural(totals.different, 'pair', 'pairs')} different`);
  add('pairs_could_not_run', totals.could_not_run, `${plural(totals.could_not_run, 'pair', 'pairs')} could not be run`);
  add('pairs_stopped_for_duplicates', totals.stopped_for_duplicates, `${plural(totals.stopped_for_duplicates, 'pair', 'pairs')} stopped for duplicate keys`);
  add('files_only_in_comparison', totals.files_only_in_comparison, `${plural(totals.files_only_in_comparison, 'file', 'files')} only in the Comparison folder`);
  add('files_only_in_reference', totals.files_only_in_reference, `${plural(totals.files_only_in_reference, 'file', 'files')} only in the Reference folder`);
  if (totals.pairs === 0) reasons.push({ code: 'no_pairs', count: 0, text: 'No files were paired' });
  return { result: reasons.length === 0 ? 'same' : 'different', reasons };
}

/** Pairs the files of the two folders and runs each pair. Throws a `ToolError` for a problem with the call, and the cancellation when the signal ends. */
export async function runBatch(args: CompareBatchArgs, context: ToolContext, deps: CompareBatchDeps): Promise<BatchResult> {
  const template = readTemplate(args, context);
  const pathContext = { folders: context.folders, ...(context.homeFolder ? { homeFolder: context.homeFolder } : {}) };
  const folders = {
    comparison: resolveAllowedPath(args.comparison_folder, 'folder', pathContext).path,
    reference: resolveAllowedPath(args.reference_folder, 'folder', pathContext).path,
  };
  const match = args.match ?? 'same_name';
  const onDuplicates = args.on_duplicates ?? 'proceed';
  const include = args.include !== undefined && args.include.length > 0 ? matcher(args.include) : () => true;
  const exclude = args.exclude !== undefined && args.exclude.length > 0 ? matcher(args.exclude) : () => false;
  const names = (folder: string): string[] =>
    entriesOf(folder)
      .filter((entry) => entry.kind === 'file' && include(entry.name) && !exclude(entry.name))
      .map((entry) => entry.name);
  const pairing = pair(names(folders.comparison), names(folders.reference), match);

  // The runs of the batch are held in a store of their own until the batch is done: a cancelled batch stores nothing (SPEC §10),
  // and the oldest runs are dropped as they would be if they were stored one by one (SPEC §9.4).
  const scratch = new RunStore(context.config.maxRuns);
  const ids: string[] = [];
  const pairLines: PairLine[] = [];
  let done = 0;
  for (const item of pairing.pairs) {
    deps.signal?.throwIfAborted();
    const line: PairLine = { kind: 'pair', name: nfc(match === 'same_stem' ? item.key : item.comparison), comparison_file: nfc(item.comparison), reference_file: nfc(item.reference), result: 'could_not_run' };
    const setup: InlineSetup = {
      ...template,
      comparison: { ...template.comparison, file: path.join(folders.comparison, item.comparison) },
      reference: { ...template.reference, file: path.join(folders.reference, item.reference) },
    };
    try {
      const result = await deps.executor(
        { input: { setup }, folders: [...context.folders], ...(context.homeFolder !== undefined ? { homeFolder: context.homeFolder } : {}), config: context.config, mode: 'compare', onDuplicates },
        { ...(deps.signal ? { signal: deps.signal } : {}) },
      );
      if (result.kind === 'failed') {
        line.problems = result.failures.map((failure) => failure.message);
      } else if (result.kind === 'stopped') {
        line.result = 'stopped_for_duplicates';
        line.duplicate_keys = result.counts.total;
        line.notice = result.popupText;
      } else if (result.kind === 'completed') {
        const run = scratch.add(result.run);
        ids.push(run.id);
        const { summary } = run.results;
        line.result = run.verdict.result;
        line.found = summary.found;
        line.only_in_comparison = summary.onlyInComparison;
        line.only_in_reference = summary.onlyInReference;
        line.false_results = Object.values(summary.mismatchesByColumn).reduce((sum, n) => sum + n, 0);
        line.duplicate_keys = summary.comparison.duplicateKeys + summary.reference.duplicateKeys;
        line.run_id = run.id;
        line.reasons = run.verdict.reasons.map((reason) => reason.text);
        const warnings = run.columns.filter((stat) => stat.time_of_day_keys > 0).map((stat) => timeOfDayWarning(stat.column, stat.time_of_day_keys, formatCount));
        if (warnings.length > 0) line.time_of_day = warnings;
        await deps.onRun?.(run, scratch, line);
      } else {
        throw new Error('compare_batch got the result of another job');
      }
    } catch (error) {
      if (!(error instanceof ToolError)) throw error;
      line.problems = [error.message];
    }
    pairLines.push(line);
    done += 1;
    deps.progress?.(done, pairing.pairs.length);
  }
  deps.signal?.throwIfAborted();

  // The batch is done: its runs join the run store, the newest ones surviving (SPEC §9.4).
  for (const run of scratch.list()) deps.store.adopt(run);
  deps.store.rememberBatch(ids);
  let notKept = 0;
  for (const line of pairLines) {
    if (line.run_id === undefined) continue;
    line.run_kept = deps.store.has(line.run_id);
    if (!line.run_kept) notKept += 1;
  }

  const order = (a: PairLine, b: PairLine) => ORDER[a.result] - ORDER[b.result] || compareNames(a.name, b.name);
  const sorted = [...pairLines].sort(order);
  const lines: BatchLineOut[] = [
    ...sorted.filter((line) => line.result !== 'same'),
    ...pairing.unpaired,
    ...sorted.filter((line) => line.result === 'same'),
  ];
  const totals = totalsOf(lines);
  return { verdict: verdictOf(totals), folders, match, totals, lines, runsNotKept: notKept };
}

// ---- the result ----

function scopeOf(args: CompareBatchArgs): string {
  const text = JSON.stringify([args.comparison_folder, args.reference_folder, args.setup_file ?? null, args.setup ?? null, args.include ?? null, args.exclude ?? null, args.match ?? 'same_name', args.on_duplicates ?? 'proceed']);
  return createHash('sha1').update(text).digest('hex').slice(0, 16);
}

const count = (value: number | undefined): string => (value === undefined ? '–' : formatCount(value));

function pairName(line: PairLine): string {
  return line.comparison_file === line.reference_file ? cell(line.name) : `${cell(line.name)} (${cell(line.comparison_file)} vs ${cell(line.reference_file)})`;
}

function render(batch: BatchResult, page: BatchLineOut[], start: number, nextCursor: string | null, budgetLimited: boolean, next: string): ToolOutput {
  const { totals } = batch;
  const structured: CompareBatchOutput = {
    verdict: batch.verdict,
    folders: batch.folders,
    match: batch.match,
    totals,
    lines: page,
    total: batch.lines.length,
    returned: page.length,
    next_cursor: nextCursor,
    budget_limited: budgetLimited,
    runs_not_kept: batch.runsNotKept,
    next_step: next,
  };
  const lines: string[] = [`Batch verdict: ${batch.verdict.result}.`];
  for (const reason of batch.verdict.reasons) lines.push(`- ${reason.text}`);
  lines.push(
    '',
    `Comparison folder: ${cell(batch.folders.comparison)}`,
    `Reference folder: ${cell(batch.folders.reference)}`,
    `Pairs: ${formatCount(totals.pairs)} (paired by ${batch.match}): ${formatCount(totals.same)} same, ${formatCount(totals.different)} different, ${formatCount(totals.could_not_run)} could not be run, ${formatCount(totals.stopped_for_duplicates)} stopped for duplicate keys. Files with no partner: ${formatCount(totals.files_only_in_comparison)} only in the Comparison folder, ${formatCount(totals.files_only_in_reference)} only in the Reference folder.`,
    `Keys over the runs: ${formatCount(totals.keys_found)} Found, ${formatCount(totals.keys_only_in_comparison)} Only in Comparison, ${formatCount(totals.keys_only_in_reference)} Only in Reference; ${formatCount(totals.false_results)} FALSE results; ${formatCount(totals.duplicate_keys)} duplicate ${totals.duplicate_keys === 1 ? 'key' : 'keys'}.`,
  );
  if (batch.runsNotKept > 0) lines.push(`${plural(batch.runsNotKept, 'run was', 'runs were')} dropped from the run store (it keeps the newest runs only); get_results does not have them.`);
  const pairs = page.filter((line): line is PairLine => line.kind === 'pair');
  const problems = pairs.filter((line) => line.result === 'could_not_run');
  const stopped = pairs.filter((line) => line.result === 'stopped_for_duplicates');
  const unpaired = page.filter((line): line is UnpairedLine => line.kind === 'unpaired');
  lines.push('', `Lines ${page.length === 0 ? 0 : formatCount(start + 1)} to ${formatCount(start + page.length)} of ${formatCount(batch.lines.length)}${budgetLimited ? ' (cut to fit the response budget)' : ''}.`);
  if (pairs.length > 0) {
    lines.push(
      table(
        ['Pair', 'Verdict', 'Found', 'Only in Comparison', 'Only in Reference', 'FALSE', 'Duplicate keys', 'Run', 'Reasons'],
        pairs.map((line) => [
          pairName(line),
          line.result === 'could_not_run' ? 'could not run' : line.result === 'stopped_for_duplicates' ? 'stopped' : line.result,
          count(line.found),
          count(line.only_in_comparison),
          count(line.only_in_reference),
          count(line.false_results),
          count(line.duplicate_keys),
          line.run_id === undefined ? '–' : line.run_kept === false ? `${line.run_id} (dropped)` : line.run_id,
          cell((line.reasons ?? []).join('; ')),
        ]),
      ),
    );
  }
  if (problems.length > 0) {
    lines.push('', 'Could not be run:');
    for (const line of problems) for (const problem of line.problems ?? []) lines.push(`- ${cell(line.name)}: ${cell(problem)}`);
  }
  if (stopped.length > 0) {
    lines.push('', 'Stopped for duplicate keys (on_duplicates "stop"; no run was stored):');
    for (const line of stopped) lines.push(`- ${cell(line.name)}: ${cell(line.notice ?? '')}`);
  }
  for (const side of ['Comparison', 'Reference'] as const) {
    const files = unpaired.filter((line) => line.side === side);
    if (files.length === 0) continue;
    lines.push('', `Only in the ${side} folder (no partner):`);
    for (const line of files) lines.push(`- ${cell(line.file)}${line.reason === 'ambiguous' ? ' (its name is shared by several files, so it cannot be paired)' : ''}`);
  }
  const time = pairs.flatMap((line) => (line.time_of_day ?? []).map((text) => `- ${cell(line.name)}: ${cell(text)}`));
  if (time.length > 0) lines.push('', 'Time of day:', ...time);
  if (nextCursor !== null) lines.push('', `next_cursor: ${nextCursor}`);
  lines.push('', `Next: ${next}`);
  return { text: lines.join('\n'), structured: structured as unknown as Record<string, unknown> };
}

export async function compareBatch(args: CompareBatchArgs, context: ToolContext, tools: ToolSet, deps: CompareBatchDeps): Promise<ToolOutput> {
  const scope = scopeOf(args);
  let start = 0;
  let batch: BatchResult;
  let batchId: string;
  if (args.cursor !== undefined && args.cursor !== '') {
    const payload = decodeCursor(args.cursor);
    if (payload.tool !== 'compare_batch' || payload.scope !== scope) {
      throw new ToolError('That cursor does not belong to this call: it came from another tool or other arguments. Leave cursor out to start again.');
    }
    if (typeof payload.batch !== 'string' || typeof payload.position !== 'number' || !Number.isInteger(payload.position) || payload.position < 0) {
      throw new ToolError('That cursor is not valid. Leave cursor out to start again.');
    }
    batchId = payload.batch;
    batch = deps.batches.get(batchId);
    start = payload.position;
  } else {
    batch = await runBatch(args, context, deps);
    batchId = deps.batches.add(batch);
  }

  const rest = batch.lines.slice(start);
  const build = (page: BatchLineOut[], limited: boolean): ToolOutput => {
    const more = start + page.length < batch.lines.length;
    const cursor = more ? encodeCursor({ tool: 'compare_batch', scope, stamp: '', batch: batchId, position: start + page.length }) : null;
    const completed = batch.totals.same + batch.totals.different;
    return render(batch, page, start, cursor, limited, compareBatchNextStep(tools, { totals: batch.totals, keptRuns: completed - batch.runsNotKept, runsNotKept: batch.runsNotKept, more, match: batch.match }));
  };
  if (deps.unpaged) return build(rest, false);
  return fitPage(rest, BATCH_PAGE_CAP, context.config.maxResultChars, build).output;
}
