// Prints the CHANGELOG.md entry of a version (the text under its `## <version>` heading, up to the next `## ` heading),
// for the notes of the GitHub release. Usage: node scripts/changelog-entry.mjs <version> [--root <folder>]
// Exit 1 when the version has no entry.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const rootOption = argv.indexOf('--root');
const root = rootOption >= 0 ? path.resolve(argv[rootOption + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = argv.find((arg, index) => !arg.startsWith('--') && argv[index - 1] !== '--root');
if (version === undefined) {
  console.error('Usage: node scripts/changelog-entry.mjs <version>');
  process.exit(1);
}
const lines = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').split(/\r?\n/);
const start = lines.findIndex((line) => line.trim() === `## ${version}` || line.startsWith(`## ${version} `));
if (start < 0) {
  console.error(`CHANGELOG.md has no entry for ${version}.`);
  process.exit(1);
}
let end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
if (end < 0) end = lines.length;
process.stdout.write(`${lines.slice(start + 1, end).join('\n').trim()}\n`);
