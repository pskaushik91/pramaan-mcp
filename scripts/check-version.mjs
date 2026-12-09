// Release gate (SPEC §14.8): the tag, package.json, server.json, mcpb/manifest.json, the plugin and the Dockerfile name
// the same version, and CHANGELOG.md has an entry for it. Usage: node scripts/check-version.mjs [v<version>] [--root <folder>]
// Exit 0 when all agree, 1 when anything differs (each difference is named on stderr). It never edits a file.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCarriers } from './version-carriers.mjs';

const argv = process.argv.slice(2);
const rootOption = argv.indexOf('--root');
const root = rootOption >= 0 ? path.resolve(argv[rootOption + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tag = argv.find((arg, index) => !arg.startsWith('--') && argv[index - 1] !== '--root');

const carriers = readCarriers(root);
const wanted = carriers[0].found;
const problems = [];
if (wanted === undefined) problems.push('package.json has no version.');
if (tag !== undefined && wanted !== undefined && tag !== `v${wanted}`) problems.push(`The tag is ${tag}, but package.json says version ${wanted}: the tag must be v${wanted}.`);
for (const { file, label, found } of carriers.slice(1)) {
  if (found !== wanted) problems.push(`${file} (${label}) says ${found === undefined ? 'nothing' : found}, package.json says ${wanted}.`);
}
if (wanted !== undefined) {
  let changelog = '';
  try {
    changelog = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  } catch {
    // reported below
  }
  if (!changelog.split(/\r?\n/).some((line) => line.trim() === `## ${wanted}` || line.startsWith(`## ${wanted} `))) {
    problems.push(`CHANGELOG.md has no entry headed "## ${wanted}".`);
  }
}
if (problems.length > 0) {
  console.error(`check-version failed:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
  process.exit(1);
}
console.log(`check-version: ${wanted} in ${carriers.length} places${tag ? ` and the tag ${tag}` : ''}, with a CHANGELOG entry.`);
