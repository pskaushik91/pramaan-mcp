// scan:secrets (SPEC §18.4 Phase 0, criterion 5): patterns for cloud, GitHub, npm and API keys, private keys,
// tokens and passwords, and sensitive file names, over the tracked files and every commit of the repository's
// history (the submodule is Pramaan's own repository and was scanned there). Findings never print the secret.
// Exit code 1 when anything is found.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RULES = [
  ['AWS access key id', /\b(AKIA|ASIA|AGPA|AIDA|AROA|ANPA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['GitHub fine-grained token', /\bgithub_pat_[A-Za-z0-9_]{22,}\b/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abprs]-[0-9A-Za-z-]{10,}\b/],
  ['Anthropic or OpenAI key', /\bsk-(ant-)?[A-Za-z0-9_-]{20,}\b/],
  ['private key block', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY(?: BLOCK)?-----/],
  ['secret assigned in code or settings', /\b(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|auth[_-]?token)\b["']?\s*[:=]\s*["'][^"'\s$<{][^"'\s]{7,}["']/i],
  ['npm auth line', /_authToken\s*=\s*\S{8,}/],
];

const SENSITIVE_NAMES = [
  /(^|\/)\.env(\.(?!example$|sample$|template$)[^/]*)?$/,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/,
  /\.(pem|p12|pfx|jks|keystore)$/,
  /(^|\/)credentials(\.json)?$/,
  /(^|\/)\.npmrc$/,
  /(^|\/)\.netrc$/,
  /(^|\/)secrets?\.(json|ya?ml|toml)$/,
];

/** @returns {{ rule: string, line: number }[]} one finding per line and rule; the matched text is never returned. */
export function scanText(text) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, index) => {
    for (const [rule, pattern] of RULES) if (pattern.test(line)) findings.push({ rule, line: index + 1 });
  });
  return findings;
}

/** @returns {string | null} why a file name is sensitive, or null. */
export function scanFileName(name) {
  const normal = name.replaceAll('\\', '/');
  return SENSITIVE_NAMES.some((pattern) => pattern.test(normal)) ? 'sensitive file name' : null;
}

function git(repo, args, options = {}) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 512, ...options });
}

export function scanRepository(repo) {
  const findings = [];
  const add = (where, what) => findings.push(`${where}: ${what}`);
  // Tracked files in the working tree (submodule contents are not listed by ls-files).
  const files = git(repo, ['ls-files', '-z']).split('\0').filter(Boolean);
  for (const file of files) {
    const reason = scanFileName(file);
    if (reason) add(file, reason);
    let text;
    try {
      text = readFileSync(path.join(repo, file), 'utf8');
    } catch {
      continue; // a submodule path, or a file removed in the working tree
    }
    for (const found of scanText(text)) add(`${file}:${found.line}`, found.rule);
  }
  // Every file name and every added line, in every commit of every branch.
  const history = git(repo, ['log', '--all', '--no-color', '--format=commit %H', '--name-only', '--no-renames']);
  let commit = '';
  for (const line of history.split('\n')) {
    if (line.startsWith('commit ')) commit = line.slice(7, 14);
    else if (line && scanFileName(line)) add(`history ${commit} ${line}`, 'sensitive file name');
  }
  const patches = git(repo, ['log', '--all', '--no-color', '--format=commit %H', '-p', '--no-renames', '--diff-filter=AM', '--unified=0']);
  let file = '';
  let lineNo = 0;
  for (const line of patches.split('\n')) {
    if (line.startsWith('commit ')) commit = line.slice(7, 14);
    else if (line.startsWith('+++ ')) file = line.slice(6);
    else if (line.startsWith('@@')) lineNo = Number(/\+(\d+)/.exec(line)?.[1] ?? 0) - 1;
    else if (line.startsWith('+')) {
      lineNo += 1;
      for (const found of scanText(line.slice(1))) add(`history ${commit} ${file}:${lineNo}`, found.rule);
    }
  }
  return [...new Set(findings)];
}

function main(argv) {
  const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const repo = argv.includes('--repo') ? path.resolve(argv[argv.indexOf('--repo') + 1]) : here;
  const findings = scanRepository(repo);
  if (findings.length > 0) {
    console.error(`scan:secrets found ${findings.length} possible secret(s) (values are not printed):\n${findings.map((f) => `  - ${f}`).join('\n')}`);
    process.exit(1);
  }
  console.log('scan:secrets: clean (tracked files and the whole git history).');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
