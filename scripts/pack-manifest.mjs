// prepack / postpack: the published package.json lists no dependencies at all (SPEC §14.1: every runtime library is
// bundled, and no `xlsx` appears anywhere in it). The repository's package.json keeps the libraries as
// devDependencies for the build; `npm pack` and `npm publish` see the manifest without them, and postpack restores it.
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = path.join(root, 'package.json');
const backup = path.join(root, 'package.json.pack-backup');
const mode = process.argv[2];

if (mode === 'prepack') {
  if (existsSync(backup)) copyFileSync(backup, manifest); // a previous pack was interrupted
  copyFileSync(manifest, backup);
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  delete pkg.devDependencies;
  writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`);
} else if (mode === 'postpack') {
  if (existsSync(backup)) {
    copyFileSync(backup, manifest);
    rmSync(backup);
  }
} else {
  console.error('usage: pack-manifest.mjs prepack|postpack');
  process.exit(2);
}
