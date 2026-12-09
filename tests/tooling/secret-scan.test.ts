/**
 * The secret scan (SPEC §18.4 Phase 0, criterion 5): patterns for cloud, GitHub, npm and API keys, private keys,
 * tokens and passwords, and sensitive file names, over the working tree and the whole git history.
 * Fake secrets are assembled at run time so this file stays clean for the scan itself.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanFileName, scanText } from '../../scripts/secret-scan.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const alnum = (n: number) => 'aB3dE5gH7jK9mN1pQ3rS5tU7vW9xY1zA2cD4'.repeat(3).slice(0, n);

const secrets: [string, string][] = [
  ['an AWS access key id', 'AK' + 'IA' + 'ABCDEFGHIJKLMNOP'],
  ['a GitHub token', 'gh' + 'p_' + alnum(36)],
  ['a GitHub fine-grained token', 'github' + '_pat_' + alnum(40)],
  ['an npm token', 'npm' + '_' + alnum(36)],
  ['a Google API key', 'AI' + 'za' + alnum(35)],
  ['a Slack token', 'xo' + 'xb-' + '1234567890-abcdefghij'],
  ['an Anthropic key', 'sk' + '-ant-' + alnum(40)],
  ['a private key block', '-----BEGIN ' + 'RSA PRIVATE KEY-----'],
  ['a password assignment', 'pass' + 'word = "' + 'hunter2hunter2' + '"'],
  ['an API key assignment', 'api_' + 'key: \'' + alnum(24) + '\''],
];

describe('scanText', () => {
  it.each(secrets)('finds %s', (_, text) => {
    expect(scanText(`line one\nconst x = ${text};\nline three\n`, 'src/x.ts')).toEqual([expect.objectContaining({ line: 2 })]);
  });
  it('is quiet on ordinary text, hashes and the words password and token', () => {
    const text = ['Set a password in the settings.', 'commit af37c9f815559ec50b9fa4aa91dfcdc1df1246f6', 'The token count is shown.', 'const key = row.key;'].join('\n');
    expect(scanText(text, 'README.md')).toEqual([]);
  });
});

describe('scanFileName', () => {
  it.each(['.env', '.env.local', 'id_rsa', 'server.pem', 'cert.p12', 'credentials.json', 'dir/.npmrc'])('flags %s', (name) => {
    expect(scanFileName(name)).not.toBeNull();
  });
  it.each(['.env.example', 'README.md', 'src/environment.ts', 'package.json'])('allows %s', (name) => {
    expect(scanFileName(name)).toBeNull();
  });
});

describe('npm run scan:secrets', () => {
  function repoWith(files: Record<string, string>, extraCommit?: Record<string, string>) {
    const dir = mkdtempSync(path.join(tmpdir(), 'secret-scan-'));
    const git = (...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' });
    git('init', '-q');
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
    git('add', '-A');
    git('commit', '-q', '-m', 'one');
    if (extraCommit) {
      for (const [name, text] of Object.entries(extraCommit)) writeFileSync(path.join(dir, name), text);
      git('add', '-A');
      git('commit', '-q', '-m', 'two');
    }
    return dir;
  }
  const run = (dir: string) => spawnSync(process.execPath, [path.join(root, 'scripts/secret-scan.mjs'), '--repo', dir], { encoding: 'utf8' });

  it('exits 0 on a clean repository', () => {
    expect(run(repoWith({ 'a.txt': 'nothing here\n' })).status).toBe(0);
  });
  it('exits 1 on a secret in the working tree', () => {
    const result = run(repoWith({ 'a.txt': `x = ${secrets[1]![1]}\n` }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('a.txt');
  });
  it('exits 1 on a secret that was committed and later removed', () => {
    const dir = repoWith({ 'a.txt': `x = ${secrets[0]![1]}\n` }, { 'a.txt': 'clean now\n' });
    expect(run(dir).status).toBe(1);
  });
  it('exits 1 on a sensitive file name', () => {
    expect(run(repoWith({ '.env': 'A=1\n' })).status).toBe(1);
  });
  it('exits 0 on this repository', () => {
    const result = run(root);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });
});
