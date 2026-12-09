/** Helpers of the Phase 4 suites that write files: temporary copies of the data, folder snapshots and a clock that stands still. */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import { differentialFolder } from './session';

/** A new empty temporary folder (real path). */
export function tempFolder(label = 'writes'): string {
  return realpathSync.native(mkdtempSync(path.join(tmpdir(), `pramaan-mcp-${label}-`)));
}

/** A temporary copy of tests/data/differential: `candidate/` and `baseline/`. */
export function copyOfDifferential(): string {
  const dir = tempFolder('differential');
  cpSync(differentialFolder, dir, { recursive: true });
  return dir;
}

export function write(dir: string, name: string, text: string): string {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

/** Every file under `dir` with its bytes, by relative path (folders are not listed), to compare before and after a call. */
export function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (current: string) => {
    for (const entry of readdirSync(current)) {
      const full = path.join(current, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) visit(full);
      else out[path.relative(dir, full).split(path.sep).join('/')] = readFileSync(full).toString('base64');
    }
  };
  visit(dir);
  return out;
}

/** The names under `dir` (recursively) that are not in `before`. */
export function added(before: Record<string, string>, dir: string): string[] {
  return Object.keys(snapshot(dir)).filter((name) => !(name in before)).sort();
}

/** Runs `body` with the clock stopped at the local time `at` (year, month 1-12, day, hours, minutes); the clock runs again afterwards. */
export async function atTime<T>(at: { year: number; month: number; day: number; hours: number; minutes: number }, body: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(at.year, at.month - 1, at.day, at.hours, at.minutes));
  try {
    return await body();
  } finally {
    vi.useRealTimers();
  }
}

export const ORDERS_SETUP = { comparison: { file: 'candidate/orders.csv' }, reference: { file: 'baseline/orders.csv' }, keyPairs: ['order_id'], excludeColumns: ['generated_at'] };
