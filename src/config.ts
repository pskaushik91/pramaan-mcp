/**
 * Configuration (SPEC §12): command-line options and environment variables. The allowed folders are the
 * `--root` options, `PRAMAAN_MCP_ROOTS` (separated by the system path separator) and, for a client that works in a
 * project folder, `CLAUDE_PROJECT_DIR` (SPEC §11.1). Folders the client offers as MCP roots are added later, when
 * the client offers them (src/roots.ts).
 */
import path from 'node:path';

export const MIN_RESULT_CHARS = 4_000;
export const MAX_RESULT_CHARS = 100_000;

export interface Config {
  /** Allowed folders as configured, in order: `--root`, then `PRAMAAN_MCP_ROOTS`, then `CLAUDE_PROJECT_DIR`. */
  roots: string[];
  /** The response budget in characters (SPEC §8.1). */
  maxResultChars: number;
  /** The largest file read, in bytes (SPEC §10). */
  maxFileBytes: number;
  /** Runs kept in memory (SPEC §8.6). */
  maxRuns: number;
}

export const DEFAULT_CONFIG: Config = { roots: [], maxResultChars: 24_000, maxFileBytes: 100 * 1024 * 1024, maxRuns: 10 };

export class ConfigError extends Error {}

function integerOption(name: string, text: string, min: number, max: number): number {
  const value = Number(text);
  if (text.trim() === '' || !Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

function megabytesOption(name: string, text: string): number {
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value) || value <= 0) throw new ConfigError(`${name} must be a number of megabytes above 0.`);
  return Math.floor(value * 1024 * 1024);
}

/** Reads the options of the `pramaan-mcp` command (SPEC §12). Options win over environment variables. */
export function parseConfig(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Config {
  const optionRoots: string[] = [];
  let maxResultChars: number | undefined;
  let maxFileBytes: number | undefined;
  let maxRuns: number | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const equals = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const name = equals > 0 ? arg.slice(0, equals) : arg;
    const take = (): string => {
      if (equals > 0) return arg.slice(equals + 1);
      const next = argv[i + 1];
      if (next === undefined) throw new ConfigError(`${name} needs a value.`);
      i++;
      return next;
    };
    switch (name) {
      case '--root':
        optionRoots.push(take());
        // The .mcpb bundle passes its directory list as `--root a b` (Claude Desktop expands a list into separate arguments),
        // so every argument after `--root` that does not start with `-` is another folder.
        while (argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('-')) optionRoots.push(argv[++i]!);
        break;
      case '--max-result-chars':
        maxResultChars = integerOption(name, take(), MIN_RESULT_CHARS, MAX_RESULT_CHARS);
        break;
      case '--max-file-mb':
        maxFileBytes = megabytesOption(name, take());
        break;
      case '--max-runs':
        maxRuns = integerOption(name, take(), 1, 1000);
        break;
      default:
        throw new ConfigError(`Unknown option ${name}. Options: --root <folder> (repeatable), --max-result-chars <n>, --max-file-mb <n>, --max-runs <n>.`);
    }
  }

  const fromEnv = (value: string | undefined): string | undefined => (value === undefined || value.trim() === '' ? undefined : value);
  const envRoots = (fromEnv(env.PRAMAAN_MCP_ROOTS) ?? '').split(path.delimiter).filter((part) => part.trim() !== '');
  const projectDir = fromEnv(env.CLAUDE_PROJECT_DIR);

  const envResult = fromEnv(env.PRAMAAN_MCP_MAX_RESULT_CHARS);
  const envFile = fromEnv(env.PRAMAAN_MCP_MAX_FILE_MB);
  const envRuns = fromEnv(env.PRAMAAN_MCP_MAX_RUNS);
  return {
    roots: [...optionRoots.filter((root) => root.trim() !== ''), ...envRoots, ...(projectDir ? [projectDir] : [])],
    maxResultChars: maxResultChars ?? (envResult ? integerOption('PRAMAAN_MCP_MAX_RESULT_CHARS', envResult, MIN_RESULT_CHARS, MAX_RESULT_CHARS) : DEFAULT_CONFIG.maxResultChars),
    maxFileBytes: maxFileBytes ?? (envFile ? megabytesOption('PRAMAAN_MCP_MAX_FILE_MB', envFile) : DEFAULT_CONFIG.maxFileBytes),
    maxRuns: maxRuns ?? (envRuns ? integerOption('PRAMAAN_MCP_MAX_RUNS', envRuns, 1, 1000) : DEFAULT_CONFIG.maxRuns),
  };
}
