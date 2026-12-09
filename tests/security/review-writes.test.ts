/**
 * Security review, writes (Phase 6 criterion 4; SPEC §11.2, §7.7, §7.8). Cases SR-W01 to SR-W09 of tests/expected/packaging/security.json.
 * The Phase 4 suites (writes.test.ts, writes-setup.test.ts) cover the never-overwrite rule and the source-file rule; this one adds links
 * at the name an export would take, links as the export folder, the file_name argument, a setup file that is not one, the size of the file
 * save_setup looks at, formula injection in the Excel export and the command-line `--out`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors';
import { createNumberedFile } from '../../src/writes';
import { session } from '../support/session';
import { FULL_TOOLS, root } from '../support/tools';
import { snapshot, tempFolder, write } from '../support/writes';

const symlinksWork = ((): boolean => {
  const probe = tempFolder('link-probe');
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
const link = (target: string, at: string, type: 'file' | 'dir' = 'file') => symlinkSync(target, at, type === 'dir' && process.platform === 'win32' ? 'junction' : type);
const CSV = 'id,name\n1,a\n2,b\n';
const setupOf = (comparison = 'c.csv', reference = 'r.csv') => ({ comparison: { file: comparison }, reference: { file: reference }, keyPairs: ['id'] });

let work: string;
let outside: string;
let allowed: string;
beforeAll(() => {
  work = tempFolder('review-writes');
  allowed = path.join(work, 'allowed');
  outside = path.join(work, 'outside');
  mkdirSync(allowed);
  mkdirSync(outside);
  write(allowed, 'c.csv', CSV);
  write(allowed, 'r.csv', 'id,name\n1,a\n2,c\n');
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe.skipIf(!symlinksWork)('SR-W02: a link at the name an export would take', () => {
  it('a dangling link is a taken name: the next name is used, and nothing is written through the link', () => {
    const dir = path.join(allowed, 'w02a');
    mkdirSync(dir);
    const target = path.join(outside, 'new.xlsx');
    link(target, path.join(dir, 'out.xlsx'));
    const name = createNumberedFile(dir, 'out', 'xlsx', 'DATA');
    expect(name).toBe('out_2.xlsx');
    expect(existsSync(target)).toBe(false);
    expect(readFileSync(path.join(dir, name), 'utf8')).toBe('DATA');
  });
  it('a link to an existing file outside is a taken name: that file is unchanged', () => {
    const dir = path.join(allowed, 'w02b');
    mkdirSync(dir);
    const target = write(outside, 'precious.xlsx', 'PRECIOUS');
    link(target, path.join(dir, 'out.xlsx'));
    link(target, path.join(dir, 'out_2.xlsx'));
    expect(createNumberedFile(dir, 'out', 'xlsx', 'DATA')).toBe('out_3.xlsx');
    expect(readFileSync(target, 'utf8')).toBe('PRECIOUS');
  });
  it('a link to a folder at the name is also a taken name', () => {
    const dir = path.join(allowed, 'w02c');
    mkdirSync(dir);
    link(outside, path.join(dir, 'out.xlsx'), 'dir');
    expect(createNumberedFile(dir, 'out', 'xlsx', 'DATA')).toBe('out_2.xlsx');
    expect(readdirSync(outside).filter((n) => n === 'DATA')).toEqual([]);
  });
});

describe.skipIf(!symlinksWork)('SR-W03: an export folder that is a link to a folder outside', () => {
  it('export_results and save_setup refuse it, and write nothing outside', async () => {
    link(outside, path.join(allowed, 'out'), 'dir');
    const before = snapshot(outside);
    const s = session([allowed], {}, FULL_TOOLS);
    const run = await s.compare({ setup: setupOf() });
    await expect(s.exportResults({ run_id: run.structured.run_id!, format: 'xlsx', folder: 'out' })).rejects.toThrow(/outside the allowed folders/);
    await expect(s.exportResults({ run_id: run.structured.run_id!, format: 'json', folder: path.join(allowed, 'out') })).rejects.toThrow(/outside the allowed folders/);
    expect(() => s.saveSetup({ setup: setupOf(), folder: 'out' })).toThrow(/outside the allowed folders/);
    expect(snapshot(outside)).toEqual(before);
  });
});

describe('SR-W04: save_setup file_name', () => {
  const folder = () => path.join(allowed, 'w04');
  beforeAll(() => mkdirSync(folder()));
  const attempt = (file_name: string) => session([allowed], {}, FULL_TOOLS).saveSetup({ setup: setupOf(), folder: 'w04', file_name } as never);
  const names = () => readdirSync(folder()).sort();

  it.each([
    ['../x.pramaan.json'],
    ['..\\x.pramaan.json'],
    ['/tmp/x.pramaan.json'],
    ['C:\\x.pramaan.json'],
    ['sub/x.pramaan.json'],
    ['x\u0000.pramaan.json'],
    ['x\n.pramaan.json'],
    ['..'],
    ['.'],
    [''],
    ['a:b.pramaan.json'],
    ['x.pramaan.json::$DATA'],
    ['con.pramaan.json'],
    ['NUL'],
    ['com1.json'],
    ['lpt9'],
    ['x<y'],
    ['x|y'],
    ['x?'],
    ['x*'],
    ['x"'],
    ['trailing.'],
    ['trailing '],
  ])('%j is a tool error that names the rule, and nothing is written', (file_name) => {
    let error: unknown;
    try {
      attempt(file_name);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ToolError);
    expect((error as Error).message).toContain('file_name must be a plain file name');
    expect(names()).toEqual([]);
  });

  it('a plain name gets the ending of the format written, so every file written is a setup file (the three kinds of SPEC §11.2)', () => {
    for (const name of ['daily', 'x.sh', 'x.csv', 'x.pramaan.json', 'X.PRAMAAN-MCP.JSON']) {
      const out = attempt(name).structured;
      expect(out.path).toMatch(/\.pramaan(-mcp)?\.json$/i);
      expect(path.dirname(out.path)).toBe(folder());
    }
    for (const file of names()) expect(file).toMatch(/\.pramaan(-mcp)?\.json$/i);
    expect(names().some((n) => /\.(sh|csv|exe)$/i.test(n))).toBe(false);
  });
});

describe('SR-W05 and SR-W06: a file at the name that is not a setup file', () => {
  const dir = () => path.join(allowed, 'w05');
  beforeAll(() => mkdirSync(dir()));
  const save = (file_name: string, folder = 'w05') => session([allowed], {}, FULL_TOOLS).saveSetup({ setup: setupOf(), folder, file_name } as never);

  it('an existing spreadsheet, text file or empty file at the name is never replaced', () => {
    for (const [name, content] of [['sheet.pramaan-mcp.json', 'PK\u0003\u0004 not json'], ['text.pramaan-mcp.json', 'hello'], ['empty.pramaan-mcp.json', ''], ['other.pramaan-mcp.json', '{"format":"something-else"}'], ['array.pramaan-mcp.json', '[1,2]']] as const) {
      write(dir(), name, content);
      expect(() => save(name), name).toThrow(/already exists and is not a setup file/);
      expect(readFileSync(path.join(dir(), name), 'utf8')).toBe(content);
    }
  });
  it('a setup file of the other format is not replaced either', () => {
    const name = 'format.pramaan-mcp.json';
    const content = JSON.stringify({ format: 'pramaan-setup', version: 1 });
    write(dir(), name, content);
    expect(() => save(name)).toThrow(/will not overwrite a setup file of the other format/);
    expect(readFileSync(path.join(dir(), name), 'utf8')).toBe(content);
  });
  it.skipIf(!symlinksWork)('a link to a setup file outside the allowed folders is refused, and that file is unchanged', () => {
    const target = write(outside, 'real.pramaan-mcp.json', JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: { file: 'a.csv' }, reference: { file: 'b.csv' }, keyPairs: ['id'] }));
    link(target, path.join(dir(), 'linked.pramaan-mcp.json'));
    const before = readFileSync(target, 'utf8');
    expect(() => save('linked.pramaan-mcp.json')).toThrow(/outside the allowed folders/);
    expect(readFileSync(target, 'utf8')).toBe(before);
    expect(lstatSync(path.join(dir(), 'linked.pramaan-mcp.json')).isSymbolicLink()).toBe(true);
  });
  it('a very large file at the name is refused without being read into memory (SR-W06)', () => {
    const file = path.join(dir(), 'huge.pramaan-mcp.json');
    writeFileSync(file, '{"format":"pramaan-mcp-setup"');
    truncateSync(file, 300 * 1024 * 1024); // a sparse file: it costs no disk, and reading it whole would cost 300 MB
    const started = Date.now();
    expect(() => save('huge.pramaan-mcp.json')).toThrow(/not a setup file/);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe('SR-W08: formula injection through the Excel export', () => {
  const dangerous = ['=1+1', '+SUM(A1)', '-2+3', '@SUM(1)', '=HYPERLINK("http://example.com","y")', '=cmd|\' /C calc\'!A0', '\t=1+1', '0=1'];
  it('every value that starts like a formula is a text cell with no formula in the exported workbook', async () => {
    const dir = tempFolder('formula');
    const rows = (suffix: string) => ['id,v', ...dangerous.map((v, i) => `${i + 1},"${v.replaceAll('"', '""')}${suffix}"`)].join('\n') + '\n';
    write(dir, 'c.csv', rows('x'));
    write(dir, 'r.csv', rows('y'));
    const s = session([dir], {}, FULL_TOOLS);
    const run = await s.compare({ setup: setupOf() });
    expect(run.structured.summary!.all_match_false).toBe(dangerous.length);
    const exported = await s.exportResults({ run_id: run.structured.run_id!, format: 'xlsx' });
    const zip = await JSZip.loadAsync(readFileSync(exported.structured.path));
    const sheets = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f));
    expect(sheets.length).toBeGreaterThanOrEqual(5);
    let seen = 0;
    for (const sheet of sheets) {
      const xml = await zip.file(sheet)!.async('string');
      expect(xml, sheet).not.toMatch(/<f[ >\/]/);
      expect(xml, sheet).not.toMatch(/t="e"/);
      if (xml.includes('SUM(A1)') || xml.includes('SUM(1)')) seen++;
    }
    const strings = (await zip.file('xl/sharedStrings.xml')?.async('string')) ?? '';
    expect(seen > 0 || strings.includes('SUM(A1)')).toBe(true);
    expect(await zip.file('xl/calcChain.xml')?.async('string')).toBeUndefined();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('SR-W09: the command line writes only into --out', () => {
  it('a name made from the files lands in --out, and nowhere else', () => {
    const dir = tempFolder('cli-out');
    mkdirSync(path.join(dir, 'in'));
    mkdirSync(path.join(dir, 'reports'));
    write(dir, 'in/c.csv', CSV);
    write(dir, 'in/r.csv', 'id,name\n1,a\n2,c\n');
    write(dir, 'in/s.pramaan-mcp.json', JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: { file: 'c.csv' }, reference: { file: 'r.csv' }, keyPairs: ['id'] }));
    const before = snapshot(dir);
    const out = spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), 'compare', '--setup', 'in/s.pramaan-mcp.json', '--export', 'json', '--out', 'reports'], { cwd: dir, encoding: 'utf8' });
    expect(out.status, out.stderr).toBe(1);
    const after = snapshot(dir);
    const added = Object.keys(after).filter((f) => !(f in before));
    expect(added).toHaveLength(1);
    expect(added[0]!.startsWith('reports/') || added[0]!.startsWith(`reports${path.sep}`)).toBe(true);
    expect(Object.keys(before).every((f) => after[f] === before[f])).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
  it('an --out that is outside the working folder is the allowed folder of that run, and nothing leaks to a sibling', () => {
    const dir = tempFolder('cli-out2');
    const elsewhere = tempFolder('cli-elsewhere');
    write(dir, 'c.csv', CSV);
    write(dir, 'r.csv', 'id,name\n1,a\n2,c\n');
    write(dir, 's.pramaan-mcp.json', JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: { file: 'c.csv' }, reference: { file: 'r.csv' }, keyPairs: ['id'] }));
    const out = spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), 'compare', '--setup', 's.pramaan-mcp.json', '--export', 'json', '--out', elsewhere], { cwd: dir, encoding: 'utf8' });
    expect(out.status, out.stderr).toBe(1);
    expect(readdirSync(elsewhere)).toHaveLength(1);
    expect(readdirSync(dir).sort()).toEqual(['c.csv', 'r.csv', 's.pramaan-mcp.json']);
    rmSync(dir, { recursive: true, force: true });
    rmSync(elsewhere, { recursive: true, force: true });
  });
});
