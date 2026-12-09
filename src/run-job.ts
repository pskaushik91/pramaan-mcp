/**
 * One run of the engine, from a Setup to the results model and what `compare` adds to it (SPEC §7.4, §7.5, §10).
 * It reads the files, validates, prepares, applies duplicate handling and compares, with the engine's own steps in
 * the order `startRun` uses them (conformance proves the two routes give identical results). The job's input and
 * output are plain data, so it runs in a worker thread or in process alike (src/worker.ts).
 */
import {
  duplicateCounts,
  filterCheck,
  finishRun,
  hasFilters,
  headerTexts,
  keyCheck,
  prepare,
  type DuplicateCounts,
  type PreparedData,
  type Results,
  type Sheet,
  type ValidationFailure,
} from '../vendor/pramaan/src/engine/index';
import { sideLabels, type SideLabels } from '../vendor/pramaan/src/ui/state/labels';
import { duplicatePopupText, exampleKeys, filterEffectLines, filterTotalLine, keyCheckLines } from '../vendor/pramaan/src/ui/state/messages';
import { columnDrift, columnStats, verdictOf, type ColumnDrift, type ColumnStats, type Verdict } from './analysis';
import type { Config } from './config';
import type { SetupInput } from './setup-input';
import { readRunSetup, validationFailures, type RunSetup, type SideSource } from './run-setup';

export interface JobInput {
  input: SetupInput;
  folders: string[];
  homeFolder?: string;
  config: Config;
  /** `check`: validation and the key check only. `compare`: the whole run. */
  mode: 'check' | 'compare';
  onDuplicates: 'proceed' | 'stop';
}

export type ProgressStep = 1 | 2 | 3;
export interface JobHooks {
  progress?: (step: ProgressStep, message: string) => void;
  /** Throws when the request was cancelled. */
  checkpoint?: () => void;
}

export interface RowFilterLines {
  side: 'Comparison' | 'Reference';
  total: string;
  lines: string[];
}

export interface CheckInfo {
  ready: boolean;
  labels: SideLabels;
  failures: ValidationFailure[];
  keyCheckLines: string[];
  exampleKeys: { side: 'Comparison' | 'Reference'; row: number; key: string }[];
  rowFilters: RowFilterLines[];
  drift: ColumnDrift;
  generatedComparePairs: boolean;
  comparePairs: { comparison: string; reference: string }[];
  excludeColumns: string[];
  sources: { comparison: SideSource | null; reference: SideSource | null };
}

export interface StoredRunData {
  setup: Results['setup'];
  results: Results;
  labels: SideLabels;
  /** The two tables as read (the export's Annotated Comparison and Duplicates sheets are built from them, SPEC §7.7). */
  sheets: { comparison: Sheet; reference: Sheet };
  sources: { comparison: SideSource; reference: SideSource };
  duplicateCounts: DuplicateCounts;
  /** The key check lines for duplicates and the handling on each side (SPEC §7.5), when keys repeat. */
  duplicateNotice: { text: string; handling: { side: 'Comparison' | 'Reference'; handling: string }[]; keyCheckLines: string[] } | null;
  drift: ColumnDrift;
  verdict: Verdict;
  columns: ColumnStats[];
  generatedComparePairs: boolean;
  excludeColumns: string[];
  hasExcelSide: boolean;
  /** A rough size in bytes, for the run store's limit (SPEC §8.6). */
  estimatedBytes: number;
}

export type JobResult =
  | { kind: 'check'; info: CheckInfo }
  | { kind: 'failed'; failures: ValidationFailure[]; labels: SideLabels }
  | { kind: 'stopped'; labels: SideLabels; popupText: string; counts: DuplicateCounts; keyCheckLines: string[]; handling: { side: 'Comparison' | 'Reference'; handling: string }[] }
  | { kind: 'completed'; run: StoredRunData };

const labelsOf = (run: RunSetup): SideLabels =>
  sideLabels({
    comparison: { file: run.setup.comparison.file, sheet: run.setup.comparison.sheet },
    reference: { file: run.setup.reference.file, sheet: run.setup.reference.sheet },
  });

/** The key check and its lines for the Setup (SPEC §6.4), when both sheets can be read and a Key Pair is usable. */
function keyCheckFor(run: RunSetup, labels: SideLabels): { lines: string[]; examples: CheckInfo['exampleKeys']; rows: RowFilterLines[] } {
  const { setup, sheets } = run;
  if (sheets.comparison === null || sheets.reference === null) return { lines: [], examples: [], rows: [] };
  const side = (pick: 'comparison' | 'reference') => ({
    sheet: sheets[pick]!,
    aggregation: setup[pick].aggregation,
    duplicateHandling: setup[pick].duplicateHandling,
    filters: setup[pick].filters,
  });
  const check = keyCheck({ comparison: side('comparison'), reference: side('reference') }, setup.keyPairs);
  const rows: RowFilterLines[] = [];
  // With a filter on either side Pramaan shows both sides' blocks, the side without filters as "All N rows".
  if (hasFilters(setup)) {
    for (const pick of ['comparison', 'reference'] as const) {
      const effect = filterCheck(sheets[pick]!, setup[pick].filters);
      rows.push({ side: pick === 'comparison' ? 'Comparison' : 'Reference', total: filterTotalLine(effect, labels[pick]), lines: filterEffectLines(effect, setup[pick].filters) });
    }
  }
  if (check === null) return { lines: [], examples: [], rows };
  return { lines: keyCheckLines(check, labels).map((line) => line.text), examples: exampleKeys(check), rows };
}

const HANDLING_OF = (setup: Results['setup'], side: 'Comparison' | 'Reference'): string => setup[side === 'Comparison' ? 'comparison' : 'reference'].duplicateHandling;

function estimateBytes(results: Results): number {
  const cells = (side: Results['comparison']) => side.rows.length * Math.max(1, side.headers.length);
  const grid = results.grid.length * Math.max(1, results.compareColumns.length) * 2;
  return (cells(results.comparison) + cells(results.reference) + grid) * 110 + 4096;
}

/** Runs one job. Throws `ToolError` for a problem the agent must fix (a path outside the allowed folders, a missing file of an inline Setup…). */
export function runJob(job: JobInput, hooks: JobHooks = {}): JobResult {
  const checkpoint = hooks.checkpoint ?? (() => undefined);
  const context = { config: job.config, folders: job.folders, ...(job.homeFolder !== undefined ? { homeFolder: job.homeFolder } : {}) };
  const run = readRunSetup(job.input, context);
  checkpoint();
  hooks.progress?.(1, 'Read both files');

  const failures = validationFailures(run);
  const labels = labelsOf(run);

  if (job.mode === 'check') {
    const { lines, examples, rows } = keyCheckFor(run, labelsOf(run));
    const drift = run.sheets.comparison && run.sheets.reference ? driftOf(run) : { only_in_comparison: [], only_in_reference: [], excluded: [] };
    return {
      kind: 'check',
      info: {
        ready: failures.length === 0,
        labels: labelsOf(run),
        failures,
        keyCheckLines: lines,
        exampleKeys: examples,
        rowFilters: rows,
        drift,
        generatedComparePairs: run.generatedComparePairs,
        comparePairs: run.setup.comparePairs.map((pair) => ({ comparison: pair.comparison ?? '', reference: pair.reference ?? '' })),
        excludeColumns: run.excludeColumns,
        sources: run.sources,
      },
    };
  }

  if (failures.length > 0 || run.sheets.comparison === null || run.sheets.reference === null) return { kind: 'failed', failures, labels };
  const sheets = { comparison: run.sheets.comparison, reference: run.sheets.reference };
  const prepared: PreparedData = prepare(run.setup, sheets);
  checkpoint();
  hooks.progress?.(2, 'Prepared both sides');
  const counts = duplicateCounts(prepared);
  const fixedLabels = labelsOf(run);

  let notice: StoredRunData['duplicateNotice'] = null;
  if (counts.total > 0) {
    const text = duplicatePopupText(counts, fixedLabels);
    const handling = (['Comparison', 'Reference'] as const)
      .filter((side) => (side === 'Comparison' ? counts.comparison : counts.reference) > 0)
      .map((side) => ({ side, handling: HANDLING_OF(run.setup, side) }));
    const lines = keyCheckFor(run, fixedLabels).lines;
    if (job.onDuplicates === 'stop') return { kind: 'stopped', labels: fixedLabels, popupText: text, counts, keyCheckLines: lines, handling };
    notice = { text: text.replace(/ Do you want to proceed\?$/, ''), handling, keyCheckLines: lines };
  }

  const results = finishRun(run.setup, prepared);
  checkpoint();
  hooks.progress?.(3, 'Compared both sides');
  const drift = columnDrift(run.setup, results.comparison.headers, results.reference.headers, run.excludeColumns);
  const source = (pick: 'comparison' | 'reference') => run.sources[pick]!;
  return {
    kind: 'completed',
    run: {
      setup: run.setup,
      results,
      labels: fixedLabels,
      sheets,
      sources: { comparison: source('comparison'), reference: source('reference') },
      duplicateCounts: counts,
      duplicateNotice: notice,
      drift,
      verdict: verdictOf(results, fixedLabels, drift),
      columns: columnStats(results),
      generatedComparePairs: run.generatedComparePairs,
      excludeColumns: run.excludeColumns,
      hasExcelSide: run.sources.comparison?.format === 'excel' || run.sources.reference?.format === 'excel',
      estimatedBytes: estimateBytes(results),
    },
  };
}

function driftOf(run: RunSetup): ColumnDrift {
  return columnDrift(run.setup, headerTexts(run.sheets.comparison!), headerTexts(run.sheets.reference!), run.excludeColumns);
}
