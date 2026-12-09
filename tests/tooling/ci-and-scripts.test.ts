/**
 * The platform and time zone matrix of SPEC §13 (Platforms and time zones) and G2: CI runs on macOS, Windows and
 * Linux, on Node 22 and 24, and every suite under TZ=Asia/Kolkata and TZ=UTC.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const ci = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');

describe('package.json', () => {
  it('names the package and its command, and needs Node 22 or later', () => {
    expect(pkg.name).toBe('pramaan-mcp');
    expect(pkg.bin).toEqual({ 'pramaan-mcp': 'dist/cli.js' });
    expect(pkg.engines.node).toBe('>=22');
    expect(pkg.license).toBe('MIT');
  });
  it('has the scripts of the common gates', () => {
    for (const script of ['typecheck', 'lint', 'test', 'test:no-network', 'check:engine-deps', 'scan:secrets', 'build']) expect(pkg.scripts[script], script).toBeTruthy();
  });
  it('runs the tests under both time zones', () => {
    expect(pkg.scripts.test).toContain('TZ=Asia/Kolkata');
    expect(pkg.scripts.test).toContain('TZ=UTC');
  });
});

describe('.github/workflows/ci.yml', () => {
  it.each(['ubuntu-latest', 'macos-latest', 'windows-latest'])('runs on %s', (os) => {
    expect(ci).toContain(os);
  });
  it.each(['22', '24'])('runs on Node %s', (node) => {
    expect(ci).toMatch(new RegExp(`node:\\s*\\[[^\\]]*\\b${node}\\b`));
  });
  it('checks out the submodule and keeps line endings as they are', () => {
    expect(ci).toMatch(/submodules:\s*(true|recursive)/);
    expect(ci).toContain('core.autocrlf false');
  });
  it.each(['npm run typecheck', 'npm run lint', 'npm run check:engine-deps', 'npm test', 'npm run test:no-network', 'npm run scan:secrets'])('runs %s', (command) => {
    expect(ci).toContain(command);
  });
});
