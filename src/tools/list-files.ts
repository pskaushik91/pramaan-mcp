/**
 * `list_files` (SPEC §7.1): the top level of a folder, as the app lists it (Pramaan §3, §4.1, §4.9): files in a supported
 * format with their table names, ignoring lock files, `._` files, `.DS_Store` and subfolders (Pramaan's `classifyEntry`),
 * files that cannot be read with the reason, and setup files found by content (Pramaan F22). Sub-folders are named (from
 * 1.1.0) but their files are not listed.
 */
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { UNREADABLE_MESSAGE } from '../../vendor/pramaan/src/engine/index';
import { classifyEntry } from '../../vendor/pramaan/src/folder/classify';
import { SETUP_FILE_MAX_BYTES, parseSetupFile } from '../../vendor/pramaan/src/setup/setup-file';
import { fitPage, makeCursor, cursorPosition, type ToolOutput } from '../budget';
import type { ToolContext } from '../context';
import { listFilesNextStep, type ToolSet } from '../next-steps';
import { existingFolders, isInside, noReadableFolderError, resolveAllowedPath } from '../paths';
import { cell, formatCount, table } from '../render';
import { MCP_SETUP_FORMAT, mcpSetupFileSchema } from '../setup-input';
import type { ListFilesOutput } from '../schemas';
import { formatOfName, sizeLimitMessage, tableNames, type FormatName } from '../tables';

/** At most this many entries (files and setup files) in one page (SPEC §7.1). */
export const LIST_PAGE_CAP = 100;
/** At most this many table names are listed for one file. */
const TABLES_PER_FILE = 20;
/** At most this many sub-folders are named for one folder (SPEC §7.1). */
export const SUBFOLDER_CAP = 50;

export type Entry = { folder: string; name: string; kind: 'file' | 'setup' };

const compareNames = (a: string, b: string): number => {
  const [x, y] = [a.normalize('NFC'), b.normalize('NFC')];
  return x < y ? -1 : x > y ? 1 : 0;
};

/**
 * Whether a top-level name is a file the server lists, and how. Pramaan's rules, with the delimited text, JSON and JSON
 * Lines extensions added. A `.json` name is a setup file or a JSON data file: `entriesOf` decides by content (Pramaan F22).
 */
function classify(name: string): 'file' | 'setup' | null {
  const kind = classifyEntry(name);
  if (kind === 'setup') return 'setup';
  if (kind === 'spreadsheet') return 'file';
  if (name.startsWith('~$') || name.startsWith('.')) return null;
  const format = formatOfName(name);
  // `.json` files are found through `classifyEntry` (they may be setup files); the formats Pramaan does not know are listed here.
  return format === 'delimited' || format === 'jsonl' || format === 'xml' || format === 'yaml' || format === 'parquet' || format === 'excel' ? 'file' : null;
}

interface SetupInfo {
  format: 'pramaan-setup' | 'pramaan-mcp-setup';
  comparison: { file: string; sheet: string | null };
  reference: { file: string; sheet: string | null };
}

/** The setup file a `.json` file is, found by its content (Pramaan F22), or null. */
function setupInfo(file: string): SetupInfo | null {
  try {
    if (statSync(file).size > SETUP_FILE_MAX_BYTES) return null;
    const text = readFileSync(file, 'utf8');
    const json: unknown = JSON.parse(text);
    const format = typeof json === 'object' && json !== null ? (json as { format?: unknown }).format : undefined;
    if (format === 'pramaan-setup') {
      const parsed = parseSetupFile(text);
      if (parsed.ok) {
        return { format: 'pramaan-setup', comparison: { file: parsed.setup.comparison.file, sheet: parsed.setup.comparison.sheet }, reference: { file: parsed.setup.reference.file, sheet: parsed.setup.reference.sheet } };
      }
      return null;
    }
    if (format === MCP_SETUP_FORMAT) {
      const parsed = mcpSetupFileSchema.safeParse(json);
      if (!parsed.success) return null;
      const side = (s: { file?: string | undefined; sheet?: string | undefined }) => ({ file: s.file ?? '', sheet: s.sheet ?? null });
      return { format: 'pramaan-mcp-setup', comparison: side(parsed.data.comparison), reference: side(parsed.data.reference) };
    }
  } catch {
    // Unreadable or not JSON: not a setup file.
  }
  return null;
}

/** True when a `.json` file says it is a setup file (`format` is `pramaan-setup` or `pramaan-mcp-setup`) whether or not it is a valid one. */
function claimsToBeSetup(file: string): boolean {
  try {
    if (statSync(file).size > SETUP_FILE_MAX_BYTES) return false;
    const json: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const format = typeof json === 'object' && json !== null ? (json as { format?: unknown }).format : undefined;
    return format === 'pramaan-setup' || format === MCP_SETUP_FORMAT;
  } catch {
    return false;
  }
}

/** The files and setup files at the top level of a folder, as `list_files` lists them (SPEC §7.1); `compare_batch` pairs the files (SPEC §9.4). */
export function entriesOf(folder: string): Entry[] {
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  const entries: Entry[] = [];
  for (const name of names) {
    const kind = classify(name);
    if (kind === null) continue;
    const full = path.join(folder, name);
    try {
      if (lstatSync(full).isSymbolicLink()) {
        // A link may lead out of the allowed folder; its target is then not readable by any tool.
        if (!isInside(folder, realpathSync.native(full))) continue;
      }
      if (!statSync(full).isFile()) continue;
    } catch {
      continue;
    }
    if (kind === 'setup' && setupInfo(full) === null) {
      // A `.json` file that is not a setup file is a JSON data file, unless it claims to be a setup file and is damaged.
      if (claimsToBeSetup(full)) continue;
      entries.push({ folder, name, kind: 'file' });
      continue;
    }
    entries.push({ folder, name, kind });
  }
  return entries.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'file' ? -1 : 1) || compareNames(a.name, b.name));
}

/** The sub-folders at the top level of a folder, by name: not hidden, and not a link that leads outside the folder (SPEC §7.1). */
export function subfoldersOf(folder: string): string[] {
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const full = path.join(folder, name);
    try {
      if (lstatSync(full).isSymbolicLink() && !isInside(folder, realpathSync.native(full))) continue;
      if (!statSync(full).isDirectory()) continue;
    } catch {
      continue;
    }
    out.push(name);
  }
  return out.sort(compareNames);
}

type FileOut = ListFilesOutput['folders'][number]['files'][number];
type SetupOut = ListFilesOutput['folders'][number]['setup_files'][number];

function fileDetails(entry: Entry, context: ToolContext): FileOut {
  const full = path.join(entry.folder, entry.name);
  const format = (formatOfName(entry.name) ?? 'csv') as FormatName;
  const stat = statSync(full);
  const base = { name: entry.name, path: full, format, size: stat.size, modified: stat.mtime.toISOString() };
  const unreadable = (reason: string): FileOut => ({ ...base, tables: null, tables_total: null, unreadable: reason });
  if (stat.size > context.config.maxFileBytes) return unreadable(sizeLimitMessage(context.config.maxFileBytes));
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(full));
  } catch {
    return unreadable(UNREADABLE_MESSAGE);
  }
  const names = tableNames({ fileName: entry.name, format, bytes });
  if (!names.ok) return unreadable(UNREADABLE_MESSAGE);
  return { ...base, tables: names.names.slice(0, TABLES_PER_FILE), tables_total: names.names.length };
}

function setupDetails(entry: Entry): SetupOut {
  const full = path.join(entry.folder, entry.name);
  const info = setupInfo(full)!;
  const nfc = (side: SetupInfo['comparison']): SetupInfo['comparison'] => ({ file: side.file.normalize('NFC'), sheet: side.sheet === null ? null : side.sheet.normalize('NFC') });
  return { name: entry.name, path: full, format: info.format, comparison: nfc(info.comparison), reference: nfc(info.reference) };
}

function render(folders: ListFilesOutput['folders'], total: number, returned: number, nextCursor: string | null, budgetLimited: boolean, nextStep: string): ToolOutput {
  const structured = { folders, total, returned, next_cursor: nextCursor, budget_limited: budgetLimited, next_step: nextStep } satisfies ListFilesOutput;
  const lines: string[] = [];
  lines.push(`Files: showing ${formatCount(returned)} of ${formatCount(total)}${budgetLimited ? ' (cut to fit the response budget)' : ''}.`);
  for (const folder of folders) {
    lines.push('', `Folder: ${folder.folder}`);
    if (folder.files.length > 0) {
      lines.push(
        table(
          ['File', 'Format', 'Size (bytes)', 'Modified', 'Tables'],
          folder.files.map((file) => [
            cell(file.name),
            file.format,
            formatCount(file.size),
            file.modified,
            file.unreadable !== undefined ? `unreadable: ${cell(file.unreadable)}` : `${(file.tables ?? []).map(cell).join('; ')}${(file.tables_total ?? 0) > (file.tables?.length ?? 0) ? ` … (${formatCount(file.tables_total ?? 0)} in all)` : ''}`,
          ]),
        ),
      );
    }
    if (folder.setup_files.length > 0) {
      lines.push('', 'Setup files:');
      lines.push(
        table(
          ['Setup file', 'Kind', 'Comparison', 'Reference'],
          folder.setup_files.map((setup) => [
            cell(setup.name),
            setup.format,
            cell(`${setup.comparison.file}${setup.comparison.sheet === null ? '' : ` · ${setup.comparison.sheet}`}`),
            cell(`${setup.reference.file}${setup.reference.sheet === null ? '' : ` · ${setup.reference.sheet}`}`),
          ]),
        ),
      );
    }
    if (folder.files.length === 0 && folder.setup_files.length === 0) lines.push('No files Pramaan can read.');
    if (folder.subfolders.length > 0) {
      const more = folder.subfolders_total > folder.subfolders.length ? ` … (${formatCount(folder.subfolders_total)} in all)` : '';
      lines.push('', `Sub-folders (their files are not listed; call list_files with a sub-folder's path as folder to list it): ${folder.subfolders.map((sub) => cell(sub.name)).join('; ')}${more}`);
    } else if (folder.subfolders_total > 0) {
      lines.push('', `Sub-folders: ${formatCount(folder.subfolders_total)}, named on the first page.`);
    }
  }
  if (nextCursor !== null) lines.push('', `next_cursor: ${nextCursor}`);
  lines.push('', `Next: ${nextStep}`);
  return { text: lines.join('\n'), structured };
}

export function listFiles(args: { folder?: string | undefined; cursor?: string | undefined }, context: ToolContext, tools: ToolSet): ToolOutput {
  const pathContext = { folders: context.folders, ...(context.homeFolder ? { homeFolder: context.homeFolder } : {}) };
  let folders: string[];
  if (args.folder !== undefined && args.folder !== '') {
    folders = [resolveAllowedPath(args.folder, 'folder', pathContext).path];
  } else {
    folders = existingFolders(context.folders);
    if (folders.length === 0) throw noReadableFolderError(context.folders);
  }

  const entries = folders.flatMap(entriesOf);
  const subfolders = new Map(folders.map((folder) => [folder, subfoldersOf(folder)] as const));
  const scope = `list:${folders.join('\n')}`;
  const start = cursorPosition(args.cursor, 'list_files', scope);
  const window = entries.slice(start, start + LIST_PAGE_CAP);
  const details = window.map((entry) => (entry.kind === 'file' ? { entry, file: fileDetails(entry, context) } : { entry, setup: setupDetails(entry) }));

  const firstPage = start === 0;
  const group = (page: typeof details): ListFilesOutput['folders'] => {
    const out: ListFilesOutput['folders'] = [];
    for (const folder of folders) {
      const items = page.filter((item) => item.entry.folder === folder);
      const subs = subfolders.get(folder) ?? [];
      // A folder with nothing in it is still shown, so the agent knows it was looked at; so is one with only sub-folders.
      if (items.length === 0 && entries.length > 0 && !(firstPage && subs.length > 0)) continue;
      out.push({
        folder,
        files: items.flatMap((item) => ('file' in item && item.file ? [item.file] : [])),
        setup_files: items.flatMap((item) => ('setup' in item && item.setup ? [item.setup] : [])),
        subfolders: firstPage ? subs.slice(0, SUBFOLDER_CAP).map((name) => ({ name, path: path.join(folder, name) })) : [],
        subfolders_total: subs.length,
      });
    }
    return out;
  };
  const hasSetups = entries.some((entry) => entry.kind === 'setup');
  const hasSubfolders = firstPage && [...subfolders.values()].some((subs) => subs.length > 0);
  const page = fitPage(details, LIST_PAGE_CAP, context.config.maxResultChars, (items, limited) => {
    const more = start + items.length < entries.length;
    const next = more ? makeCursor('list_files', scope, start + items.length) : null;
    return render(group(items), entries.length, items.length, next, limited, listFilesNextStep(tools, more, hasSetups, hasSubfolders));
  });
  return page.output;
}
