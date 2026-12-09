/**
 * Phase 0 criterion 2 and gate G4: the server starts with `npx` from a local `npm pack` tarball, and the built
 * package has no `xlsx` dependency (SPEC §14.1: every runtime library is bundled, so no user installs the frozen
 * registry version of SheetJS). The tarball holds only the files of SPEC §14.1.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { openLegacy, root } from '../support/server-process';
import { StdioClient } from '../support/stdio-client';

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
