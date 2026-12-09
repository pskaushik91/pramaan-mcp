/**
 * The `.mcpb` bundle for Claude Desktop (SPEC §14.3, §18.4 Phase 6 criterion 2): `mcpb validate` passes, `mcpb pack` makes a bundle
 * that holds exactly the files of tests/expected/packaging/manifests.json, and the unpacked bundle starts and answers the protocol.
 * `--root a b`, the form Claude Desktop passes a directory list in, gives the server two allowed folders.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expected, packageVersion, readJson, root, runValidator, walk } from '../support/packaging';
import { openLegacy } from '../support/server-process';
import { StdioClient } from '../support/stdio-client';

const spec = expected('manifests').mcpb;
const listing = expected('listing');
const manifest = readJson('mcpb/manifest.json');

let work: string;
let bundle: string;
let unpacked: string;

beforeAll(() => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-mcpb-')));
  const out = spawnSync(process.execPath, [path.join(root, 'scripts/make-mcpb.mjs'), path.join(work, 'out')], { encoding: 'utf8' });
  expect(out.status, out.stderr + out.stdout).toBe(0);
  bundle = path.join(work, 'out', spec.bundleFile);
  unpacked = path.join(work, 'unpacked');
  const unpack = runValidator('mcpb', ['unpack', bundle, unpacked]);
  expect(unpack.status, unpack.output).toBe(0);
}, 180_000);
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe('mcpb/manifest.json', () => {
  it('says what the specification says', () => {
    expect(manifest).toMatchObject({
      manifest_version: spec.manifestVersion,
      name: spec.name,
      display_name: spec.display_name,
      version: packageVersion,
      description: listing.oneLine,
      license: spec.license,
      author: spec.author,
      keywords: listing.keywords,
      server: { type: spec.serverType, entry_point: spec.entryPoint, mcp_config: { command: spec.command } },
      compatibility: { platforms: spec.platforms, runtimes: { node: spec.nodeRuntime } },
    });
  });
  it('asks for the allowed folders as a required list of directories', () => {
    expect(manifest.user_config.allowed_folders).toMatchObject(spec.userConfig.allowed_folders);
    expect(Object.keys(manifest.user_config)).toEqual(['allowed_folders']);
    for (const argument of spec.argsMustContain) expect(manifest.server.mcp_config.args).toContain(argument);
    expect(manifest.server.mcp_config.args[0]).toBe('${__dirname}/server/cli.js');
  });
  it('lists the nine tools of SPEC §7, in the order of Appendix A.3', () => {
    expect(manifest.tools.map((t: { name: string }) => t.name)).toEqual(spec.toolNames);
    for (const tool of manifest.tools) expect(tool.description.length).toBeGreaterThan(10);
  });
  it('is the same on macOS and Windows: no platform overrides, no native code', () => {
    expect(manifest.server.mcp_config.platform_overrides).toBeUndefined();
  });
});

describe('mcpb validate and mcpb pack', () => {
  it('validate passes on the staged bundle (manifest schema, icon, entry point)', () => {
    const stage = path.join(work, 'stage');
    runValidator('mcpb', ['--version']);
    mkdirSync(path.join(stage, 'server'), { recursive: true });
    writeFileSync(path.join(stage, 'manifest.json'), readFileSync(path.join(root, 'mcpb/manifest.json')));
    writeFileSync(path.join(stage, 'icon.png'), readFileSync(path.join(root, 'assets/icon-512.png')));
    writeFileSync(path.join(stage, 'server/cli.js'), readFileSync(path.join(root, 'dist/cli.js')));
    const result = runValidator('mcpb', ['validate', path.join(stage, 'manifest.json')]);
    expect(result.status, result.output).toBe(0);
    expect(result.output).toMatch(/passes/i);
  });
  it('validate fails on a manifest with an unknown platform', () => {
    const bad = { ...manifest, compatibility: { platforms: ['beos'] } };
    const file = path.join(work, 'bad-manifest.json');
    writeFileSync(file, JSON.stringify(bad));
    expect(runValidator('mcpb', ['validate', file]).status).not.toBe(0);
  });
  it('the bundle holds only the files it needs, and no node_modules', () => {
    const files = walk(unpacked).filter((f) => f.kind === 'file').map((f) => f.path).sort();
    expect(files).toEqual([...spec.bundleFiles].sort());
    expect(walk(unpacked).some((f) => f.path.includes('node_modules'))).toBe(!spec.bundleHasNoNodeModules);
    expect(walk(unpacked).every((f) => f.kind !== 'symlink')).toBe(true);
  });
  it('the manifest in the bundle is the repository manifest, and the server is dist/cli.js as built', () => {
    expect(readFileSync(path.join(unpacked, 'manifest.json'), 'utf8')).toBe(readFileSync(path.join(root, 'mcpb/manifest.json'), 'utf8'));
    expect(readFileSync(path.join(unpacked, 'server/cli.js'))).toEqual(readFileSync(path.join(root, 'dist/cli.js')));
    expect(readFileSync(path.join(unpacked, 'THIRD_PARTY_LICENSES'), 'utf8')).toBe(readFileSync(path.join(root, 'THIRD_PARTY_LICENSES'), 'utf8'));
  });
});

describe('the unpacked bundle starts', () => {
  const entry = () => path.join(unpacked, spec.entryPoint);
  it('answers initialize, lists the nine tools and exits when stdin closes', async () => {
    const client = StdioClient.start(process.execPath, [entry()]);
    const reply = await openLegacy(client, spec.bundleStarts.protocolRevision);
    expect(reply.result).toMatchObject({ protocolVersion: spec.bundleStarts.protocolRevision, serverInfo: { name: 'pramaan-mcp', version: packageVersion } });
    const tools = await client.request('tools/list', {});
    expect((tools.result!.tools as unknown[]).length).toBe(spec.bundleStarts.tools);
    expect(await client.closeStdin()).toEqual({ code: spec.bundleStarts.exitCodeWhenStdinCloses, signal: null });
  }, 60_000);

  it('gives the server both folders of `--root a b` (a directory list expanded into separate arguments)', async () => {
    const a = realpathSync.native(mkdtempSync(path.join(work, 'a-')));
    const b = realpathSync.native(mkdtempSync(path.join(work, 'b-')));
    writeFileSync(path.join(a, 'one.csv'), 'id,x\n1,2\n');
    writeFileSync(path.join(b, 'two.csv'), 'id,x\n1,2\n');
    // The arguments Claude Desktop builds from the manifest: ["${__dirname}/server/cli.js", "--root", <list expanded>].
    const client = StdioClient.start(process.execPath, [entry(), '--root', a, b], { env: { ...process.env, CLAUDE_PROJECT_DIR: '', PRAMAAN_MCP_ROOTS: '' } });
    await openLegacy(client, '2025-11-25');
    const reply = await client.request('tools/call', { name: 'list_files', arguments: {} });
    const text = JSON.stringify(reply.result);
    expect(text).toContain('one.csv');
    expect(text).toContain('two.csv');
    await client.closeStdin();
  }, 60_000);

  it('allows no folder when the list is empty, and says how to set one', async () => {
    const client = StdioClient.start(process.execPath, [entry()], { env: { ...process.env, CLAUDE_PROJECT_DIR: '', PRAMAAN_MCP_ROOTS: '' } });
    await openLegacy(client, '2025-11-25');
    const reply = await client.request('tools/call', { name: 'list_files', arguments: {} });
    expect(reply.result).toMatchObject({ isError: true });
    expect(JSON.stringify(reply.result)).toContain('.mcpb');
    await client.closeStdin();
  }, 60_000);
});
