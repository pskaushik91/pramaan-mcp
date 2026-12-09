/**
 * The release workflow and the other workflows (SPEC §14.8, §14.7, §18.4 Phase 6 criterion 3): checks of their text against
 * tests/expected/packaging/release.json. The release workflow cannot run before a tag is pushed and the owner approves it; its first
 * run is recorded in docs/manual-test-checklist.md. What is checked here is everything that can be known without running it:
 * the trigger, the order of the jobs, the owner's approval, the dist-tags, the provenance, the pre-release rule, that no token and no
 * file edit exists, and that every action is pinned to a commit.
 */
import path from 'node:path';
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { expected, read, root } from '../support/packaging';

const spec = expected('release');
const parseYaml = (file: string): any => parse(read(file));
const wf = parseYaml(spec.release.file);
const jobs = wf.jobs as Record<string, any>;
const runText = (job: any): string => (job.steps as any[]).map((s) => s.run ?? '').join('\n');
const allUses = (file: string): string[] => [...read(file).matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map((m) => m[1]!);

describe('release.yml', () => {
  it('is named Release and starts only when a tag v* is pushed', () => {
    expect(wf.name).toBe(spec.release.name);
    expect(wf.on).toEqual({ push: { tags: spec.release.triggers.pushTags } });
  });
  it('has the jobs verify, publish-npm, publish-registry and release, in that order', () => {
    expect(Object.keys(jobs)).toEqual(spec.release.jobs);
    expect(jobs['publish-npm'].needs).toBe('verify');
    expect(jobs['publish-registry'].needs).toBe('publish-npm');
    expect(jobs.release.needs).toBe('publish-registry');
  });
  it('asks for the owner in the GitHub environment `release` before every publish, and before nothing else', () => {
    for (const name of ['publish-npm', 'publish-registry', 'release']) expect(jobs[name].environment, name).toBe(spec.release.environmentForEveryPublishingJob);
    expect(jobs.verify.environment).toBeUndefined();
  });
  it('verify builds and runs everything: the version gate, the whole suite with the Packaging suite, the no-network run and the audits', () => {
    const text = runText(jobs.verify);
    expect(text).toContain('node scripts/check-version.mjs "$GITHUB_REF_NAME"');
    for (const command of ['npm run typecheck', 'npm run lint', 'npm run check:engine-deps', 'npm run build', 'npm test', 'npm run test:no-network', 'npm run scan:secrets', 'npm audit --omit=dev', 'npm ci --prefix tools/validators']) {
      expect(text, command).toContain(command);
    }
    const steps = (jobs.verify.steps as any[]).map((s) => s.run ?? s.uses);
    const index = (needle: string) => steps.findIndex((s) => String(s).includes(needle));
    expect(index('check-version')).toBeLessThan(index('npm test'));
    expect(jobs.verify.steps.find((s: any) => s.uses?.startsWith('actions/checkout')).with.submodules).toBe('recursive');
    expect(jobs.verify.steps.find((s: any) => s.uses?.startsWith('actions/checkout')).with['fetch-depth']).toBe(0);
  });
  it('publishes to npm by trusted publishing, with provenance: dist-tag next for a pre-release, latest for the others', () => {
    const job = jobs['publish-npm'];
    const text = runText(job);
    expect(job.permissions).toEqual({ 'id-token': 'write', contents: 'read' });
    expect(text).toContain('npm publish');
    expect(text).toContain('--provenance');
    expect(text).toMatch(/\*-\*/); // a version with a hyphen is a pre-release
    expect(text).toContain(`npm_tag=${spec.release.npmPublish.tagForPreReleases}`);
    expect(text).toContain(`npm_tag=${spec.release.npmPublish.tagForOthers}`);
    expect(text).toContain('--tag "$npm_tag"');
    expect(text).toContain('npm install -g npm@11'); // trusted publishing needs npm 11.5.1 or later
    expect(JSON.stringify(job)).not.toMatch(/NODE_AUTH_TOKEN|NPM_TOKEN|registry-url/);
  });
  it('publishes server.json to the MCP Registry with mcp-publisher and github-oidc, not for a pre-release', () => {
    const job = jobs['publish-registry'];
    const text = JSON.stringify(job);
    expect(job.permissions).toEqual({ 'id-token': 'write', contents: 'read' });
    expect(text).toContain('./mcp-publisher login github-oidc');
    expect(text).toContain('./mcp-publisher publish');
    expect(job.env.MCP_PUBLISHER_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    const publish = (job.steps as any[]).find((s) => String(s.run ?? '').includes('mcp-publisher publish'));
    expect(publish.if).toBe("steps.pre.outputs.skip == 'false'");
    const check = (job.steps as any[]).find((s) => s.id === 'pre');
    expect(check.run).toMatch(/\*-\*/);
    // the downloaded program is verified (cosign) and pinned to a version, as the registry's own documentation does
    expect(text).toContain('cosign verify-blob');
  });
  it('creates the GitHub release with the .mcpb, its checksum and the changelog entry; a pre-release is marked', () => {
    const job = jobs.release;
    const text = runText(job);
    expect(job.permissions).toEqual({ contents: 'write' });
    for (const asset of spec.release.githubRelease.assets) expect(text).toContain(asset);
    expect(text).toContain('scripts/make-mcpb.mjs');
    expect(text).toContain('sha256sum');
    expect(text).toContain('scripts/changelog-entry.mjs');
    expect(text).toContain('gh release create');
    expect(text).toContain('--prerelease');
    expect(text).toContain('--verify-tag');
  });
  it('has read-only permissions by default, and each job asks for only what it uses', () => {
    expect(wf.permissions).toEqual(spec.release.permissions.default);
    expect(jobs.verify.permissions).toBeUndefined();
  });
  it('holds no token, no use of the secrets context and no file edit', () => {
    const text = read(spec.release.file);
    expect(text).not.toMatch(/\$\{\{\s*secrets\b/);
    expect(text).not.toMatch(/\bsecrets\./);
    for (const name of spec.release.forbidden.variables) expect(text, name).not.toContain(name);
    for (const command of spec.release.forbidden.fileEdits) expect(text, command).not.toContain(command);
    expect(text).not.toMatch(/\bgit (add|commit|push|tag|config user)\b/);
  });
  it('pins every action to a commit hash', () => {
    const uses = allUses(spec.release.file);
    expect(uses.length).toBeGreaterThan(3);
    for (const use of uses) expect(use, use).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    expect(read(spec.release.file)).toMatch(/uses: \S+@[0-9a-f]{40} # v\d/);
  });
  it('every job runs on a hosted Linux runner (the release is not built on a developer machine)', () => {
    for (const job of Object.values(jobs)) expect(job['runs-on']).toBe('ubuntu-latest');
  });
});

describe('the other workflows', () => {
  it.each([['.github/workflows/ci.yml'], ['.github/workflows/dependency-review.yml']])('%s pins every action to a commit hash', (file) => {
    for (const use of allUses(file)) expect(use, use).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
  });
  it('ci.yml runs the audit, the engine check, the secret scan and both test runs on every cell, and installs the validators', () => {
    const text = parseYaml('.github/workflows/ci.yml').jobs.test.steps.map((s: any) => s.run ?? '').join('\n');
    for (const command of spec.otherWorkflows['ci.yml'].mustRun) expect(text, command).toContain(command);
    expect(text).toContain(spec.otherWorkflows['ci.yml'].installsValidators);
  });
  it('ci.yml still covers macOS, Windows and Linux on Node 22 and 24', () => {
    const matrix = parseYaml('.github/workflows/ci.yml').jobs.test.strategy.matrix;
    expect(matrix.os).toEqual(['ubuntu-latest', 'macos-latest', 'windows-latest']);
    expect(matrix.node).toEqual([22, 24]);
  });
  it('dependency-review.yml runs on pull requests with the dependency review action', () => {
    const review = parseYaml('.github/workflows/dependency-review.yml');
    expect(Object.keys(review.on)).toEqual([spec.otherWorkflows['dependency-review.yml'].trigger]);
    expect(allUses('.github/workflows/dependency-review.yml').some((u) => u.startsWith(spec.otherWorkflows['dependency-review.yml'].uses))).toBe(true);
  });
  it('every workflow file is one of the three (nothing publishes from anywhere else)', () => {
    expect(readdirSync(path.join(root, '.github/workflows')).sort()).toEqual(['ci.yml', 'dependency-review.yml', 'release.yml']);
  });
});

describe('Dependabot', () => {
  const config = parseYaml(spec.dependabot.file);
  it('covers npm (the package and the validators) and GitHub Actions', () => {
    expect(config.version).toBe(2);
    const byEcosystem = (name: string) => config.updates.filter((u: any) => u['package-ecosystem'] === name).map((u: any) => u.directory).sort();
    expect(byEcosystem('npm')).toEqual([...spec.dependabot.directories.npm].sort());
    expect(byEcosystem('github-actions')).toEqual(spec.dependabot.directories['github-actions']);
  });
  it('leaves SheetJS, ExcelJS and Zod to the submodule move (check:engine-deps)', () => {
    const ignored = config.updates.find((u: any) => u['package-ecosystem'] === 'npm' && u.directory === '/').ignore.map((i: any) => i['dependency-name']);
    expect(ignored.sort()).toEqual(['exceljs', 'xlsx', 'zod']);
  });
});
