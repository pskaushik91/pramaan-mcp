/**
 * The Setup of a run (SPEC §5, §7.4, §7.5): the engine's `Setup`, the two sheets it names, and every problem that stops
 * the run, worded as Pramaan words it (Pramaan §4.8). A Setup given inline, or an MCP setup file, is turned into the
 * engine's Setup by `normaliseSetup` (SPEC §5.3); a file or sheet that cannot be found or read is then a tool error
 * with a message that tells the agent what to fix. A Pramaan setup file runs unchanged, so a file or sheet that is
 * missing or unreadable is a validation failure with Pramaan's own message, as in the app.
 */
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  checkHeaderRow,
  loadSide,
  validateSetup,
  type Setup,
  type Side,
  type Sheet,
  type ValidationFailure,
} from '../vendor/pramaan/src/engine/index';
import { SETUP_FILE_MAX_BYTES, parseSetupFile, setupOfFile } from '../vendor/pramaan/src/setup/setup-file';
import type { ToolContext } from './context';
import { ToolError } from './errors';
import { resolveAllowedPath } from './paths';
import type { RowLocations } from './locations';
import { normaliseSetup, MCP_SETUP_FORMAT, type SetupInput } from './setup-input';
import { loadTable, type LoadedTable } from './tables';

export interface SideSource {
  /** The real path of the file. */
  path: string;
  /** The name Pramaan stores (the base name). */
  fileName: string;
  /** The table that was read. */
  table: string;
  format: string;
  delimiter?: string;
  /** The `records` option the JSON file was read with, if one was given. */
  records?: string;
  /** The `layout` option fixed-width text was read with. */
  layout?: { header: string; start: number; width: number }[];
  /** Where each data row came from, in the format's own terms (SPEC §6.1 rule 4, §8.5). */
  locations: RowLocations;
  size: number;
  mtimeMs: number;
}

export interface RunSetup {
  setup: Setup;
  /** The sheet of each side, or null when it could not be read or failed Pramaan's row 1 checks. */
  sheets: { comparison: Sheet | null; reference: Sheet | null };
  /** Where each side was read from; null when the side could not be read. */
  sources: { comparison: SideSource | null; reference: SideSource | null };
  /** Failures of reading a side (Pramaan §4.8, the file and sheet checks). */
  loadFailures: ValidationFailure[];
  /** True when `comparePairs` was left out and the server made the pairs (SPEC §5.3). */
  generatedComparePairs: boolean;
  /** The `excludeColumns` entries of the Setup (none for a Pramaan setup file). */
  excludeColumns: string[];
}

const SIDE_NAMES = { comparison: 'Comparison', reference: 'Reference' } as const;

function sourceOf(table: LoadedTable): SideSource {
  return {
    path: table.path,
    fileName: table.fileName,
    table: table.tableName,
    format: table.format,
    ...(table.delimiter ? { delimiter: table.delimiter } : {}),
    ...(table.records !== undefined ? { records: table.records } : {}),
    ...(table.layout !== undefined ? { layout: table.layout } : {}),
    locations: table.locations,
    size: table.size,
    mtimeMs: table.mtimeMs,
  };
}

/** A loaded table with Pramaan's row 1 checks applied (they are part of reading a side at Run, Pramaan §4.7 step 1). */
function checked(side: Side, table: LoadedTable): { sheet: Sheet | null; failure: ValidationFailure | null } {
  const failure = checkHeaderRow(table.sheet, side);
  return failure ? { sheet: null, failure } : { sheet: table.sheet, failure: null };
}

/** The engine's own failure for a side whose file or sheet cannot be read (Pramaan's `loadSide` words it). */
function engineFailure(side: Side, file: string, sheet: string, context: ToolContext, folder: string): ValidationFailure {
  let bytes: Uint8Array | null = null;
  try {
    const resolved = resolveAllowedPath(path.join(folder, file), 'file', { folders: context.folders, ...(context.homeFolder ? { homeFolder: context.homeFolder } : {}) });
    bytes = new Uint8Array(readFileSync(resolved.path));
  } catch (error) {
    if (!(error instanceof ToolError) || error.code !== 'file_not_found') throw error;
  }
  const load = loadSide(side, { name: file, bytes }, sheet);
  if (!load.ok) return load.failure;
  // The engine reads it (for example a format it knows that the server's reader refused); fall back to its unreadable wording.
  return { problem: 'file-unreadable', table: side === 'Comparison' ? 'Comparison sheet' : 'Reference sheet', message: `The ${side} file ${file} can't be read.` };
}

function pramaanFile(file: string, context: ToolContext): RunSetup {
  const resolved = resolveAllowedPath(file, 'file', { folders: context.folders, ...(context.homeFolder ? { homeFolder: context.homeFolder } : {}) });
  if (statSync(resolved.path).size > SETUP_FILE_MAX_BYTES) throw new ToolError('That file is too large to be a setup file.');
  const text = readFileSync(resolved.path, 'utf8');
  const parsed = parseSetupFile(text);
  if (!parsed.ok) throw new ToolError(parsed.message);
  const setup = setupOfFile(parsed.setup);
  const folder = path.dirname(resolved.path);
  const sheets: RunSetup['sheets'] = { comparison: null, reference: null };
  const sources: RunSetup['sources'] = { comparison: null, reference: null };
  const loadFailures: ValidationFailure[] = [];
  for (const key of ['comparison', 'reference'] as const) {
    const side = SIDE_NAMES[key];
    try {
      const table = loadTable({ file: path.join(folder, setup[key].file), sheet: setup[key].sheet }, context);
      const { sheet, failure } = checked(side, table);
      sheets[key] = sheet;
      sources[key] = sourceOf(table);
      if (failure) loadFailures.push(failure);
    } catch (error) {
      if (!(error instanceof ToolError) || error.code === undefined) throw error;
      loadFailures.push(engineFailure(side, setup[key].file, setup[key].sheet, context, folder));
    }
  }
  return { setup, sheets, sources, loadFailures, generatedComparePairs: false, excludeColumns: [] };
}

function wrap(normalised: ReturnType<typeof normaliseSetup>): RunSetup {
  const sheets: RunSetup['sheets'] = { comparison: null, reference: null };
  const loadFailures: ValidationFailure[] = [];
  for (const key of ['comparison', 'reference'] as const) {
    const { sheet, failure } = checked(SIDE_NAMES[key], normalised.tables[key]);
    sheets[key] = sheet;
    if (failure) loadFailures.push(failure);
  }
  return {
    setup: normalised.setup,
    sheets,
    sources: { comparison: sourceOf(normalised.tables.comparison), reference: sourceOf(normalised.tables.reference) },
    loadFailures,
    generatedComparePairs: normalised.generatedComparePairs,
    excludeColumns: normalised.excludeColumns,
  };
}

/** Peeks at the format of a setup file: `pramaan-setup` files get the engine's file and sheet failures. */
function isPramaanSetupFile(file: string, context: ToolContext): boolean {
  const resolved = resolveAllowedPath(file, 'file', { folders: context.folders, ...(context.homeFolder ? { homeFolder: context.homeFolder } : {}) });
  if (statSync(resolved.path).size > SETUP_FILE_MAX_BYTES) throw new ToolError('That file is too large to be a setup file.');
  try {
    const json: unknown = JSON.parse(readFileSync(resolved.path, 'utf8'));
    const format = typeof json === 'object' && json !== null ? (json as { format?: unknown }).format : undefined;
    return format !== MCP_SETUP_FORMAT;
  } catch {
    return true; // not JSON: `pramaanFile` reports it with Pramaan's own message
  }
}

/** Reads the Setup of a run: the engine's Setup, its two sheets and the failures of reading them. Throws a `ToolError`. */
export function readRunSetup(input: SetupInput, context: ToolContext): RunSetup {
  if (input.setup_file !== undefined && input.setup === undefined && isPramaanSetupFile(input.setup_file, context)) return pramaanFile(input.setup_file, context);
  const normalised = normaliseSetup(input, context);
  return wrap(normalised);
}

/** Pramaan's validation of a run setup (Pramaan §4.8): reading failures first, then the pairing tables and settings, every failure at once. */
export function validationFailures(run: RunSetup): ValidationFailure[] {
  return [...run.loadFailures, ...validateSetup(run.setup, run.sheets)];
}

