/**
 * Allowed folders and path checks (SPEC §11.1, ruling MR4). The server reads and writes only inside allowed folders
 * and refuses every file operation until one is set; no tool can add a folder. Every path is resolved to its real
 * path (following symbolic links) and must lie inside an allowed folder. File and folder names are compared after
 * Unicode NFC normalisation, as Pramaan requires, so a name typed as `Café.csv` finds the file whether the file system
 * stores it composed or decomposed.
 */
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { ToolError } from './errors';

/** The message of SPEC §11.1 when no folder is allowed: what to set, in the user's client. */
export const NO_FOLDER_MESSAGE =
  'No folder is allowed yet, so Pramaan cannot read or write files. The user must allow one of these ways: start the server with --root <folder> ' +
  '(or set PRAMAAN_MCP_ROOTS); set the allowed folders in the settings of the Pramaan .mcpb bundle in Claude Desktop, or the folder setting of the Pramaan plugin; ' +
  'or open the client in the project folder (Claude Code, VS Code and Cursor pass it on). This is by design: no tool can add a folder, so do not retry until the user has set one.';

const nfc = (text: string): string => text.normalize('NFC');

/** True when `child` is `parent` or inside it. Compared after NFC normalisation, with the platform's own case rule. */
export function isInside(parent: string, child: string): boolean {
  const relative = path.relative(nfc(parent), nfc(child));
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

/** The path of `name` in `folder`: the exact name when it exists, else the entry whose NFC form equals the NFC form of `name`. */
export function resolveName(folder: string, name: string): string {
  const wanted = nfc(name);
  try {
    const entries = readdirSync(folder);
    if (entries.includes(name)) return path.join(folder, name);
    const found = entries.find((entry) => nfc(entry) === wanted);
    if (found !== undefined) return path.join(folder, found);
  } catch {
    // The folder cannot be listed: fall through to the plain path, which then fails to read in the usual way.
  }
  return path.join(folder, name);
}

function realPathOf(target: string): string | null {
  try {
    return realpathSync.native(target);
  } catch {
    return null;
  }
}

export interface PathContext {
  /** Allowed folders as given (not yet resolved). */
  folders: readonly string[];
  /** The home folder `~` stands for; defaults to the user's. */
  homeFolder?: string;
}

export interface ResolvedPath {
  /** The real path of the file or folder. */
  path: string;
  /** The allowed folder (real path) it lies in. */
  folder: string;
}

/** The allowed folders that exist, as real paths, without duplicates. Folders that do not exist are left out. */
export function existingFolders(folders: readonly string[]): string[] {
  const real: string[] = [];
  for (const folder of folders) {
    const resolved = realPathOf(path.resolve(folder));
    if (resolved && statSafe(resolved)?.isDirectory() && !real.includes(resolved)) real.push(resolved);
  }
  return real;
}

function statSafe(target: string): ReturnType<typeof statSync> | null {
  try {
    return statSync(target);
  } catch {
    return null;
  }
}

/** The refusal when folders are configured but none of them can be read, or when none is configured (SPEC §11.1). */
export function noReadableFolderError(configured: readonly string[]): ToolError {
  if (configured.length === 0) return new ToolError(NO_FOLDER_MESSAGE);
  return new ToolError(`None of the allowed folders can be read: ${configured.join(', ')}. The user must check the folders they allowed.`);
}

function expandHome(input: string, home: string): string {
  if (input === '~') return home;
  if (input.startsWith('~/') || input.startsWith('~\\')) return path.join(home, input.slice(2));
  return input;
}

function outsideError(folders: readonly string[]): ToolError {
  return new ToolError(`That path is outside the allowed folders. Allowed folders: ${folders.join(', ')}. Use a path inside one of them; the user must add a folder to allow another.`);
}

/**
 * Resolves a file or folder path an agent gave, to a real path inside an allowed folder. The path may be absolute or
 * relative to the first allowed folder; `~` is the home folder. Throws a `ToolError` for no allowed folder, a path
 * outside the allowed folders (including `..` and symbolic link escapes) and a path that does not exist.
 */
export function resolveAllowedPath(input: string, kind: 'file' | 'folder', context: PathContext): ResolvedPath {
  const folders = existingFolders(context.folders);
  if (folders.length === 0) throw noReadableFolderError(context.folders);
  const home = context.homeFolder ?? homedir();
  const typed = expandHome(input, home);
  const candidate = path.isAbsolute(typed) ? path.resolve(typed) : path.resolve(folders[0]!, typed);
  // On Windows a colon after the drive names an NTFS stream (`ok.csv:stream`, `ok.csv::$DATA`); no file name has one. Refused, so a
  // name means one file and what the user is shown is what is read.
  if (process.platform === 'win32' && path.parse(candidate).root !== '' && candidate.slice(path.parse(candidate).root.length).includes(':')) throw notFound(kind, input);

  // 1. Lexically inside an allowed folder, by the folder as given or by its real path.
  const given = context.folders.map((folder) => path.resolve(folder));
  const lexicalFolder = [...folders, ...given].find((folder) => isInside(folder, candidate));
  let current: string;
  if (lexicalFolder === undefined) {
    // Not lexically inside. The path may still name a file inside by another route: the same folder spelled in another case on a
    // case-insensitive file system (macOS, Windows), or through a link or an extended-length prefix. The rule of SPEC §11.1 is
    // about the real path, so it is decided there. A path that does not exist, or whose real path is outside, gets the same
    // "outside" answer, so the answer says nothing about files elsewhere.
    const alias = realPathOf(candidate);
    if (alias === null || !folders.some((folder) => isInside(folder, alias))) throw outsideError(folders);
    current = alias;
  } else {
    // 2. Walk the names below that folder, finding each after NFC normalisation.
    const relative = path.relative(nfc(lexicalFolder), nfc(candidate));
    current = lexicalFolder;
    for (const segment of relative.split(path.sep).filter((part) => part !== '')) current = resolveName(current, segment);
  }

  // 3. The real path must exist and still lie inside an allowed folder (a symbolic link may lead out).
  if (!existsSync(current)) throw notFound(kind, input);
  const real = realPathOf(current);
  if (real === null) throw notFound(kind, input);
  const inside = folders.find((folder) => isInside(folder, real));
  if (inside === undefined) throw outsideError(folders);
  const stat = statSafe(real);
  if (!stat || (kind === 'file' ? !stat.isFile() : !stat.isDirectory())) throw notFound(kind, input, stat ? (kind === 'file' ? 'it is a folder' : 'it is a file') : undefined);
  return { path: real, folder: inside };
}

function notFound(kind: 'file' | 'folder', input: string, why?: string): ToolError {
  const label = kind === 'file' ? 'File' : 'Folder';
  return new ToolError(`${label} not found in the allowed folders: ${input}${why ? ` (${why})` : ''}. Check the name; list_files shows what is there.`, kind === 'file' ? 'file_not_found' : undefined);
}
