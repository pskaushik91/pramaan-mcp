/** Calls the tools in process, with the repository as the allowed folder. */
import path from 'node:path';
import { DEFAULT_CONFIG, type Config } from '../../src/config';
import type { ToolContext } from '../../src/context';

export const root = path.resolve(import.meta.dirname, '../..');
export const ALL_TOOLS: ReadonlySet<string> = new Set(['list_files', 'describe_sheet', 'suggest_setup']);

export function context(folders: string[] = [root], config: Partial<Config> = {}, homeFolder?: string): ToolContext {
  return { config: { ...DEFAULT_CONFIG, ...config }, folders, ...(homeFolder !== undefined ? { homeFolder } : {}) };
}
