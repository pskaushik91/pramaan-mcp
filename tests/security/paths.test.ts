/**
 * Phase 1 criterion 3 (in process): with no allowed folder every file tool refuses with the §11.1 message, and paths
 * outside the allowed folders, `..`, symbolic link escapes and NFC name variants behave as SPEC §11.1 says.
 * Expectations: tests/expected/discovery/security.json.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors';
import { NO_FOLDER_MESSAGE, resolveAllowedPath } from '../../src/paths';
import { describeSheet } from '../../src/tools/describe-sheet';
import { listFiles } from '../../src/tools/list-files';
import { suggestSetup } from '../../src/tools/suggest-setup';
import { ALL_TOOLS, context, root } from '../support/tools';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/discovery/security.json'), 'utf8')) as { paths: PathCase[]; symlinks: SymlinkCase[]; [key: string]: any };
interface PathCase { name: string; path: string; result: string; resolvesTo?: string; storedAs?: string }
interface SymlinkCase { name: string; link: string; target: string; path: string; result: string }

let base: string;
let F: string;
let G: string;
let OUT: string;
/** Whether this account can create symbolic links (a Windows account without the right cannot); the link tests are skipped, visibly, when it cannot. */
const symlinksWork = ((): boolean => {
  const probe = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-linkprobe-'));
  try {
    writeFileSync(path.join(probe, 'target'), 'x');
    symlinkSync(path.join(probe, 'target'), path.join(probe, 'link'), 'file');
    return true;
  } catch {
    return false;
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
})();

const fill = (text: string): string => text.replaceAll('{F}', F).replaceAll('{G}', G).replaceAll('{OUT}', OUT).replaceAll('{OUTNAME}', path.basename(OUT)).replaceAll('{HOME}', F);
const put = (file: string, text = 'a,b\n1,2\n'): void => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

beforeAll(() => {
  base = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-security-')));
  F = path.join(base, 'allowed');
  G = path.join(base, 'second');
  OUT = path.join(base, 'outside');
  put(path.join(F, 'a.csv'));
  mkdirSync(path.join(F, 'sub'));
  put(path.join(G, 'g.csv'));
  put(path.join(OUT, 'outside.csv'));
  put(`${F}-evil/evil.csv`);
  for (const entry of spec.paths) if (entry.storedAs) put(path.join(F, entry.storedAs));
  for (const entry of spec.symlinks) {
    if (entry.link === undefined) continue;
    const target = fill(entry.target);
    if (symlinksWork) symlinkSync(target, path.join(F, entry.link), entry.link === 'link-dir' ? 'junction' : 'file');
  }
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

const ctx = () => context([F, G], {}, F);
const message = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    return (error as Error).message;
  }
  throw new Error('expected a ToolError');
};

describe('paths', () => {
  it.each(spec.paths)('$name', (entry) => {
    const input = fill(entry.path);
    if (entry.result === 'ok') {
      const resolved = resolveAllowedPath(input, 'file', ctx());
      if (entry.resolvesTo) expect(resolved.path).toBe(path.normalize(fill(entry.resolvesTo))); // the expectation writes `/`; Windows answers with `\\`
      else expect(path.basename(resolved.path).normalize('NFC')).toBe(path.basename(input).normalize('NFC'));
      return;
    }
    const text = message(() => resolveAllowedPath(input, 'file', ctx()));
    const needles = entry.result === 'outside' ? spec.outsideMessageContains : spec.notFoundMessageContains;
    for (const needle of needles) expect(text).toContain(needle);
  });
});

describe.skipIf(!symlinksWork)('symbolic links', () => {
  it.each(spec.symlinks)('$name', (entry) => {
    const input = fill(entry.path);
    if (entry.result === 'ok') expect(resolveAllowedPath(input, 'file', ctx()).path).toBe(realpathSync.native(fill(entry.path)));
    else for (const needle of spec.outsideMessageContains) expect(message(() => resolveAllowedPath(input, 'file', ctx()))).toContain(needle);
  });
});

describe('no allowed folder', () => {
  const none = context([]);
  const refusal = (run: () => unknown): void => {
    const text = message(run);
    expect(text).toBe(NO_FOLDER_MESSAGE);
    for (const needle of spec.noFolderMessageContains) expect(text.toLowerCase()).toContain(needle.toLowerCase());
  };
  it('refuses list_files', () => refusal(() => listFiles({}, none, ALL_TOOLS)));
  it('refuses list_files with a folder', () => refusal(() => listFiles({ folder: '/tmp' }, none, ALL_TOOLS)));
  it('refuses describe_sheet', () => refusal(() => describeSheet({ file: 'a.csv' }, none, ALL_TOOLS)));
  it('refuses suggest_setup', () => refusal(() => suggestSetup({ comparison: { file: 'a.csv' }, reference: { file: 'b.csv' } }, none, ALL_TOOLS)));
  it('says so when the configured folders do not exist, in every tool', () => {
    const missing = context([path.join(base, 'no-such-folder')]);
    for (const run of [() => listFiles({}, missing, ALL_TOOLS), () => describeSheet({ file: 'a.csv' }, missing, ALL_TOOLS)]) {
      expect(message(run)).toContain('None of the allowed folders can be read');
    }
  });
});

describe('tools stay inside the allowed folders', () => {
  it('describe_sheet refuses a file outside', () => {
    expect(message(() => describeSheet({ file: path.join(OUT, 'outside.csv') }, ctx(), ALL_TOOLS))).toContain('outside the allowed folders');
  });
  it('list_files refuses a folder outside, and one reached with ..', () => {
    expect(message(() => listFiles({ folder: OUT }, ctx(), ALL_TOOLS))).toContain('outside the allowed folders');
    expect(message(() => listFiles({ folder: path.join(F, '..', 'outside') }, ctx(), ALL_TOOLS))).toContain('outside the allowed folders');
  });
  it('suggest_setup refuses a file outside', () => {
    expect(message(() => suggestSetup({ comparison: { file: 'a.csv' }, reference: { file: path.join(OUT, 'outside.csv') } }, ctx(), ALL_TOOLS))).toContain('outside the allowed folders');
  });
  it('the outside answer does not depend on whether the outside file exists', () => {
    const exists = message(() => describeSheet({ file: path.join(OUT, 'outside.csv') }, ctx(), ALL_TOOLS));
    const missing = message(() => describeSheet({ file: path.join(OUT, 'nothing-here.csv') }, ctx(), ALL_TOOLS));
    expect(missing.replace('nothing-here', 'outside')).toBe(exists);
  });
});
