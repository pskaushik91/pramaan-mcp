/**
 * The command-line runs (SPEC §9.5): `pramaan-mcp compare` and `pramaan-mcp compare-batch` run the same code as the tools
 * `compare` and `compare_batch`, so a test an agent built can run in CI with no agent.
 *
 * - stdout holds only the result: the text rendering of the tool result with no budget, or with `--format json` its structured
 *   content. With `--export`, the text form ends with a `Wrote <path>` line per file and the JSON form has an `exports` list.
 * - Exit codes: 0 when the verdict is `same`, 1 when it is `different`, 2 when a Setup is invalid, a file cannot be read, a pair of a
 *   batch could not be run, or the command line is wrong. A message about that goes to stderr, and stdout stays empty.
 * - The folders named on the command line are the allowed folders for the run (SPEC §11.1): the folder of the setup file, the
 *   folders of `--comparison` and `--reference`, `--out`, each `--root`, and the folder the command runs in.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { BatchStore } from './batches';
import { ConfigError, parseConfig, type Config } from './config';
import type { ToolContext } from './context';
import { ToolError } from './errors';
import { RunStore } from './runs';
import { TOOL_NAMES } from './tool-names';
import { compare } from './tools/compare';
import { compareBatch, type BatchResult, type CompareBatchArgs } from './tools/compare-batch';
import { exportResults } from './tools/export-results';
import { VERSION } from './version';
import type { Executor } from './worker';

export const COMMANDS = ['compare', 'compare-batch'] as const;
type Command = (typeof COMMANDS)[number];

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** The folder the command runs in; relative paths on the command line are relative to it. */
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export const USAGE = `Usage:
  pramaan-mcp                       Serve MCP over stdio (see --root, --max-file-mb, --max-runs)
  pramaan-mcp compare --setup <file> [options]
  pramaan-mcp compare-batch --comparison <folder> --reference <folder> --setup <template> [options]

Both commands print the result of the tool of the same name. Exit codes: 0 the verdict is same, 1 it is different, 2 a Setup is invalid,
a file cannot be read, or the command line is wrong.

Options of both commands:
  --setup <file>            A setup file: .pramaan.json or .pramaan-mcp.json (compare), a .pramaan-mcp.json template with no file names (compare-batch)
  --export xlsx|json        Write the Excel workbook or the JSON results file of each run (repeat for both)
  --out <folder>            Where --export writes (created when missing); default the Comparison file's folder
  --format text|json        The text rendering (default) or the structured content
  --on-duplicates proceed|stop
  --root <folder>           Another allowed folder (repeatable)
  --max-file-mb <n>, --max-runs <n>
Options of compare: --preview-rows <0 to 50>
Options of compare-batch: --include <pattern>, --exclude <pattern> (repeatable; * matches any characters), --match same_name|same_stem
`;

const CONFIG_OPTIONS = new Set(['--root', '--max-result-chars', '--max-file-mb', '--max-runs']);
const VALUE_OPTIONS: Record<Command, readonly string[]> = {
  compare: ['--setup', '--export', '--out', '--format', '--on-duplicates', '--preview-rows'],
  'compare-batch': ['--setup', '--export', '--out', '--format', '--on-duplicates', '--comparison', '--reference', '--include', '--exclude', '--match'],
};

class UsageError extends Error {}

interface Parsed {
  command: Command;
  values: Map<string, string[]>;
  configArgs: string[];
}

function parseArguments(command: Command, argv: readonly string[]): Parsed {
  const values = new Map<string, string[]>();
  const configArgs: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith('--')) throw new UsageError(`Unexpected argument ${arg}. Options start with --; see pramaan-mcp --help.`);
    const equals = arg.indexOf('=');
    const name = equals > 0 ? arg.slice(0, equals) : arg;
    const isConfig = CONFIG_OPTIONS.has(name);
    if (!isConfig && !VALUE_OPTIONS[command].includes(name)) throw new UsageError(`Unknown option ${name} for ${command}. See pramaan-mcp --help.`);
    let value: string;
    if (equals > 0) value = arg.slice(equals + 1);
    else {
      const next = argv[i + 1];
      if (next === undefined) throw new UsageError(`${name} needs a value.`);
      value = next;
      i++;
    }
    if (isConfig) configArgs.push(`${name}=${value}`);
    else values.set(name, [...(values.get(name) ?? []), value]);
  }
  return { command, values, configArgs };
}

function one(parsed: Parsed, name: string): string | undefined {
  const all = parsed.values.get(name);
  if (all !== undefined && all.length > 1) throw new UsageError(`${name} is given more than once.`);
  return all?.[0];
}

function oneOf<T extends string>(parsed: Parsed, name: string, allowed: readonly T[]): T | undefined {
  const value = one(parsed, name);
  if (value === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(value)) throw new UsageError(`${name} must be ${allowed.join(' or ')}.`);
  return value as T;
}

function required(parsed: Parsed, name: string, what: string): string {
  const value = one(parsed, name);
  if (value === undefined || value === '') throw new UsageError(`${parsed.command} needs ${name} <${what}>.`);
  return value;
}

type ExportFormat = 'xlsx' | 'json';

/** Runs a command and returns its exit code. Writes the result to `io.stdout` and a message about a problem to `io.stderr`. */
export async function runCommand(argv: readonly string[], io: CliIo, executor: Executor): Promise<number> {
  const command = argv[0] as Command;
  try {
    const parsed = parseArguments(command, argv.slice(1));
    const format = oneOf(parsed, '--format', ['text', 'json'] as const) ?? 'text';
    const onDuplicates = oneOf(parsed, '--on-duplicates', ['proceed', 'stop'] as const);
    const exports = (parsed.values.get('--export') ?? []).map((value): ExportFormat => {
      if (value !== 'xlsx' && value !== 'json') throw new UsageError('--export must be xlsx or json.');
      return value;
    });
    const out = one(parsed, '--out');
    const absolute = (name: string) => path.resolve(io.cwd, name);

    let comparison: string | undefined;
    let reference: string | undefined;
    let match: 'same_name' | 'same_stem' | undefined;
    let previewRows: number | undefined;
    if (command === 'compare-batch') {
      comparison = required(parsed, '--comparison', 'folder');
      reference = required(parsed, '--reference', 'folder');
      match = oneOf(parsed, '--match', ['same_name', 'same_stem'] as const);
    } else {
      const text = one(parsed, '--preview-rows');
      if (text !== undefined) {
        previewRows = Number(text);
        if (text.trim() === '' || !Number.isInteger(previewRows) || previewRows < 0 || previewRows > 50) throw new UsageError('--preview-rows must be a whole number from 0 to 50.');
      }
    }
    const setup = absolute(required(parsed, '--setup', 'file'));

    let configured: Config;
    try {
      configured = parseConfig(parsed.configArgs, io.env);
    } catch (error) {
      if (error instanceof ConfigError) throw new UsageError(error.message);
      throw error;
    }
    // No budget on the command line (SPEC §9.5): the response budget never cuts a result.
    const config: Config = { ...configured, maxResultChars: Number.MAX_SAFE_INTEGER };

    const outFolder = out === undefined ? undefined : absolute(out);
    const folders = [...config.roots.map(absolute), io.cwd, path.dirname(setup), ...(comparison !== undefined ? [absolute(comparison)] : []), ...(reference !== undefined ? [absolute(reference)] : []), ...(outFolder !== undefined ? [outFolder] : [])];
    if (outFolder !== undefined && exports.length > 0) mkdirSync(outFolder, { recursive: true });
    const context: ToolContext = { config, folders };
    const store = new RunStore(config.maxRuns);
    const tools = new Set<string>(TOOL_NAMES);
    const written: { path: string; format: ExportFormat }[] = [];
    const exportRun = async (runId: string, runs: RunStore): Promise<void> => {
      for (const kind of exports) {
        const result = await exportResults({ run_id: runId, format: kind, ...(outFolder !== undefined ? { folder: outFolder } : {}) }, context, tools, runs);
        written.push({ path: (result.structured as { path: string }).path, format: kind });
      }
    };

    let output: { text: string; structured: Record<string, unknown> };
    let code: number;
    if (command === 'compare') {
      output = await compare(
        { setup_file: setup, ...(onDuplicates !== undefined ? { on_duplicates: onDuplicates } : {}), ...(previewRows !== undefined ? { preview_rows: previewRows } : {}) },
        context,
        tools,
        { executor, store },
      );
      const structured = output.structured as { status: string; run_id?: string; verdict?: { result: string } };
      if (structured.run_id !== undefined) await exportRun(structured.run_id, store);
      code = structured.verdict?.result === 'same' ? 0 : 1;
    } else {
      const args: CompareBatchArgs = {
        comparison_folder: absolute(comparison!),
        reference_folder: absolute(reference!),
        setup_file: setup,
        ...(parsed.values.has('--include') ? { include: parsed.values.get('--include')! } : {}),
        ...(parsed.values.has('--exclude') ? { exclude: parsed.values.get('--exclude')! } : {}),
        ...(match !== undefined ? { match } : {}),
        ...(onDuplicates !== undefined ? { on_duplicates: onDuplicates } : {}),
      };
      // Each run is exported as soon as its pair has run, before the run store may drop it.
      output = await compareBatch(args, context, tools, { executor, store, batches: new BatchStore<BatchResult>(), unpaged: true, onRun: (run, runs) => exportRun(run.id, runs) });
      const structured = output.structured as { verdict: { result: string }; totals: { could_not_run: number } };
      code = structured.totals.could_not_run > 0 ? 2 : structured.verdict.result === 'same' ? 0 : 1;
    }

    // A pair of a batch that could not run: the result, which lists it, still goes to stdout; the exit code says the check did not finish.
    if (code === 2) io.stderr('pramaan-mcp: at least one pair could not be run; the result lists the problems.\n');
    io.stdout(format === 'json' ? `${JSON.stringify(exports.length > 0 ? { ...output.structured, exports: written } : output.structured, null, 2)}\n` : `${output.text}\n${written.map((file) => `Wrote ${file.path}\n`).join('')}`);
    return code;
  } catch (error) {
    if (error instanceof UsageError || error instanceof ToolError) {
      io.stderr(`pramaan-mcp: ${error.message}\n`);
      return 2;
    }
    io.stderr(`pramaan-mcp: unexpected error (${error instanceof Error ? error.name : 'Error'})\n`);
    return 2;
  }
}

/** True when the first argument is a command name rather than an option. */
export function isCommandLine(argv: readonly string[]): boolean {
  return argv.length > 0 && !argv[0]!.startsWith('-');
}

/** The result of `--help` and `--version`, or null when the arguments are neither. */
export function infoOf(argv: readonly string[]): string | null {
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) return USAGE;
  if (argv.length === 1 && argv[0] === '--version') return `pramaan-mcp ${VERSION}\n`;
  return null;
}

/** Runs a command line whose first argument is not an option: a known command, or an error. */
export async function runCommandLine(argv: readonly string[], io: CliIo, executor: Executor): Promise<number> {
  if (!(COMMANDS as readonly string[]).includes(argv[0]!)) {
    io.stderr(`pramaan-mcp: Unknown command ${argv[0]}. Commands: ${COMMANDS.join(', ')}. With no command, pramaan-mcp serves MCP over stdio. See pramaan-mcp --help.\n`);
    return 2;
  }
  return runCommand(argv, io, executor);
}
