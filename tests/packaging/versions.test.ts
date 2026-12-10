/**
 * Version sync (SPEC §14.8): `package.json`, `server.json` (its own and its package's), `mcpb/manifest.json`, the plugin's
 * `plugin.json` and the pin in `.mcp.json` carry one version (the Dockerfile too, decision D3 of the Phase 6 report), the CHANGELOG
 * has its entry, and the release workflow's gate (`scripts/check-version.mjs`) fails when anything differs. Expected values:
 * tests/expected/packaging/manifests.json, release.json.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { at, expected, packageVersion, read, readJson, root } from '../support/packaging';

const manifests = expected('manifests');
const release = expected('release');
const carriers = manifests.versionCarriers as { file: string; path?: string; equals?: string; text?: string }[];
const node = (script: string, args: string[], cwd = root) => spawnSync(process.execPath, [path.join(root, script), ...args], { cwd, encoding: 'utf8' });

describe('the version is the same everywhere', () => {
  it('is 1.1.1 (Phase 6 produced release candidates, Phase 7 released 1.0.0, then 1.0.1 and 1.1.0; the 1.1.1 patch release moves it)', () => {
    expect(packageVersion).toMatch(new RegExp(manifests.version.pattern));
  });
  it.each(carriers.map((c) => [`${c.file} ${c.path ?? c.text}`, c] as const))('%s carries the package version', (_name, carrier) => {
    if (carrier.text !== undefined) {
      expect(read(carrier.file)).toContain(carrier.text.replace('<version>', packageVersion));
    } else if (carrier.equals !== undefined) {
      expect(at(readJson(carrier.file), carrier.path!)).toBe(carrier.equals.replace('<version>', packageVersion));
    } else {
      expect(at(readJson(carrier.file), carrier.path!)).toBe(packageVersion);
    }
  });
  it('has a CHANGELOG entry for the version', () => {
    expect(read('CHANGELOG.md').split('\n')).toContain(manifests.changelog.heading.replace('<version>', packageVersion));
  });
  it('is the version the built server reports', () => {
    const out = node('dist/cli.js', ['--version']);
    expect(out.stdout.trim()).toContain(packageVersion);
  });
});

describe('scripts/check-version.mjs (the release gate)', () => {
  let folder: string;
  const copy = (name: string) => {
    const target = path.join(folder, name);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(target, { recursive: true });
    for (const file of ['package.json', 'server.json', 'mcpb/manifest.json', 'plugin/.claude-plugin/plugin.json', 'plugin/.mcp.json', 'Dockerfile', 'CHANGELOG.md']) {
      mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
      cpSync(path.join(root, file), path.join(target, file));
    }
    return target;
  };
  const edit = (target: string, file: string, from: string, to: string) => {
    const text = readFileSync(path.join(target, file), 'utf8');
    expect(text).toContain(from);
    writeFileSync(path.join(target, file), text.replace(from, to));
  };
  beforeAll(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-version-'));
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('passes when the tag names the version and every file agrees', () => {
    const out = node('scripts/check-version.mjs', [`v${packageVersion}`]);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain(packageVersion);
  });
  it('passes with no tag (a pull request check)', () => {
    expect(node('scripts/check-version.mjs', []).status).toBe(0);
  });
  it('fails when the tag does not match package.json, and says which tag it wants', () => {
    const out = node('scripts/check-version.mjs', ['v9.9.9']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain(`v${packageVersion}`);
    expect(out.stderr).toContain('v9.9.9');
  });
  it.each([
    ['server.json', '"version": "<v>",\n  "websiteUrl"', '"version": "0.0.1",\n  "websiteUrl"'],
    ['server.json', '"identifier": "pramaan-mcp",\n      "version": "<v>"', '"identifier": "pramaan-mcp",\n      "version": "0.0.1"'],
    ['mcpb/manifest.json', '"version": "<v>"', '"version": "0.0.1"'],
    ['plugin/.claude-plugin/plugin.json', '"version": "<v>"', '"version": "0.0.1"'],
    ['plugin/.mcp.json', 'pramaan-mcp@<v>', 'pramaan-mcp@0.0.1'],
    ['Dockerfile', 'ARG PRAMAAN_MCP_VERSION=<v>', 'ARG PRAMAAN_MCP_VERSION=0.0.1'],
  ])('fails when %s says another version, and names that file', (file, from, to) => {
    const target = copy('one');
    edit(target, file, from.replaceAll('<v>', packageVersion), to);
    const out = node('scripts/check-version.mjs', [`v${packageVersion}`, '--root', target]);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain(file);
    expect(out.stderr).toContain('0.0.1');
  });
  it('fails when the CHANGELOG has no entry for the version', () => {
    const target = copy('two');
    edit(target, 'CHANGELOG.md', `## ${packageVersion}\n`, '## 0.0.2\n');
    const out = node('scripts/check-version.mjs', [`v${packageVersion}`, '--root', target]);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('CHANGELOG.md');
  });
  it('names every difference at once', () => {
    const target = copy('three');
    edit(target, 'mcpb/manifest.json', `"version": "${packageVersion}"`, '"version": "0.0.1"');
    edit(target, 'Dockerfile', `PRAMAAN_MCP_VERSION=${packageVersion}`, 'PRAMAAN_MCP_VERSION=0.0.3');
    const out = node('scripts/check-version.mjs', [`v${packageVersion}`, '--root', target]);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('mcpb/manifest.json');
    expect(out.stderr).toContain('Dockerfile');
  });
  it('never edits a file', () => {
    const target = copy('four');
    edit(target, 'server.json', `"version": "${packageVersion}",\n  "websiteUrl"`, '"version": "0.0.1",\n  "websiteUrl"');
    const before = readFileSync(path.join(target, 'server.json'), 'utf8');
    node('scripts/check-version.mjs', [`v${packageVersion}`, '--root', target]);
    expect(readFileSync(path.join(target, 'server.json'), 'utf8')).toBe(before);
  });
});

describe('scripts/changelog-entry.mjs (the notes of the GitHub release)', () => {
  const spec = release.changelogEntryScript;
  it(`prints ${'the text under the version heading, up to the next heading, without the heading'}`, () => {
    const out = node(spec.file, [packageVersion]);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).not.toMatch(/^## /m);
    expect(out.stdout).toContain('Release 2 formats');
    expect(out.stdout).not.toContain('Nothing yet.');
    expect(out.stdout.endsWith('\n')).toBe(true);
  });
  it('stops at the next heading of the same level', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-changelog-'));
    writeFileSync(path.join(folder, 'CHANGELOG.md'), '# Changelog\n\n## Unreleased\n\nNothing.\n\n## 1.2.3\n\nFixed a thing.\n\n- and another\n\n## 1.2.2\n\nOlder.\n');
    const out = node(spec.file, ['1.2.3', '--root', folder]);
    expect(out.stdout).toBe('Fixed a thing.\n\n- and another\n');
    rmSync(folder, { recursive: true, force: true });
  });
  it('fails when the version has no entry', () => {
    const out = node(spec.file, ['7.7.7']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('7.7.7');
  });
});
