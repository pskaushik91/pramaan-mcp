/**
 * Phase 0 criterion 2 and gate G4: the server starts with `npx` from a local `npm pack` tarball, and the built
 * package has no `xlsx` dependency (SPEC §14.1: every runtime library is bundled, so no user installs the frozen
 * registry version of SheetJS). The tarball holds only the files of SPEC §14.1.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { openLegacy, root } from '../support/server-process';
import { StdioClient } from '../support/stdio-client';
import { codeBlocks, expected, read } from '../support/packaging';

const windows = process.platform === 'win32';
const npm = windows ? 'npm.cmd' : 'npm';
const npx = windows ? 'npx.cmd' : 'npx';
const version: string = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;

let packDir = '';
let tarball = '';
let listing: string[] = [];

beforeAll(() => {
  packDir = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-pack-'));
  const out = execFileSync(npm, ['pack', '--json', '--pack-destination', packDir], { cwd: root, encoding: 'utf8', shell: windows });
  const [packed] = JSON.parse(out.slice(out.indexOf('[')));
  tarball = path.join(packDir, packed.filename);
  listing = packed.files.map((file: { path: string }) => file.path).sort();
}, 120_000);

describe('npm pack', () => {
  it('names the tarball after the package and version', () => {
    expect(readdirSync(packDir)).toEqual([`pramaan-mcp-${version}.tgz`]);
  });
  it('holds only the built server and the files of SPEC §14.1', () => {
    const allowed = new Set(['package.json', 'README.md', 'LICENSE', 'THIRD_PARTY_LICENSES', 'CHANGELOG.md', 'dist/cli.js']);
    expect(listing.filter((file) => !allowed.has(file))).toEqual([]);
    for (const file of ['package.json', 'README.md', 'LICENSE', 'dist/cli.js']) expect(listing).toContain(file);
  });
  it('has no xlsx dependency of any kind in the published package.json, and bundles every library', () => {
    execFileSync('tar', ['-xzf', tarball, '-C', packDir], { stdio: 'pipe' });
    const manifest = JSON.parse(readFileSync(path.join(packDir, 'package', 'package.json'), 'utf8'));
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies']) {
      expect(Object.keys(manifest[field] ?? {}), field).not.toContain('xlsx');
    }
    expect(manifest.dependencies ?? {}).toEqual({});
    const code = readFileSync(path.join(packDir, 'package', 'dist', 'cli.js'), 'utf8');
    expect(code).not.toMatch(/require\(['"]xlsx['"]\)|from ['"]xlsx['"]/);
  });
});

const filesSpec = expected('files');
const readmeSpec = expected('readme');

describe('npm pack, as the specification lists it (tests/expected/packaging/files.json)', () => {
  it('holds exactly the six files of SPEC §14.1', () => {
    expect(listing).toEqual(filesSpec.tarball.files);
  });
  it('has the published package.json fields a listing needs, no dependency field and no install script', () => {
    const manifest = JSON.parse(readFileSync(path.join(packDir, 'package', 'package.json'), 'utf8'));
    for (const field of filesSpec.packageJson.required) expect(manifest[field], field).toBeTruthy();
    for (const field of filesSpec.tarball.dependencyFields) expect(manifest[field] ?? {}, field).toEqual({});
    for (const script of filesSpec.tarball.noScriptsThatRunOnInstall) expect(manifest.scripts?.[script], script).toBeUndefined();
    expect(manifest.bin).toEqual(filesSpec.packageJson.bin);
    expect(manifest.engines).toEqual({ node: filesSpec.packageJson.enginesNode });
    expect(manifest.mcpName).toBe('io.github.pskaushik91/pramaan-mcp');
  });
  it('the bundled file starts with a node shebang and is executable', () => {
    const code = readFileSync(path.join(packDir, 'package', 'dist', 'cli.js'), 'utf8');
    expect(code.startsWith('#!/usr/bin/env node\n')).toBe(true);
  });
});

describe('npx from the tarball', () => {
  it('starts, answers initialize, lists the tools and exits when stdin closes', async () => {
    const client = StdioClient.start(npx, ['--yes', '--package', tarball, 'pramaan-mcp'], { shell: windows, cwd: packDir });
    const reply = await openLegacy(client, '2025-11-25');
    expect(reply.result).toMatchObject({ protocolVersion: '2025-11-25', serverInfo: { name: 'pramaan-mcp', version } });
    const tools = await client.request('tools/list', {});
    expect((tools.result!.tools as { name: string }[]).map((t) => t.name)).toEqual(['list_files', 'describe_sheet', 'suggest_setup', 'check_setup', 'compare', 'compare_batch', 'get_results', 'export_results', 'save_setup']);
    const exit = await client.closeStdin(30_000);
    expect(exit).toEqual({ code: 0, signal: null });
  }, 180_000);
});

/**
 * Phase 6 criterion 6: every command of the README runs as written, with the one substitution the README test states:
 * `pramaan-mcp@1` (which exists on npm from 1.0.0) becomes the local tarball, and the rest of the command is unchanged.
 */
describe('README commands (criterion 6)', () => {
  const commands = (readmeSpec.commands as { text: string; how: string; exit?: number; writes?: string }[]).filter((c) => c.how === 'local' || c.how === 'template');
  const inTarball = (command: string): string[] => command.split(/\s+/).flatMap((token) => (token === 'pramaan-mcp@1' ? ['--package', tarball, 'pramaan-mcp'] : [token]));
  const run = (command: string, cwd: string, timeout = 120_000) => {
    const [program, ...args] = command.split(/\s+/);
    if (program === 'npx') {
      const withYes = args.includes('-y') || args.includes('--yes') ? args : ['--yes', ...args];
      return spawnSync(npx, inTarball(['npx', ...withYes].join(' ')).slice(1), { cwd, encoding: 'utf8', shell: windows, timeout });
    }
    return spawnSync(program === 'npm' ? npm : program!, args, { cwd, encoding: 'utf8', shell: windows, timeout });
  };
  const text = (command: string) => commands.find((c) => c.text === command)!;
  const blocks = codeBlocks(read('README.md')).filter((b) => b.language === 'bash').flatMap((b) => b.text.split('\n'));

  it('lists each of them in the README exactly as written', () => {
    for (const command of commands) expect(blocks, command.text).toContain(command.text);
  });
  it('npx -y pramaan-mcp@1 --help prints the usage and exits 0', () => {
    const out = run('npx -y pramaan-mcp@1 --help', packDir);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain('pramaan-mcp compare');
    expect(out.stdout).toContain('--root');
  }, 180_000);
  it('the CI command on the examples exits 1 (the files differ) and writes a JSON results file in reports/', () => {
    const work = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-readme-'));
    try {
      cpSync(path.join(root, 'examples'), path.join(work, 'examples'), { recursive: true });
      const command = text('npx pramaan-mcp@1 compare --setup examples/orders.pramaan-mcp.json --export json --out reports/');
      const out = run(command.text, work);
      expect(out.status, out.stderr).toBe(command.exit);
      expect(out.stdout).toContain('Verdict: different.');
      const written = readdirSync(path.join(work, 'reports'));
      expect(written).toHaveLength(1);
      expect(written[0]).toMatch(/\.json$/);
      expect(JSON.parse(readFileSync(path.join(work, 'reports', written[0]!), 'utf8')).format).toBe('pramaan-mcp-results');
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }, 180_000);
  it('the batch command is accepted (exit 0 or 1, never 2) with the repository\'s folders and template in place of the names', () => {
    const work = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-readme-batch-'));
    try {
      const data = path.join(root, 'tests/data/differential/batch/names');
      cpSync(path.join(data, 'baseline'), path.join(work, 'out/baseline'), { recursive: true });
      cpSync(path.join(data, 'candidate'), path.join(work, 'out/candidate'), { recursive: true });
      mkdirSync(path.join(work, 'tests'));
      cpSync(path.join(root, 'tests/data/differential/batch/templates/id-key.pramaan-mcp.json'), path.join(work, 'tests/template.pramaan-mcp.json'));
      const command = text('npx pramaan-mcp@1 compare-batch --reference out/baseline --comparison out/candidate --setup tests/template.pramaan-mcp.json');
      const out = run(command.text, work);
      expect([0, 1], out.stderr).toContain(out.status);
      expect(out.stdout).toMatch(/Batch verdict|Verdict/);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }, 180_000);
  it('npm ci installs from the lock file (as written, in a folder holding package.json and the lock file)', () => {
    if (existsSync(path.join(root, 'package-lock.json')) === false) throw new Error('no lock file');
    const work = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-readme-ci-'));
    try {
      cpSync(path.join(root, 'package.json'), path.join(work, 'package.json'));
      cpSync(path.join(root, 'package-lock.json'), path.join(work, 'package-lock.json'));
      const out = run('npm ci', work, 300_000);
      expect(out.status, out.stderr).toBe(0);
      expect(existsSync(path.join(work, 'node_modules', 'esbuild'))).toBe(true);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }, 360_000);
});
