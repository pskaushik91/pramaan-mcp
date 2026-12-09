/**
 * Finding a file by name inside a folder. File and folder names are compared after Unicode NFC normalisation, as
 * Pramaan requires (SPEC §11.1): a name typed as `Société.xlsx` finds the file whether the file system stores it
 * composed (NFC) or decomposed (NFD). Phase 1 adds the allowed-folders checks to this module.
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';

/** The path of `name` in `folder`: the exact name when it exists, else the entry whose NFC form equals the NFC form of `name`. */
export function resolveName(folder: string, name: string): string {
  const wanted = name.normalize('NFC');
  try {
    const entries = readdirSync(folder);
    if (entries.includes(name)) return path.join(folder, name);
    const found = entries.find((entry) => entry.normalize('NFC') === wanted);
    if (found !== undefined) return path.join(folder, found);
  } catch {
    // The folder cannot be listed: fall through to the plain path, which then fails to read in the usual way.
  }
  return path.join(folder, name);
}
