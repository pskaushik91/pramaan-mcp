/**
 * `save_setup` (SPEC §7.8): writes a Setup so the comparison can run again. A Pramaan setup file (`.pramaan.json`) when the web
 * app could run it: both files Excel or CSV by their extensions, in one folder, and no option only this server has. Otherwise an MCP
 * setup file (`.pramaan-mcp.json`). It overwrites only a file that is already a setup file of the same format, found by
 * content; any other existing file of that name is an error, and a source file is never written.
 */
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { SETUP_FILE_MAX_BYTES, isSetupFileText, parseSetupFile } from '../../vendor/pramaan/src/setup/setup-file';
import type { ToolOutput } from '../budget';
import type { ToolContext } from '../context';
import { ToolError } from '../errors';
import { saveSetupNextStep } from '../next-steps';
import { resolveAllowedPath, resolveName, type PathContext } from '../paths';
import { mcpSetupText, pramaanSetupText, type TypedSides } from '../save-setup-file';
import type { SaveSetupOutput } from '../schemas';
import { MCP_SETUP_FORMAT, mcpSetupFileSchema, normaliseSetup, type SetupInput } from '../setup-input';
import { formatOfName } from '../tables';
import { createNewFile, replaceFile } from '../writes';

export interface SaveSetupArgs extends SetupInput {
  folder?: string | undefined;
  file_name?: string | undefined;
}

type SetupFormat = 'pramaan-setup' | 'pramaan-mcp-setup';
const SUFFIX: Record<SetupFormat, string> = { 'pramaan-setup': '.pramaan.json', 'pramaan-mcp-setup': '.pramaan-mcp.json' };
/** A Windows device name, with or without an extension (`CON`, `nul.json`, `COM1.x`). */
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;
const stemOf = (fileName: string): string => fileName.replace(/\.[^.]+$/, '');

/** The format a file's text says it is (`format` is `pramaan-setup` or `pramaan-mcp-setup`), or null (SPEC §7.8: found by content). */
function setupFormatOf(file: string): SetupFormat | null {
  try {
    if (statSync(file).size > SETUP_FILE_MAX_BYTES) return null;
    const text = readFileSync(file, 'utf8');
    if (isSetupFileText(text)) return 'pramaan-setup';
    const json: unknown = JSON.parse(text);
    return typeof json === 'object' && json !== null && (json as { format?: unknown }).format === MCP_SETUP_FORMAT ? 'pramaan-mcp-setup' : null;
  } catch {
    return null;
  }
}

/** A `file_name` is a plain file name; the ending of the format written is added when it lacks it. */
function nameFromArgument(given: string, format: SetupFormat): string {
  const suffix = SUFFIX[format];
  // A plain name that is valid on every system: no folders, and nothing Windows reads differently (a `:` starts an alternate data
  // stream, a device name such as CON or NUL.json is the device, and a trailing dot or space is dropped), so the same name writes
  // the same file everywhere.
  if (given === '' || given === '.' || given === '..' || /[/\\\0-\x1f<>:"|?*]/.test(given) || /[. ]$/.test(given) || WINDOWS_DEVICE_NAME.test(given)) {
    throw new ToolError(`file_name must be a plain file name, without folders (for example "daily"); the folder is the folder argument. The name ends with ${suffix}.`);
  }
  if (given.toLowerCase().endsWith(suffix)) return given;
  return `${given.replace(/(\.pramaan-mcp|\.pramaan)?\.json$/i, '')}${suffix}`;
}

/** The setup files (by content) of the kind in a folder, for the rule "the only setup file in the folder" (Pramaan F22). */
function setupFilesIn(folder: string, format: SetupFormat): string[] {
  try {
    return readdirSync(folder)
      .filter((name) => /\.json$/i.test(name))
      .filter((name) => {
        try {
          return statSync(path.join(folder, name)).isFile() && setupFormatOf(path.join(folder, name)) === format;
        } catch {
          return false;
        }
      });
  } catch {
    return [];
  }
}

export function saveSetup(args: SaveSetupArgs, context: ToolContext, tools: ReadonlySet<string>): ToolOutput {
  const pathContext: PathContext = { folders: context.folders, ...(context.homeFolder !== undefined ? { homeFolder: context.homeFolder } : {}) };
  const input: SetupInput = { ...(args.setup_file !== undefined ? { setup_file: args.setup_file } : {}), ...(args.setup !== undefined ? { setup: args.setup } : {}) };
  const normalised = normaliseSetup(input, context);

  // What the Setup was given as: the options that only this server has, and the setup file it came from.
  let typed: TypedSides = { comparison: {}, reference: {} };
  let loadedFrom: { path: string; format: SetupFormat } | null = null;
  if (args.setup !== undefined) {
    typed = { comparison: args.setup.comparison, reference: args.setup.reference };
  } else {
    const resolved = resolveAllowedPath(args.setup_file!, 'file', pathContext);
    const format = setupFormatOf(resolved.path);
    if (format === 'pramaan-mcp-setup') {
      const parsed = mcpSetupFileSchema.parse(JSON.parse(readFileSync(resolved.path, 'utf8')));
      typed = { comparison: parsed.comparison, reference: parsed.reference };
    } else {
      typed = { comparison: { sheet: normalised.setup.comparison.sheet }, reference: { sheet: normalised.setup.reference.sheet } };
    }
    loadedFrom = { path: resolved.path, format: format ?? 'pramaan-setup' };
  }

  const { tables } = normalised;
  const filesFolder = path.dirname(tables.comparison.path);
  const givenFolder = args.folder !== undefined ? resolveAllowedPath(args.folder, 'folder', pathContext).path : null;

  // Could the web app run it? (SPEC §7.8)
  const sideOk = (which: 'comparison' | 'reference') => {
    const table = tables[which];
    const given = typed[which];
    return (
      (table.format === 'excel' || table.format === 'csv') &&
      formatOfName(table.fileName) === table.format &&
      // The web app reads .xlsx, .xlsm, .xls and .csv; .xlsb, .ods and .numbers are read by this server only.
      /\.(xlsx|xlsm|xls|csv)$/i.test(table.fileName) &&
      given.delimiter === undefined &&
      given.layout === undefined &&
      (given.records === undefined || given.records === '') &&
      (given.format === undefined || given.format === table.format)
    );
  };
  const sameFolder = path.dirname(tables.reference.path).normalize('NFC') === filesFolder.normalize('NFC');
  const forApp = sideOk('comparison') && sideOk('reference') && sameFolder && normalised.excludeColumns.length === 0 && (givenFolder === null || givenFolder.normalize('NFC') === filesFolder.normalize('NFC'));
  const format: SetupFormat = forApp ? 'pramaan-setup' : 'pramaan-mcp-setup';

  // Where, and under which name.
  const loadedHere = loadedFrom !== null && loadedFrom.format === format ? loadedFrom : null;
  const folder = forApp ? filesFolder : (givenFolder ?? (loadedHere ? path.dirname(loadedHere.path) : filesFolder));
  let name: string;
  if (args.file_name !== undefined) name = nameFromArgument(args.file_name, format);
  else if (loadedHere && path.dirname(loadedHere.path) === folder) name = path.basename(loadedHere.path);
  else if (format === 'pramaan-setup') {
    const existing = setupFilesIn(folder, 'pramaan-setup');
    name = existing.length === 1 ? existing[0]! : 'Pramaan.pramaan.json';
  } else name = `${stemOf(tables.comparison.fileName)}_vs_${stemOf(tables.reference.fileName)}${SUFFIX[format]}`;

  const content = format === 'pramaan-setup' ? pramaanSetupText(normalised) : { text: mcpSetupText(normalised, typed, folder), version: 1 as const };

  // An existing file of that name: replaced only when it is a setup file of the same format (SPEC §7.8).
  const target = resolveName(folder, name);
  let replaced = false;
  let finalPath = target;
  let exists = true;
  try {
    lstatSync(target);
  } catch {
    exists = false;
  }
  if (exists) {
    let real: string;
    try {
      real = resolveAllowedPath(target, 'file', pathContext).path;
    } catch (error) {
      if (error instanceof ToolError && error.code === 'file_not_found') {
        throw new ToolError(`${path.basename(target)} already exists and is not a setup file, so Pramaan will not overwrite it. Give another file_name.`);
      }
      throw error;
    }
    const sources = [tables.comparison.path, tables.reference.path];
    const existingFormat = sources.includes(real) ? null : setupFormatOf(real);
    if (existingFormat === null) {
      throw new ToolError(`${path.basename(target)} already exists and is not a setup file${sources.includes(real) ? ' (it is a file of this Setup)' : ''}, so Pramaan will not overwrite it. Give another file_name.`);
    }
    if (existingFormat !== format) {
      throw new ToolError(`${path.basename(target)} is a ${existingFormat} file, and this Setup is saved as a ${format} file. Pramaan will not overwrite a setup file of the other format; give another file_name.`);
    }
    replaceFile(real, content.text);
    replaced = true;
    finalPath = real;
  } else if (!createNewFile(folder, path.basename(target), content.text)) {
    throw new ToolError(`${path.basename(target)} was created by another program while it was being saved, so Pramaan will not overwrite it. Try again.`);
  }

  // A Pramaan setup file is read back with Pramaan's own parser, so a file the web app could not load is never left behind.
  if (format === 'pramaan-setup' && !parseSetupFile(content.text).ok) throw new ToolError('The Pramaan setup file could not be read back; this is a bug in pramaan-mcp.');

  const next = saveSetupNextStep(tools, finalPath, format);
  const structured: SaveSetupOutput = { path: finalPath, format, format_version: content.version, replaced, next_step: next };
  const text = [`${replaced ? 'Replaced' : 'Wrote'} ${finalPath} (${format}, version ${content.version}).`, '', `Next: ${next}`].join('\n');
  return { text, structured: structured as unknown as Record<string, unknown> };
}
