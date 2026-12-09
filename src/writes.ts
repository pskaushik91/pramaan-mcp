/**
 * Writing files (SPEC §7.7, §7.8, §11.2). The server writes only the Excel export, the JSON results file and setup files.
 * It never overwrites a file except a setup file under the rule of §7.8, never writes over a source file, and never writes
 * outside an allowed folder. A new file is created after checking that nothing of that name exists (lstat, which does not follow links) and with the exclusive flag (`wx`), so a name that is taken, by a file, a
 * folder or a symbolic link (even one that leads nowhere), is never opened for writing; a setup file is replaced by writing a
 * finished temporary file beside it and renaming it into place, so a reader never sees half a file.
 */
import { closeSync, lstatSync, openSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import path from 'node:path';
import { ToolError } from './errors';

const written = (data: Uint8Array | string): Uint8Array => (typeof data === 'string' ? new TextEncoder().encode(data) : data);

function writeAll(fd: number, bytes: Uint8Array): void {
  let offset = 0;
  while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset);
}

const failed = (name: string, error: unknown): ToolError => {
  const code = (error as NodeJS.ErrnoException).code;
  const why = code === 'EACCES' || code === 'EPERM' || code === 'EROFS' ? 'the folder cannot be written' : code === 'ENOSPC' ? 'the disk is full' : 'writing failed';
  return new ToolError(`Could not write ${name}: ${why}. Nothing was left behind; the user can check the folder's permissions and free space.`);
};

/** Creates `<folder>/<name>` with the given content only if nothing of that name exists. Returns false when the name is taken. */
export function createNewFile(folder: string, name: string, data: Uint8Array | string): boolean {
  const target = path.join(folder, name);
  // On POSIX `wx` refuses a link, even one that leads nowhere. On Windows it creates the link's target (found by the Phase 6
  // security review), so a name that holds any kind of entry is looked at first with lstat, which does not follow links.
  if (nameTaken(folder, name)) return false;
  let fd: number;
  try {
    fd = openSync(target, 'wx', 0o644);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw failed(name, error);
  }
  try {
    writeAll(fd, written(data));
    closeSync(fd);
  } catch (error) {
    try {
      closeSync(fd);
    } catch {
      // already closed
    }
    try {
      unlinkSync(target);
    } catch {
      // nothing more can be done
    }
    throw failed(name, error);
  }
  return true;
}

/** The first of `<base>.<extension>`, `<base>_2.<extension>`, … that does not exist, created with the content. Returns its name. */
export function createNumberedFile(folder: string, base: string, extension: string, data: Uint8Array | string): string {
  for (let n = 1; ; n++) {
    const name = n <= 1 ? `${base}.${extension}` : `${base}_${n}.${extension}`;
    if (createNewFile(folder, name, data)) return name;
  }
}

/** True when anything (a file, a folder, a symbolic link of any kind) has this name. */
export function nameTaken(folder: string, name: string): boolean {
  try {
    lstatSync(path.join(folder, name));
    return true;
  } catch {
    return false;
  }
}

/** Replaces an existing file (the caller has checked it is a setup file of the same format) with the content, atomically. */
export function replaceFile(target: string, data: Uint8Array | string): void {
  const temporary = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${Date.now()}.tmp`);
  let fd: number;
  try {
    fd = openSync(temporary, 'wx', 0o644);
  } catch (error) {
    throw failed(path.basename(target), error);
  }
  try {
    writeAll(fd, written(data));
    closeSync(fd);
    renameSync(temporary, target);
  } catch (error) {
    try {
      closeSync(fd);
    } catch {
      // already closed
    }
    try {
      unlinkSync(temporary);
    } catch {
      // nothing more can be done
    }
    throw failed(path.basename(target), error);
  }
}
