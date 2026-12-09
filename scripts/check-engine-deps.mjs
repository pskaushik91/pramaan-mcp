// check:engine-deps (SPEC §2.2): the runtime libraries of Pramaan's engine are installed here at the same versions
// that vendor/pramaan/package-lock.json pins, and SheetJS comes from the cdn.sheetjs.com tarball, never from the
// npm registry (Pramaan's rule). Exit code 1 when anything differs.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ENGINE_LIBRARIES = ['xlsx', 'exceljs', 'zod'];
const SHEETJS_HOST = 'https://cdn.sheetjs.com/';

/** Every lock entry of a library: by path (`…/node_modules/<name>`) or, for an npm alias, by its `name`. */
function entriesOf(lock, name) {
  return Object.entries(lock.packages ?? {}).filter(
    ([key, entry]) => key !== '' && (key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`) || entry.name === name),
  );
}

/** @returns {{ ok: boolean, problems: string[] }} */
export function checkEngineDeps(ours, vendor) {
  const problems = [];
  for (const name of ENGINE_LIBRARIES) {
    const wanted = vendor.packages?.[`node_modules/${name}`];
    if (!wanted) {
      problems.push(`${name}: not in Pramaan's package-lock.json, so there is nothing to compare with`);
      continue;
    }
    const found = entriesOf(ours, name);
    if (found.length === 0) problems.push(`${name}: missing from package-lock.json (Pramaan has ${wanted.version})`);
    for (const [key, entry] of found) {
      if (entry.version !== wanted.version) {
        problems.push(`${name}: ${key} is ${entry.version}, Pramaan's package-lock.json has ${wanted.version}`);
      }
      if (name === 'xlsx' && !String(entry.resolved ?? '').startsWith(SHEETJS_HOST)) {
        problems.push(`xlsx: ${key} must come from ${SHEETJS_HOST} (never the npm registry), but resolves to ${entry.resolved ?? 'nothing'}`);
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function main(argv) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
  const vendorLock = option('--vendor-lock', path.join(root, 'vendor/pramaan/package-lock.json'));
  const ourLock = option('--lock', path.join(root, 'package-lock.json'));
  let vendor;
  try {
    vendor = readJson(vendorLock);
  } catch (error) {
    console.error(`check:engine-deps: cannot read ${vendorLock}: ${error.message}\nIs the submodule checked out? Run: git submodule update --init`);
    process.exit(1);
  }
  const result = checkEngineDeps(readJson(ourLock), vendor);
  if (!result.ok) {
    console.error(`check:engine-deps failed:\n${result.problems.map((problem) => `  - ${problem}`).join('\n')}`);
    process.exit(1);
  }
  const versions = ENGINE_LIBRARIES.map((name) => `${name} ${vendor.packages[`node_modules/${name}`].version}`).join(', ');
  console.log(`check:engine-deps: engine dependencies match Pramaan's package-lock.json (${versions}).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
