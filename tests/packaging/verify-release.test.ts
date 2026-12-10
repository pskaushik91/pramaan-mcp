/**
 * scripts/verify-release.mjs (SPEC §14.8, §18.4 Phase 7 criteria 2 to 4): what a release must have produced, checked from outside.
 * Expected: tests/expected/packaging/verify-release.json. The script runs against local fixture servers that stand for npm, the MCP
 * Registry and GitHub; the owner runs it against the real ones after the release workflow finishes.
 */
import { execFile } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expected, root } from '../support/packaging';

const spec = expected('verify-release');
const script = path.join(root, 'scripts/verify-release.mjs');

type Routes = Record<string, unknown>;
let routes: Routes = {};
let server: Server;
let base = '';

beforeAll(async () => {
  server = createServer((request, response) => {
    const body = routes[decodeURIComponent(request.url ?? '')] ?? routes[request.url ?? ''];
    if (body === undefined) {
      response.writeHead(404).end('{}');
    } else if (typeof body === 'number') {
      response.writeHead(body).end('{}');
    } else {
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const run = (args: string[]): Promise<{ code: number; out: string; err: string }> =>
  new Promise((resolve) => {
    execFile(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_TOKEN: '', GH_TOKEN: '' } }, (error, out, err) => {
      resolve({ code: error === null ? 0 : ((error as { code?: number }).code ?? 1), out, err });
    });
  });
const urls = () => ['--npm', base, '--registry', base, '--github', base];

// A published release as the three services would show it.
const INTEGRITY_HEX = 'ab'.repeat(64);
const integrity = `sha512-${Buffer.from(INTEGRITY_HEX, 'hex').toString('base64')}`;
function attestation(version: string, overrides: { repository?: string; ref?: string; digest?: string; path?: string } = {}) {
  const statement = {
    subject: [{ name: `pkg:npm/pramaan-mcp@${version}`, digest: { sha512: overrides.digest ?? INTEGRITY_HEX } }],
    predicateType: 'https://slsa.dev/provenance/v1',
    predicate: { buildDefinition: { externalParameters: { workflow: { ref: overrides.ref ?? `refs/tags/v${version}`, repository: overrides.repository ?? 'https://github.com/pskaushik91/pramaan-mcp', path: overrides.path ?? '.github/workflows/release.yml' } } } },
  };
  return { attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify(statement)).toString('base64') } } }] };
}
function service(version: string, extra: { manifest?: object; attestationOverrides?: object; tags?: object; registry?: unknown; release?: object; noAttestation?: boolean } = {}): Routes {
  const pre = version.includes('-');
  const manifest = {
    name: 'pramaan-mcp', version, bin: { 'pramaan-mcp': 'dist/cli.js' }, mcpName: 'io.github.pskaushik91/pramaan-mcp',
    dist: { integrity, ...(extra.noAttestation ? {} : { attestations: { url: `${base}/attest/${version}`, provenance: { predicateType: 'https://slsa.dev/provenance/v1' } } }) },
    ...extra.manifest,
  };
  return {
    '/pramaan-mcp': { name: 'pramaan-mcp', 'dist-tags': pre ? { next: version, latest: '1.0.0-rc.1' } : { latest: version }, versions: { [version]: manifest } },
    [`/attest/${version}`]: attestation(version, extra.attestationOverrides),
    '/v0/servers/io.github.pskaushik91%2Fpramaan-mcp/versions': extra.registry ?? (pre ? 404 : { servers: [{ server: { name: 'io.github.pskaushik91/pramaan-mcp', version }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } } }] }),
    [`/repos/pskaushik91/pramaan-mcp/releases/tags/v${version}`]: { draft: false, prerelease: pre, body: '## notes', assets: [{ name: 'pramaan-mcp.mcpb' }, { name: 'pramaan-mcp.mcpb.sha256' }], ...extra.release },
    ...(extra.tags ?? {}),
  };
}
const lines = (out: string) => out.trim().split('\n');
const failures = (out: string) => lines(out).filter((l) => l.startsWith('FAIL '));

describe('a complete release', () => {
  it('passes every check of a release (1.0.0) and prints one line each, then the count', async () => {
    routes = service('1.0.0');
    const { code, out } = await run(['1.0.0', ...urls()]);
    expect(code).toBe(0);
    const printed = lines(out);
    expect(printed.slice(0, spec.checks.length).map((l) => l.split(':')[0])).toEqual(spec.checks.map((c: string) => `PASS ${c}`));
    expect(printed.at(-1)).toBe(`verify-release: ${spec.checks.length} of ${spec.checks.length} checks passed for 1.0.0.`);
  });
  it('passes every check of a pre-release (1.0.0-rc.2): tag next, no registry entry, a pre-release on GitHub', async () => {
    routes = service('1.0.0-rc.2');
    const { code, out } = await run(['1.0.0-rc.2', ...urls()]);
    expect(code).toBe(0);
    expect(lines(out).at(-1)).toBe('verify-release: 7 of 7 checks passed for 1.0.0-rc.2.');
  });
});

describe('a release that is not right', () => {
  const only = async (version: string, routesFor: Routes, check: string, message: string) => {
    routes = routesFor;
    const { code, out } = await run([version, ...urls()]);
    expect(code).toBe(1);
    expect(failures(out)).toEqual([`FAIL ${check}: ${message}`]);
    expect(lines(out).at(-1)).toBe(`verify-release: ${spec.checks.length - 1} of ${spec.checks.length} checks passed for ${version}.`);
  };
  it('names the version that npm lacks, in every npm check', async () => {
    routes = { ...service('1.0.0'), '/pramaan-mcp': { name: 'pramaan-mcp', 'dist-tags': { latest: '1.0.0-rc.1' }, versions: { '1.0.0-rc.1': {} } } };
    const { code, out } = await run(['1.0.0', ...urls()]);
    expect(code).toBe(1);
    expect(failures(out)[0]).toBe(`FAIL npm-version: ${spec.failureMessages['npm-version']}`);
    expect(failures(out)).toHaveLength(5);
  });
  it('fails when the dist-tag latest is still the release candidate', async () => {
    const routesFor = service('1.0.0');
    (routesFor['/pramaan-mcp'] as any)['dist-tags'] = { latest: '1.0.0-rc.1', next: '1.0.0' };
    await only('1.0.0', routesFor, 'npm-dist-tag', spec.failureMessages['npm-dist-tag']);
  });
  it('fails when the package has dependencies or an install script', async () => {
    await only('1.0.0', service('1.0.0', { manifest: { dependencies: { xlsx: '0.18.5' }, scripts: { postinstall: 'node x.js' } } }), 'npm-no-dependencies', spec.failureMessages['npm-no-dependencies']);
  });
  it('fails when bin or mcpName is wrong', async () => {
    await only('1.0.0', service('1.0.0', { manifest: { mcpName: 'io.github.someone/else' } }), 'npm-bin-and-name', spec.failureMessages['npm-bin-and-name']);
  });
  it('fails when there is no provenance', async () => {
    await only('1.0.0', service('1.0.0', { noAttestation: true }), 'npm-provenance', spec.failureMessages['npm-provenance']);
  });
  it('fails when the provenance names another repository', async () => {
    await only('1.0.0', service('1.0.0', { attestationOverrides: { repository: 'https://github.com/someone/else' } }), 'npm-provenance', spec.failureMessages['npm-provenance-wrong-repository']);
  });
  it('fails when the provenance names a branch, not the tag', async () => {
    await only('1.0.0', service('1.0.0', { attestationOverrides: { ref: 'refs/heads/main' } }), 'npm-provenance', spec.failureMessages['npm-provenance-wrong-ref']);
  });
  it('fails when the provenance covers other bytes than the package', async () => {
    await only('1.0.0', service('1.0.0', { attestationOverrides: { digest: 'cd'.repeat(64) } }), 'npm-provenance', spec.failureMessages['npm-provenance-wrong-digest']);
  });
  it('fails when the registry has no active latest entry for the version', async () => {
    const entry = (isLatest: boolean, version = '1.0.0') => ({ servers: [{ server: { name: 'io.github.pskaushik91/pramaan-mcp', version }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest } } }] });
    await only('1.0.0', service('1.0.0', { registry: 404 }), 'registry-entry', spec.failureMessages['registry-entry']);
    await only('1.0.0', service('1.0.0', { registry: entry(false) }), 'registry-entry', spec.failureMessages['registry-entry']);
    await only('1.0.0', service('1.0.0', { registry: entry(true, '1.0.0-rc.2') }), 'registry-entry', spec.failureMessages['registry-entry']);
  });
  it('fails when a pre-release reached the registry', async () => {
    const registry = { servers: [{ server: { name: 'io.github.pskaushik91/pramaan-mcp', version: '1.0.0-rc.2' }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } } }] };
    await only('1.0.0-rc.2', service('1.0.0-rc.2', { registry }), 'registry-entry', spec.failureMessages['registry-entry-prerelease']);
  });
  it('fails when the GitHub release lacks the bundle, is a pre-release, or does not exist', async () => {
    await only('1.0.0', service('1.0.0', { release: { assets: [{ name: 'pramaan-mcp.mcpb.sha256' }] } }), 'github-release', spec.failureMessages['github-release']);
    await only('1.0.0', service('1.0.0', { release: { prerelease: true } }), 'github-release', spec.failureMessages['github-release-prerelease-flag']);
    const routesFor = service('1.0.0');
    delete routesFor['/repos/pskaushik91/pramaan-mcp/releases/tags/v1.0.0'];
    await only('1.0.0', routesFor, 'github-release', 'the GitHub release v1.0.0 does not exist.');
  });
  it('says which address it could not reach, and why', async () => {
    routes = service('1.0.0');
    const { code, out } = await run(['1.0.0', '--npm', base, '--registry', base, '--github', 'http://127.0.0.1:9']);
    expect(code).toBe(1);
    const failed = failures(out);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatch(/^FAIL github-release: could not reach http:\/\/127\.0\.0\.1:9\/repos\/pskaushik91\/pramaan-mcp\/releases\/tags\/v1\.0\.0: .+\.$/);
  });
  it('says HTTP status when a service answers with an error', async () => {
    routes = { ...service('1.0.0'), '/repos/pskaushik91/pramaan-mcp/releases/tags/v1.0.0': 500 };
    const { out } = await run(['1.0.0', ...urls()]);
    expect(failures(out)).toEqual([`FAIL github-release: could not reach ${base}/repos/pskaushik91/pramaan-mcp/releases/tags/v1.0.0: HTTP 500.`]);
  });
});

describe('the command line', () => {
  it('exits 2 with the usage when there is no version', async () => {
    const { code, err } = await run([]);
    expect(code).toBe(2);
    expect(err.trim()).toBe(spec.usageMessages.noVersion);
  });
  it('exits 2 for a word that is not a version', async () => {
    const { code, err } = await run(['latest']);
    expect(code).toBe(2);
    expect(err.trim()).toBe(spec.usageMessages.badVersion);
  });
  it('exits 2 for an unknown option', async () => {
    const { code, err } = await run(['1.0.0', '--frobnicate']);
    expect(code).toBe(2);
    expect(err.trim()).toBe(spec.usageMessages.unknownOption);
  });
  it('writes nothing but GET requests', async () => {
    const methods: string[] = [];
    server.once('request', (request) => methods.push(request.method ?? ''));
    routes = service('1.0.0');
    await run(['1.0.0', ...urls()]);
    expect(methods).toEqual(['GET']);
  });
});
