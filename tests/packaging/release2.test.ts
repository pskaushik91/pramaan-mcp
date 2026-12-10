/**
 * Phase 8 criterion 5 (SPEC §18.4): Parquet and the other Release 2 formats add no native code to the bundle. The built
 * `dist/cli.js` holds no `.node` file name, no `.wasm` file name, no use of WebAssembly and no `process.dlopen`
 * (tests/expected/formats/release2/release2-misc.json); the four libraries added for Release 2 are development dependencies, bundled
 * into the one file, and the published package still has no dependencies (the tarball itself is checked by npx.test.ts).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from '../support/tools';

const misc = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/release2/release2-misc.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const bundle = readFileSync(path.join(root, 'dist/cli.js'), 'utf8');

describe('the bundle has no native code', () => {
  it.each(misc.bundleForbidden as string[])('has no match for %s', (pattern) => {
    expect(bundle.match(new RegExp(pattern))?.[0] ?? null).toBeNull();
  });

  it('holds the Parquet, YAML and XML readers (so the checks above look at them)', () => {
    expect(bundle).toContain('is not a Parquet file, or it is damaged');
    expect(bundle).toContain('is not valid YAML at');
    expect(bundle).toContain('declares an entity at');
  });
});

describe('the libraries of Release 2 are bundled, not installed', () => {
  it.each(['hyparquet', 'hyparquet-compressors', 'fzstd', 'yaml'])('%s is a development dependency only', (name) => {
    expect(Object.keys(manifest.dependencies ?? {})).not.toContain(name);
    expect(Object.keys(manifest.devDependencies ?? {})).toContain(name);
  });

  it('the package files are the bundle and its documents, nothing else', () => {
    expect(manifest.files.filter((file: string) => /\.(node|wasm)$/.test(file))).toEqual([]);
    expect(manifest.dependencies ?? {}).toEqual({});
  });
});
