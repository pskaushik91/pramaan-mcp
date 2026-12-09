/**
 * The build must not rewrite `dist/cli.js` when the output has not changed. Found in CI: the packaging suite's
 * `npm pack` runs the build (`prepack`) while the protocol suite, in another worker, starts the server from the same
 * file; a half-written file gave "SyntaxError: Unexpected end of input" and the server died.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const build = () => execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { cwd: root, stdio: 'pipe' });

describe('scripts/build.mjs', () => {
  it('leaves dist/cli.js and THIRD_PARTY_LICENSES untouched when nothing changed', () => {
    build();
    const files = ['dist/cli.js', 'THIRD_PARTY_LICENSES'].map((file) => path.join(root, file));
    const before = files.map((file) => ({ mtimeMs: statSync(file).mtimeMs, ino: statSync(file).ino, text: readFileSync(file, 'utf8') }));
    build();
    const after = files.map((file) => ({ mtimeMs: statSync(file).mtimeMs, ino: statSync(file).ino, text: readFileSync(file, 'utf8') }));
    expect(after).toEqual(before);
  });
});
