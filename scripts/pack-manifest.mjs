// prepack / postpack: the published package.json lists no dependencies at all (SPEC §14.1: every runtime library is
// bundled, and no `xlsx` appears anywhere in it). The repository's package.json keeps the libraries as
// devDependencies for the build; `npm pack` and `npm publish` see the manifest without them, and postpack restores it.
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = path.join(root, 'package.json');
const backup = path.join(root, 'package.json.pack-backup');
const mode = process.argv[2];

// Other processes (a test that starts `node dist/cli.js`, an editor) may read package.json while a pack is under way,
// and a plain write truncates the file first. The manifest is therefore replaced in one step: written beside it, then
// renamed over it, so a reader sees the old file or the new one, never half of one.
function replaceManifest(from) {
  const temporary = `${manifest}.tmp-${process.pid}`;
  copyFileSync(from, temporary);
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(temporary, manifest);
      return;
    } catch (error) {
      if (attempt >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error; // Windows: briefly held open
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

if (mode === 'prepack') {
  if (existsSync(backup)) replaceManifest(backup); // a previous pack was interrupted
  copyFileSync(manifest, backup);
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  delete pkg.devDependencies;
  const stripped = `${manifest}.stripped-${process.pid}`;
  writeFileSync(stripped, `${JSON.stringify(pkg, null, 2)}\n`);
  replaceManifest(stripped);
  rmSync(stripped);
} else if (mode === 'postpack') {
  if (existsSync(backup)) {
    replaceManifest(backup);
    rmSync(backup);
  }
} else {
  console.error('usage: pack-manifest.mjs prepack|postpack');
  process.exit(2);
}
