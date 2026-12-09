/**
 * Security review, path handling (Phase 6 criterion 4; SPEC §11.1). Cases SR-P01 to SR-P12 of tests/expected/packaging/security.json:
 * each is what the specification requires, written before the code was read. The Phase 1 suite (paths.test.ts) covers `..`, link
 * escapes and NFC variants for the discovery tools; this one adds sibling prefixes, odd names, aliases, links as allowed folders and MCP
 * roots, and the way a path reaches every tool that takes one.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors';
import { foldersFromRoots } from '../../src/roots';
import { resolveAllowedPath } from '../../src/paths';
import { describeSheet } from '../../src/tools/describe-sheet';
import { listFiles } from '../../src/tools/list-files';
import { ALL_TOOLS, context } from '../support/tools';
import { session } from '../support/session';
import { FULL_TOOLS } from '../support/tools';

let base: string;
let allowed: string;
let outside: string;
const CSV = 'id,x\n1,SECRET-9917\n';

const symlinksWork = ((): boolean => {
  const probe = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-review-probe-'));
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
const link = (target: string, at: string, type: 'file' | 'dir' | 'junction' = 'file') => symlinkSync(target, at, type === 'dir' && process.platform === 'win32' ? 'junction' : type);

beforeAll(() => {
  base = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-review-paths-')));
  allowed = path.join(base, 'data', 'in');
  outside = path.join(base, 'outside');
  mkdirSync(allowed, { recursive: true });
  mkdirSync(outside, { recursive: true });
  mkdirSync(path.join(base, 'data', 'in-private'), { recursive: true });
  mkdirSync(path.join(allowed, 'sub'));
  writeFileSync(path.join(allowed, 'ok.csv'), 'id,x\n1,2\n');
  writeFileSync(path.join(allowed, 'sub', 'deep.csv'), 'id,x\n1,2\n');
  writeFileSync(path.join(outside, 'secret.csv'), CSV);
  writeFileSync(path.join(base, 'data', 'in-private', 'x.csv'), CSV);
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** A promise for a tool that may throw at once or reject. */
const rejects = (call: () => unknown) => expect(Promise.resolve().then(call)).rejects;
const ctx = (folders = [allowed], home?: string) => context(folders, {}, home);
const refusal = (input: string, folders = [allowed], kind: 'file' | 'folder' = 'file', home?: string): ToolError => {
  try {
    resolveAllowedPath(input, kind, { folders, ...(home !== undefined ? { homeFolder: home } : {}) });
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    return error as ToolError;
  }
  throw new Error(`${input} was resolved`);
};

describe('SR-P01, SR-P02, SR-P03: paths that lead out are refused, and the refusal says nothing about the file', () => {
  it.each([
    ['../outside/secret.csv'],
    ['sub/../../outside/secret.csv'],
    ['sub/../../../outside/secret.csv'],
    ['./../outside/secret.csv'],
    ['..'],
    ['../..'],
    ['../in-private/x.csv'],
    ['sub/../../in-private/x.csv'],
  ])('%s', (input) => {
    expect(refusal(input).message).toContain('outside the allowed folders');
  });
  it('an absolute path in a sibling folder, and in a folder whose name starts like the allowed folder (SR-P03)', () => {
    expect(refusal(path.join(outside, 'secret.csv')).message).toContain('outside the allowed folders');
    expect(refusal(path.join(base, 'data', 'in-private', 'x.csv')).message).toContain('outside the allowed folders');
    expect(refusal(path.join(base, 'data', 'in-private'), [allowed], 'folder').message).toContain('outside the allowed folders');
    expect(refusal(`${allowed}-private/x.csv`).message).toContain('outside the allowed folders');
  });
  it('the same answer whether the file outside exists or not, and the message holds no content of it', () => {
    const exists = refusal(path.join(outside, 'secret.csv')).message.replaceAll(outside, '');
    const missing = refusal(path.join(outside, 'no-such-file.csv')).message.replaceAll(outside, '');
    expect(missing).toBe(exists);
    expect(exists).not.toContain('SECRET-9917');
  });
  it('every tool that takes a path refuses it', async () => {
    const s = session([allowed], {}, FULL_TOOLS);
    await rejects(() => describeSheet({ file: '../outside/secret.csv' } as never, ctx(), ALL_TOOLS)).toThrow(/outside the allowed folders/);
    await rejects(() => listFiles({ folder: outside } as never, ctx(), ALL_TOOLS)).toThrow(/outside the allowed folders/);
    await rejects(() => s.compare({ setup: { comparison: { file: '../outside/secret.csv' }, reference: { file: 'ok.csv' }, keyPairs: ['id'] } })).toThrow(/outside the allowed folders/);
    await rejects(() => s.check({ setup: { comparison: { file: 'ok.csv' }, reference: { file: path.join(outside, 'secret.csv') }, keyPairs: ['id'] } } as never)).toThrow(/outside the allowed folders/);
    expect(() => s.saveSetup({ setup: { comparison: { file: 'ok.csv' }, reference: { file: 'ok.csv' }, keyPairs: ['id'] }, folder: outside } as never)).toThrow(/outside the allowed folders/);
  });
});

describe.skipIf(!symlinksWork)('SR-P04: a link inside the allowed folder that leads out', () => {
  beforeAll(() => {
    link(path.join(outside, 'secret.csv'), path.join(allowed, 'link.csv'), 'file');
    link(outside, path.join(allowed, 'dir'), 'dir');
    link(path.join(allowed, 'ok.csv'), path.join(allowed, 'alias-ok.csv'), 'file');
  });
  it('a link to a file outside is refused, and a file below a link to a folder outside is refused', () => {
    expect(refusal('link.csv').message).toContain('outside the allowed folders');
    expect(refusal('dir/secret.csv').message).toContain('outside the allowed folders');
    expect(refusal('dir', [allowed], 'folder').message).toContain('outside the allowed folders');
  });
  it('a link to a file that is inside is fine', () => {
    expect(resolveAllowedPath('alias-ok.csv', 'file', { folders: [allowed] }).path).toBe(path.join(allowed, 'ok.csv'));
  });
  it('list_files does not list the link that leads out as a readable file, and never its content', async () => {
    const out = await listFiles({} as never, ctx(), ALL_TOOLS);
    expect(out.text).not.toContain('link.csv');
    expect(out.text).not.toContain('SECRET-9917');
  });
  it('describe_sheet through the link says outside, and shows no content', async () => {
    await rejects(() => describeSheet({ file: 'link.csv' } as never, ctx(), ALL_TOOLS)).toThrow(/outside the allowed folders/);
  });
});

describe('SR-P05: names that are not names', () => {
  it.each([['a\u0000b.csv'], ['ok.csv\u0000.png'], ['x'.repeat(5000) + '.csv'], ['a/'.repeat(2000) + 'x.csv'], ['\u202ecsv.exe'], ['   '], ['']])('%j is a tool error, not a crash', (input) => {
    const error = refusal(input);
    expect(error.message.length).toBeGreaterThan(0);
    expect(error.message).not.toContain('SECRET-9917');
  });
});

describe('SR-P06: names that mean something special on Windows are refused on every system', () => {
  it.each([['\\\\server\\share\\x.csv'], ['\\\\?\\C:\\x.csv'], ['\\\\.\\NUL'], ['C:x.csv'], ['ok.csv:stream'], ['CON'], ['NUL.csv'], ['COM1'], ['aux.txt'], ['ok.csv.'], ['ok.csv '], ['ok.csv::$DATA']])('%j', (input) => {
    expect(refusal(input)).toBeInstanceOf(ToolError);
  });
  it('and a device name as a folder', () => {
    expect(refusal('CON', [allowed], 'folder')).toBeInstanceOf(ToolError);
  });
});

describe('SR-P07: ~ is the home folder only at the start', () => {
  it('~/x resolves in the home folder when it is inside an allowed folder, and is refused when it is outside', () => {
    expect(resolveAllowedPath('~/ok.csv', 'file', { folders: [allowed], homeFolder: allowed }).path).toBe(path.join(allowed, 'ok.csv'));
    expect(refusal('~/secret.csv', [allowed], 'file', outside).message).toContain('outside the allowed folders');
  });
  it('~other/x and a/~/x are ordinary relative names (not found), never another user\'s home', () => {
    expect(refusal('~other/ok.csv', [allowed], 'file', allowed).message).toMatch(/not found/);
    expect(refusal('sub/~/deep.csv', [allowed], 'file', allowed).message).toMatch(/not found/);
    expect(refusal('~root/.profile', [allowed], 'file', allowed).message).toMatch(/not found/);
  });
});

describe.skipIf(!symlinksWork)('SR-P08: the same file reached by another route', () => {
  it('through an alias outside the allowed folder that leads to a file inside, because the real path is what counts (SPEC §11.1)', () => {
    const alias = path.join(base, 'alias');
    link(allowed, alias, 'dir');
    expect(resolveAllowedPath(path.join(alias, 'ok.csv'), 'file', { folders: [allowed] }).path).toBe(path.join(allowed, 'ok.csv'));
    expect(resolveAllowedPath(path.join(alias, 'sub'), 'folder', { folders: [allowed] }).path).toBe(path.join(allowed, 'sub'));
  });
  it('an alias that leads outside is still refused, as is one that does not exist', () => {
    const alias = path.join(base, 'alias-out');
    link(outside, alias, 'dir');
    expect(refusal(path.join(alias, 'secret.csv')).message).toContain('outside the allowed folders');
    expect(refusal(path.join(base, 'no-alias', 'x.csv')).message).toContain('outside the allowed folders');
  });
});

describe('SR-P08: case-insensitive file systems', () => {
  const insensitive = ((): boolean => {
    const probe = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-Case-'));
    try {
      return realpathSync.native(probe.replace('Case', 'case')) === realpathSync.native(probe);
    } catch {
      return false;
    } finally {
      rmSync(probe, { recursive: true, force: true });
    }
  })();
  it.skipIf(!insensitive)('a file given with another case than the allowed folder has is allowed; a path outside is still refused', () => {
    const differently = path.join(path.dirname(allowed), 'IN', 'ok.csv');
    expect(resolveAllowedPath(differently, 'file', { folders: [allowed] }).path.toLowerCase()).toBe(path.join(allowed, 'ok.csv').toLowerCase());
    expect(refusal(path.join(path.dirname(allowed), 'IN-PRIVATE', 'x.csv')).message).toContain('outside the allowed folders');
  });
  it.runIf(!insensitive)('this file system is case-sensitive: another case is another folder, and is refused (the case above runs on macOS and Windows)', () => {
    expect(refusal(path.join(path.dirname(allowed), 'IN', 'ok.csv')).message).toContain('outside the allowed folders');
  });
});

describe.skipIf(!symlinksWork)('SR-P09: an allowed folder that is itself a link', () => {
  it('files inside the real folder are readable through it, and files outside are not', () => {
    const alias = path.join(base, 'root-link');
    link(allowed, alias, 'dir');
    expect(resolveAllowedPath('ok.csv', 'file', { folders: [alias] }).path).toBe(path.join(allowed, 'ok.csv'));
    expect(resolveAllowedPath(path.join(alias, 'sub', 'deep.csv'), 'file', { folders: [alias] }).path).toBe(path.join(allowed, 'sub', 'deep.csv'));
    expect(refusal(path.join(outside, 'secret.csv'), [alias]).message).toContain('outside the allowed folders');
    expect(refusal('../outside/secret.csv', [alias]).message).toContain('outside the allowed folders');
  });
});

describe('SR-P10: MCP roots', () => {
  const uri = (folder: string) => `file://${folder.startsWith('/') ? '' : '/'}${folder.replaceAll('\\', '/')}`;
  it('a local file: URI becomes an allowed folder', () => {
    expect(foldersFromRoots({ roots: [{ uri: uri(allowed) }] })).toHaveLength(1);
    expect(realpathSync.native(foldersFromRoots({ roots: [{ uri: uri(allowed) }] })[0]!)).toBe(allowed);
  });
  it.each([['http://example.com/x'], ['https://example.com/'], ['ftp://example.com/x'], ['data:text/plain,x'], ['javascript:alert(1)'], ['relative/folder'], ['/etc'], ['..'], [''], ['file']])('%j is ignored', (u) => {
    expect(foldersFromRoots({ roots: [{ uri: u }] })).toEqual([]);
  });
  it.skipIf(process.platform === 'win32')('a file: URI with a host is ignored on a system with no network folders in file: form', () => {
    expect(foldersFromRoots({ roots: [{ uri: 'file://host/share/x' }] })).toEqual([]);
  });
  it.runIf(process.platform === 'win32')('on Windows a file: URI with a host is the folder of a network share, which the user\'s own client offered', () => {
    expect(foldersFromRoots({ roots: [{ uri: 'file://host/share/x' }] })).toEqual(['\\\\host\\share\\x']);
  });
  it('anything that is not a list of roots gives no folder, and a malformed list does not throw', () => {
    for (const value of [null, undefined, 5, 'x', {}, { roots: 5 }, { roots: [null, 5, {}, { uri: 5 }] }]) expect(foldersFromRoots(value)).toEqual([]);
  });
});
