/**
 * A setup file names its files relative to its own folder (SPEC §5.1), and Pramaan's test setups sit in `setups/` while
 * their files are one level up. So the tests copy `test-data/` (2 MB) to a temporary folder and put each setup beside the files.
 */
import { cpSync, existsSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { testDataFolder } from './conformance';

export function copyScenarioFolder(): string {
  const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-scenarios-')));
  cpSync(testDataFolder, work, { recursive: true });
  return work;
}

/** The path of run `run`'s setup, copied next to the data files of the folder `work`. */
export function setupFileOf(work: string, run: string): string {
  const inSetups = path.join(work, 'setups', `${run}.pramaan.json`);
  const source = existsSync(inSetups) ? inSetups : path.join(work, `${run}.pramaan.json`);
  const beside = path.join(work, `run-${run}.pramaan.json`);
  cpSync(source, beside);
  return beside;
}
