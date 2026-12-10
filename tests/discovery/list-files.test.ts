/**
 * Phase 1 criterion 2 for list_files: the listing of Pramaan's own test data and of a folder built from the description
 * in tests/expected/discovery/list-files.json (SPEC §7.1), with structured content that validates against the output schema.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listFilesOutput } from '../../src/schemas';
import { listFiles } from '../../src/tools/list-files';
import { ALL_TOOLS, context, root } from '../support/tools';
import { writeWorkbook } from '../support/workbook';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/discovery/list-files.json'), 'utf8'));
const describeSpec = JSON.parse(readFileSync(path.join(root, 'tests/expected/discovery/describe.json'), 'utf8'));
const TABLES_PER_FILE = 20;

function entriesOf(result: ReturnType<typeof listFiles>) {
  const structured = listFilesOutput.parse(result.structured);
  return structured;
}

describe('list_files on Pramaan test data', () => {
  const spec = expected.pramaanTestData;
  const folder = path.join(root, spec.folder);
  const out = listFiles({ folder }, context([root]), ALL_TOOLS);
  const structured = entriesOf(out);
  const files = structured.folders[0]!.files;

  it('validates against the output schema and names the folder as a real path', () => {
    expect(structured.folders).toHaveLength(1);
    expect(structured.folders[0]!.folder).toBe(realpathSync.native(folder));
  });

  it('lists the files in order, with format and tables', () => {
    expect(files.map((f) => f.name)).toEqual(spec.files.map((f: unknown[]) => f[0]));
    const in01 = JSON.parse(readFileSync(path.join(folder, 'expected/IN-01.json'), 'utf8')).assertions.find((a: { type: string }) => a.type === 'workbookSheets').sheets as string[];
    spec.files.forEach(([name, format, tables]: [string, string, string[] | string | null], i: number) => {
      const file = files[i]!;
      expect(file.name).toBe(name);
      expect(file.format).toBe(format);
      expect(path.isAbsolute(file.path)).toBe(true);
      if (name in spec.unreadable) {
        expect(file.unreadable).toBe(spec.unreadable[name]);
        expect(file.tables).toBeNull();
        return;
      }
      expect(file.unreadable).toBeUndefined();
      if (tables === 'IN-01 sheets') {
        expect(file.tables_total).toBe(in01.length);
        expect(file.tables).toEqual(in01.slice(0, TABLES_PER_FILE));
      } else if (tables !== null) {
        expect(file.tables).toEqual(tables);
        expect(file.tables_total).toBe(tables.length);
      }
    });
  });

  it('lists none of the names a folder listing ignores', () => {
    const names = new Set(files.map((f) => f.name));
    for (const name of spec.notListed) expect(names.has(name)).toBe(false);
    expect(out.text).not.toContain('README.md');
  });

  it('names the sub-folders, with their paths, without listing their files (1.1.0)', () => {
    const folderPath = structured.folders[0]!.folder;
    expect(structured.folders[0]!.subfolders).toEqual(spec.subfolders.map((name: string) => ({ name, path: path.join(folderPath, name) })));
    expect(structured.folders[0]!.subfolders_total).toBe(spec.subfolders.length);
  });

  it('lists the setup files, found by content', () => {
    expect(structured.folders[0]!.setup_files.map(({ name, format, comparison, reference }) => ({ name, format, comparison: { file: comparison.file, sheet: comparison.sheet }, reference: { file: reference.file, sheet: reference.sheet } }))).toEqual(
      spec.setupFiles,
    );
  });

  it('says in text what the structured content says', () => {
    expect(out.text).toContain('Comparison.csv');
    expect(out.text).toContain("Can't read this file");
    expect(out.structured).toMatchObject({ total: files.length + structured.folders[0]!.setup_files.length, returned: files.length + structured.folders[0]!.setup_files.length, next_cursor: null, budget_limited: false });
  });
});

describe('list_files on a built folder', () => {
  const spec = expected.builtFolder;
  let dir: string;
  beforeAll(() => {
    dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-list-')));
    for (const [name, text] of Object.entries(spec.textFiles as Record<string, string>)) writeFileSync(path.join(dir, name), text);
    writeWorkbook(path.join(dir, 'a.xlsx'), describeSpec.workbook.sheets);
    for (const [sub, names] of Object.entries(spec.extraFolders as Record<string, string[]>)) {
      mkdirSync(path.join(dir, sub));
      for (const name of names) writeFileSync(path.join(dir, sub, name), 'k\n1\n');
    }
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  // The expectation file gives a limit of 100 bytes for this folder and also expects the workbook (several KB) to be
  // listed with its sheets: both cannot hold. It is not changed (SPEC §18.2 G7); the report raises it. The folder is
  // listed twice: at the default limit for formats and tables, and at 100 bytes for the size-limit reason.
  const run = (maxFileBytes?: number) => listFiles({ folder: dir }, context([dir], maxFileBytes === undefined ? {} : { maxFileBytes }), ALL_TOOLS);

  it('lists each format with its tables, and the reason a file is unreadable', () => {
    const files = entriesOf(run()).folders[0]!.files;
    expect(files.map((f) => f.name)).toEqual(spec.expectedFiles.map((f: unknown[]) => f[0]));
    spec.expectedFiles.forEach(([name, format, tables]: [string, string, string[] | null], i: number) => {
      expect(files[i]!.format).toBe(format);
      if (tables !== null) expect(files[i]!.tables).toEqual(tables);
      if (name in spec.unreadable && name !== 'big.csv') {
        expect(files[i]!.unreadable).toBe(spec.unreadable[name]);
        expect(files[i]!.tables).toBeNull();
      }
    });
  });

  it('refuses a file over the size limit before reading it, with a reason that names the size limit', () => {
    const files = entriesOf(run(100)).folders[0]!.files;
    const big = files.find((f) => f.name === 'big.csv')!;
    expect(big.tables).toBeNull();
    expect(big.unreadable).toContain('size limit');
    expect(files.find((f) => f.name === 'a.xlsx')!.unreadable).toContain('size limit');
    expect(files.find((f) => f.name === 'b.csv')!.tables).toEqual(['b']);
  });

  it('lists setup files of both formats, by content, and nothing the folder listing ignores', () => {
    const result = entriesOf(run());
    expect(result.folders[0]!.setup_files.map(({ name, format, comparison, reference }) => ({ name, format, comparison, reference }))).toEqual(spec.expectedSetupFiles);
    const names = [...result.folders[0]!.files.map((f) => f.name), ...result.folders[0]!.setup_files.map((f) => f.name)];
    for (const name of spec.notListed) expect(names).not.toContain(name);
  });

  it('names the sub-folders but not their files, and leaves out hidden ones (1.1.0)', () => {
    const out = run();
    const result = entriesOf(out);
    expect(result.folders[0]!.subfolders).toEqual(spec.expectedSubfolders.map((name: string) => ({ name, path: path.join(dir, name) })));
    expect(result.folders[0]!.subfolders_total).toBe(spec.expectedSubfolders.length);
    for (const mustContain of expected.subfolderText.mustContain) expect(out.text).toContain(mustContain);
    for (const name of spec.expectedSubfolders) expect(out.text).toContain(name);
    expect(out.text).not.toContain('.hidden-dir');
    expect(result.next_step).toContain('list_files');
  });

  it('lists every allowed folder when none is named', () => {
    const result = entriesOf(listFiles({}, context([dir, path.join(root, 'tests/data/discovery/describe')]), ALL_TOOLS));
    expect(result.folders.map((f) => f.folder)).toEqual([dir, realpathSync.native(path.join(root, 'tests/data/discovery/describe'))]);
  });
});

describe('list_files sub-folder cap (1.1.0)', () => {
  const spec = expected.subfolderCap;
  let dir: string;
  beforeAll(() => {
    dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-subs-')));
    for (let i = 0; i < spec.made; i += 1) mkdirSync(path.join(dir, `d${String(i).padStart(2, '0')}`));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('names the first sub-folders by name, gives the total, and still shows a folder with no files', () => {
    const out = listFiles({ folder: dir }, context([dir]), ALL_TOOLS);
    const result = entriesOf(out);
    expect(result.folders).toHaveLength(1);
    expect(result.folders[0]!.files).toEqual([]);
    expect(result.folders[0]!.subfolders.map((sub) => sub.name)).toEqual(spec.expectedNames);
    expect(result.folders[0]!.subfolders).toHaveLength(spec.cap);
    expect(result.folders[0]!.subfolders_total).toBe(spec.expectedTotal);
    expect(out.text).toContain(`(${spec.expectedTotal} in all)`);
  });

  it('shows a folder that has only sub-folders alongside one with files, when no folder is named', () => {
    const files = path.join(root, 'tests/data/discovery/describe');
    const result = entriesOf(listFiles({}, context([files, dir]), ALL_TOOLS));
    expect(result.folders.map((f) => f.folder)).toEqual([realpathSync.native(files), dir]);
    expect(result.folders[1]!.subfolders_total).toBe(spec.expectedTotal);
  });
});
