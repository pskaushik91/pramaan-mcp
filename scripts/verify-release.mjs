// What a release must have produced, checked from outside (SPEC §14.8, §18.4 Phase 7 criteria 2 to 4).
// Usage: node scripts/verify-release.mjs <version> [--npm <url>] [--registry <url>] [--github <url>] [--repo <owner/name>]
// It only reads: GET requests to npm, the MCP Registry and GitHub. Exit 0 when every check passes, 1 when one fails, 2 for a wrong command line.
// It lives in scripts/, never in src/: the server makes no network requests (SPEC §11.3).
import { pathToFileURL } from 'node:url';

export const DEFAULTS = {
  npm: 'https://registry.npmjs.org',
  registry: 'https://registry.modelcontextprotocol.io',
  github: 'https://api.github.com',
  repo: 'pskaushik91/pramaan-mcp',
  package: 'pramaan-mcp',
  serverName: 'io.github.pskaushik91/pramaan-mcp',
};
export const USAGE = 'Usage: node scripts/verify-release.mjs <version> [--npm <url>] [--registry <url>] [--github <url>] [--repo <owner/name>]';
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const SLSA = 'https://slsa.dev/provenance/v1';
const ASSETS = ['pramaan-mcp.mcpb', 'pramaan-mcp.mcpb.sha256'];

class Unreachable extends Error {}

async function getJson(url, headers = {}) {
  let response;
  try {
    response = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'pramaan-mcp-verify-release', ...headers } });
  } catch (error) {
    throw new Unreachable(`could not reach ${url}: ${error instanceof Error ? error.message : String(error)}.`);
  }
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Unreachable(`could not reach ${url}: HTTP ${response.status}.`);
  try {
    return await response.json();
  } catch {
    throw new Unreachable(`could not reach ${url}: the answer is not JSON.`);
  }
}

const hexOfIntegrity = (integrity) => (typeof integrity === 'string' && integrity.startsWith('sha512-') ? Buffer.from(integrity.slice(7), 'base64').toString('hex') : undefined);

/** @returns {Promise<{ check: string, ok: boolean, detail: string }[]>} */
export async function verifyRelease(version, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const pre = version.includes('-');
  const results = [];
  const add = (check, ok, detail) => results.push({ check, ok, detail });
  const guard = async (check, run) => {
    try {
      const outcome = await run();
      add(check, outcome.ok, outcome.detail);
    } catch (error) {
      if (!(error instanceof Unreachable)) throw error;
      add(check, false, error.message);
    }
  };

  let packument;
  let packumentError;
  try {
    packument = await getJson(`${o.npm}/${o.package}`);
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error;
    packumentError = error.message;
  }
  const fromPackument = (check, run) => {
    if (packumentError !== undefined) return add(check, false, packumentError);
    const manifest = packument?.versions?.[version];
    if (manifest === undefined && check !== 'npm-version') return add(check, false, `${o.package} has no version ${version} on npm.`);
    const outcome = run(manifest);
    return add(check, outcome.ok, outcome.detail);
  };

  fromPackument('npm-version', (manifest) =>
    manifest === undefined ? { ok: false, detail: `${o.package} has no version ${version} on npm.` } : { ok: true, detail: `${o.package}@${version} is on npm.` });
  fromPackument('npm-dist-tag', () => {
    const tag = pre ? 'next' : 'latest';
    const actual = packument['dist-tags']?.[tag];
    return actual === version ? { ok: true, detail: `the npm dist-tag ${tag} is ${version}.` } : { ok: false, detail: `the npm dist-tag ${tag} is ${actual ?? 'not set'}, not ${version}.` };
  });
  fromPackument('npm-no-dependencies', (manifest) => {
    const deps = Object.keys(manifest.dependencies ?? {});
    const scripts = ['preinstall', 'install', 'postinstall'].filter((name) => manifest.scripts?.[name] !== undefined);
    if (deps.length === 0 && scripts.length === 0) return { ok: true, detail: 'no dependencies and no install scripts.' };
    const found = [deps.length > 0 ? `dependencies (${deps.join(', ')})` : undefined, scripts.length > 0 ? `an install script (${scripts.join(', ')})` : undefined].filter(Boolean);
    return { ok: false, detail: `version ${version} lists ${found.join(' or ')}.` };
  });
  fromPackument('npm-bin-and-name', (manifest) =>
    manifest.bin?.['pramaan-mcp'] !== undefined && manifest.mcpName === o.serverName
      ? { ok: true, detail: `bin pramaan-mcp, mcpName ${o.serverName}.` }
      : { ok: false, detail: `bin has no pramaan-mcp, or mcpName is not ${o.serverName}.` });

  // Provenance: the statement must come from this repository's release workflow, for this tag, and cover the published tarball.
  if (packumentError !== undefined || packument?.versions?.[version] === undefined) {
    add('npm-provenance', false, packumentError ?? `${o.package} has no version ${version} on npm.`);
  } else {
    await guard('npm-provenance', async () => {
      const manifest = packument.versions[version];
      const attestations = manifest.dist?.attestations;
      if (attestations?.provenance?.predicateType !== SLSA || typeof attestations.url !== 'string') return { ok: false, detail: `version ${version} has no provenance statement.` };
      const document = await getJson(attestations.url);
      const entry = document?.attestations?.find((a) => a.predicateType === SLSA);
      if (entry === undefined) return { ok: false, detail: `version ${version} has no provenance statement.` };
      const statement = JSON.parse(Buffer.from(entry.bundle.dsseEnvelope.payload, 'base64').toString('utf8'));
      const workflow = statement.predicate?.buildDefinition?.externalParameters?.workflow ?? {};
      const repository = `https://github.com/${o.repo}`;
      if (workflow.repository !== repository) return { ok: false, detail: `the provenance names the repository ${workflow.repository}, not ${repository}.` };
      if (workflow.path !== '.github/workflows/release.yml') return { ok: false, detail: `the provenance names the workflow ${workflow.path}, not .github/workflows/release.yml.` };
      if (workflow.ref !== `refs/tags/v${version}`) return { ok: false, detail: `the provenance names the ref ${workflow.ref}, not refs/tags/v${version}.` };
      const digest = statement.subject?.[0]?.digest?.sha512;
      if (digest === undefined || digest !== hexOfIntegrity(manifest.dist?.integrity)) return { ok: false, detail: 'the provenance digest does not match the integrity of the published package.' };
      return { ok: true, detail: `built by ${workflow.path} at ${workflow.ref} in ${o.repo}; the digest matches the package.` };
    });
  }

  await guard('registry-entry', async () => {
    const answer = await getJson(`${o.registry}/v0/servers/${encodeURIComponent(o.serverName)}/versions`);
    const entries = (answer?.servers ?? []).filter((e) => e.server?.name === o.serverName);
    const official = (e) => e._meta?.['io.modelcontextprotocol.registry/official'] ?? {};
    if (pre) {
      return entries.some((e) => e.server.version === version)
        ? { ok: false, detail: `the MCP Registry has an entry at version ${version}, but a pre-release is never published there.` }
        : { ok: true, detail: `the MCP Registry has no entry at ${version}, as expected for a pre-release.` };
    }
    const hit = entries.find((e) => e.server.version === version && official(e).status === 'active' && official(e).isLatest === true);
    return hit !== undefined
      ? { ok: true, detail: `${o.serverName} ${version} is active and latest in the MCP Registry.` }
      : { ok: false, detail: `the MCP Registry has no active latest entry ${o.serverName} at version ${version}.` };
  });

  await guard('github-release', async () => {
    // An optional GITHUB_TOKEN or GH_TOKEN from the environment only raises GitHub's rate limit for reading; nothing is written.
    const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
    const release = await getJson(`${o.github}/repos/${o.repo}/releases/tags/v${version}`, token ? { authorization: `Bearer ${token}` } : {});
    if (release === undefined) return { ok: false, detail: `the GitHub release v${version} does not exist.` };
    if (release.draft === true) return { ok: false, detail: `the GitHub release v${version} is a draft.` };
    if ((release.prerelease === true) !== pre) {
      return { ok: false, detail: pre ? `the GitHub release v${version} is not marked as a pre-release.` : `the GitHub release v${version} is marked as a pre-release.` };
    }
    const names = (release.assets ?? []).map((a) => a.name);
    for (const asset of ASSETS) if (!names.includes(asset)) return { ok: false, detail: `the GitHub release v${version} is missing the asset ${asset}.` };
    if (typeof release.body !== 'string' || release.body.trim() === '') return { ok: false, detail: `the GitHub release v${version} has no notes.` };
    return { ok: true, detail: `v${version} has ${ASSETS.join(' and ')} and its notes.` };
  });

  return results;
}

export function parseArguments(argv) {
  const options = {};
  const names = { '--npm': 'npm', '--registry': 'registry', '--github': 'github', '--repo': 'repo' };
  let version;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = names[arg];
      if (key === undefined) return { error: `Unknown option ${arg}.` };
      if (argv[i + 1] === undefined) return { error: `${arg} needs a value.` };
      options[key] = argv[++i].replace(/\/+$/, '');
    } else if (version === undefined) version = arg;
    else return { error: USAGE };
  }
  if (version === undefined) return { error: USAGE };
  if (!SEMVER.test(version)) return { error: `"${version}" is not a version like 1.0.0 or 1.0.0-rc.2.` };
  return { version, options };
}

async function main() {
  const parsed = parseArguments(process.argv.slice(2));
  if (parsed.error !== undefined) {
    console.error(parsed.error);
    process.exit(2);
  }
  const results = await verifyRelease(parsed.version, parsed.options);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.check}: ${r.detail}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`verify-release: ${passed} of ${results.length} checks passed for ${parsed.version}.`);
  process.exit(passed === results.length ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
