/**
 * Reading and the engine run (SPEC §2.2, §7.5). Pramaan MCP adds no comparison logic: what matches, what counts as a
 * duplicate and every status come from the engine.
 *
 * There are two routes to the same result, and a conformance test requires them to agree on every Pramaan scenario:
 * - `start-run`: the engine's own `startRun` and `finishRun`, unchanged. Used for Excel and CSV files.
 * - `step-by-step`: a reader builds each side's `Sheet`, then the engine's own steps in the order `startRun` uses
 *   them: `validateSetup`, `prepare`, `duplicateCounts`, then `finishRun`. Used for every other format (SPEC §6),
 *   whose readers in `src/readers/` come in later phases. Pramaan's reader (`loadSide`) stands in for them here.
 */
import { readFileSync } from 'node:fs';
import {
  duplicateCounts,
  finishRun,
  loadSide,
  prepare,
  startRun,
  validateSetup,
  type DuplicateCounts,
  type Results,
  type Setup,
  type Sheet,
  type SourceFile,
  type ValidationFailure,
} from '../vendor/pramaan/src/engine/index';
import { resolveName } from './paths';

export type RunRoute = 'start-run' | 'step-by-step';

export type ServerRun =
  | { ok: false; failures: ValidationFailure[] }
  | { ok: true; setup: Setup; results: Results; duplicateCounts: DuplicateCounts; sheets: { comparison: Sheet; reference: Sheet } };

export interface RunFiles {
  comparison: SourceFile;
  reference: SourceFile;
}

/** The bytes of a file in a folder (names compared after NFC normalisation), or `null` when it cannot be read (the engine then reports a missing file). */
export function readSourceFile(folder: string, name: string): SourceFile {
  try {
    return { name, bytes: new Uint8Array(readFileSync(resolveName(folder, name))) };
  } catch {
    return { name, bytes: null };
  }
}

/** The two files a Setup names, read from one folder. */
export function readRunFiles(setup: Setup, folder: string): RunFiles {
  return { comparison: readSourceFile(folder, setup.comparison.file), reference: readSourceFile(folder, setup.reference.file) };
}

function runWithStartRun(setup: Setup, files: RunFiles): ServerRun {
  const started = startRun(setup, files);
  if (!started.ok) return { ok: false, failures: started.failures };
  return { ok: true, setup, results: finishRun(setup, started.prepared), duplicateCounts: started.duplicateCounts, sheets: started.sheets };
}

function runStepByStep(setup: Setup, files: RunFiles): ServerRun {
  const comparison = loadSide('Comparison', files.comparison, setup.comparison.sheet);
  const reference = loadSide('Reference', files.reference, setup.reference.sheet);
  const failures = [
    ...[comparison, reference].flatMap((load) => (load.ok ? [] : [load.failure])),
    ...validateSetup(setup, { comparison: comparison.ok ? comparison.sheet : null, reference: reference.ok ? reference.sheet : null }),
  ];
  if (failures.length > 0 || !comparison.ok || !reference.ok) return { ok: false, failures };
  const sheets = { comparison: comparison.sheet, reference: reference.sheet };
  const prepared = prepare(setup, sheets);
  const counts = duplicateCounts(prepared);
  return { ok: true, setup, results: finishRun(setup, prepared), duplicateCounts: counts, sheets };
}

/** Runs a Setup whose two files are in `folder`, by the chosen route. */
export function runSetup(setup: Setup, folder: string, route: RunRoute = 'start-run'): ServerRun {
  const files = readRunFiles(setup, folder);
  return route === 'start-run' ? runWithStartRun(setup, files) : runStepByStep(setup, files);
}
