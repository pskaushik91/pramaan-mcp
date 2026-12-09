/**
 * `npm run check:engine-deps` (SPEC §2.2): fails when the versions of SheetJS, ExcelJS and Zod differ from
 * vendor/pramaan/package-lock.json, or when SheetJS does not come from cdn.sheetjs.com.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkEngineDeps } from '../../scripts/check-engine-deps.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const SHEETJS = 'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz';
const registry = (name: string, version: string) => `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;

interface Lock {
  lockfileVersion: number;
  packages: Record<string, { version?: string; resolved?: string }>;
}
function lock(entries: Record<string, { version: string; resolved: string }>): Lock {
  return { lockfileVersion: 3, packages: { '': {}, ...Object.fromEntries(Object.entries(entries).map(([name, entry]) => [`node_modules/${name}`, entry])) } };
}
const vendor = lock({
  xlsx: { version: '0.20.3', resolved: SHEETJS },
  exceljs: { version: '4.4.0', resolved: registry('exceljs', '4.4.0') },
  zod: { version: '4.6.5', resolved: registry('zod', '4.6.5') },
});
const same = structuredClone(vendor);

describe('checkEngineDeps', () => {
  it('passes when the three libraries match', () => {
    expect(checkEngineDeps(same, vendor)).toEqual({ ok: true, problems: [] });
  });
  it.each([
    ['zod', '4.6.4'],
    ['exceljs', '4.3.0'],
    ['xlsx', '0.20.2'],
  ])('fails when %s is at version %s', (name, version) => {
    const ours = structuredClone(same);
    ours.packages[`node_modules/${name}`]!.version = version;
    const result = checkEngineDeps(ours, vendor);
    expect(result.ok).toBe(false);
    expect(result.problems.join('\n')).toContain(name);
    expect(result.problems.join('\n')).toContain(version);
  });
  it('fails when SheetJS comes from the npm registry', () => {
    const ours = structuredClone(same);
    ours.packages['node_modules/xlsx']!.resolved = registry('xlsx', '0.20.3');
    const result = checkEngineDeps(ours, vendor);
    expect(result.ok).toBe(false);
    expect(result.problems.join('\n')).toMatch(/xlsx.*cdn\.sheetjs\.com/s);
  });
  it('fails when a library is missing from this repository', () => {
    const ours = structuredClone(same);
    delete ours.packages['node_modules/zod'];
    const result = checkEngineDeps(ours, vendor);
    expect(result.ok).toBe(false);
    expect(result.problems.join('\n')).toContain('zod');
  });
  it('checks a copy of a library installed below another package too', () => {
    const ours = structuredClone(same);
    ours.packages['node_modules/some-dependency/node_modules/zod'] = { version: '3.25.0', resolved: registry('zod', '3.25.0') };
    const result = checkEngineDeps(ours, vendor);
    expect(result.ok).toBe(false);
    expect(result.problems.join('\n')).toContain('some-dependency/node_modules/zod');
  });
});

describe('npm run check:engine-deps', () => {
  it('passes on this repository', () => {
    const out = execFileSync(process.execPath, ['scripts/check-engine-deps.mjs'], { cwd: root, encoding: 'utf8' });
    expect(out).toMatch(/engine dependencies match/i);
  });
  it('exits 1 against a Pramaan lock file with other versions', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'engine-deps-'));
    const other = structuredClone(vendor);
    other.packages['node_modules/zod']!.version = '4.0.0';
    const file = path.join(dir, 'package-lock.json');
    writeFileSync(file, JSON.stringify(other));
    const result = spawnSync(process.execPath, ['scripts/check-engine-deps.mjs', '--vendor-lock', file], { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('zod');
  });
});
