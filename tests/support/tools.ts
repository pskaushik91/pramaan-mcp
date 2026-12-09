/** Calls the tools in process, with the repository as the allowed folder. */
import path from 'node:path';
import { DEFAULT_CONFIG, type Config } from '../../src/config';
import type { ToolContext } from '../../src/context';

export const root = path.resolve(import.meta.dirname, '../..');
export const ALL_TOOLS: ReadonlySet<string> = new Set(['list_files', 'describe_sheet', 'suggest_setup', 'check_setup', 'compare', 'get_results']);

export function context(folders: string[] = [root], config: Partial<Config> = {}, homeFolder?: string): ToolContext {
  return { config: { ...DEFAULT_CONFIG, ...config }, folders, ...(homeFolder !== undefined ? { homeFolder } : {}) };
}

/** Every tool of the server as built through Phase 4: the next steps of its results name `export_results` and `save_setup`. */
export const PHASE_TOOLS: ReadonlySet<string> = new Set([...ALL_TOOLS, 'export_results', 'save_setup']);

/** Every tool of the finished server (SPEC §7), for the next steps that name tools later phases add. */
export const FULL_TOOLS: ReadonlySet<string> = new Set([...ALL_TOOLS, 'export_results', 'save_setup', 'compare_batch']);
