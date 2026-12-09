/**
 * Setup input suite, round trips (Phase 4 criterion 4; SPEC §7.8, §13). The setup files `save_setup` writes are compared with the
 * hand-worked files of tests/expected/exports/setups.json, then loaded again: the run of the saved file equals the run of the inline
 * Setup, and a `.pramaan.json` written by the server loads with Pramaan's own setup-file code.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseSetupFile, setupOfFile } from '../../vendor/pramaan/src/setup/setup-file';
import { listFiles } from '../../src/tools/list-files';
import { mcpSetupFileSchema } from '../../src/setup-input';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/server/validators/ajv';
import { session, toolErrorOf } from '../support/session';
import { FULL_TOOLS, root } from '../support/tools';
import { copyScenarioFolder, setupFileOf } from '../support/scenario-folder';
import { tempFolder, write } from '../support/writes';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/exports/setups.json'), 'utf8'));
const cases = expected.cases as Record<string, any>;
const mcpSchema = JSON.parse(readFileSync(path.join(root, 'schemas/pramaan-mcp-setup.schema.json'), 'utf8'));
const validator = new AjvJsonSchemaValidator();

const cleanup: string[] = [];
afterEach(() => {
  for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const track = (dir: string) => {
  cleanup.push(dir);
  return dir;
};
const read = (file: string) => readFileSync(file, 'utf8');
const json = (file: string) => JSON.parse(read(file));

/** A folder holding clean.csv of each side as `a.csv` (Reference) and `b.csv` (Comparison): the folder of S-03. */
function abFolder(): string {
  const dir = track(tempFolder('ab'));
  cpSync(path.join(root, 'tests/data/differential/baseline/clean.csv'), path.join(dir, 'a.csv'));
  cpSync(path.join(root, 'tests/data/differential/candidate/clean.csv'), path.join(dir, 'b.csv'));
  return dir;
}
function crossFolder(): string {
  const dir = track(tempFolder('cross'));
  cpSync(path.join(root, 'tests/data/formats/cross/base'), dir, { recursive: true });
  return dir;
}
function twoExcel(): string {
  const dir = track(tempFolder('excel'));
  for (const name of ['Comparison.xlsx', 'Reference.xlsx']) cpSync(path.join(root, 'vendor/pramaan/test-data', name), path.join(dir, name));
  return dir;
}
function differential(): string {
  const dir = track(tempFolder('diff'));
  cpSync(path.join(root, 'tests/data/differential'), dir, { recursive: true });
  return dir;
}

const folderFor: Record<string, () => string> = { 'S-01': differential, 'S-02': twoExcel, 'S-03': abFolder, 'S-04': abFolder, 'S-05': crossFolder, 'S-06': abFolder, 'S-09': abFolder };

/** The run of a Setup: the whole structured result of compare, and every row of every section, without the run's own id. */
async function runOf(s: ReturnType<typeof session>, args: Parameters<ReturnType<typeof session>['compare']>[0]) {
  const compared = await s.compare(args);
  // `compare_pairs` says only that the server made the pairs; a saved Pramaan file names them, so the note is not part of the run.
  const { run_id, ...summary } = compared.structured as any;
  delete summary.next_step;
  delete summary.compare_pairs;
  const rows: unknown[] = [];
  for (const section of ['grid', 'exceptions', 'duplicates', 'data_issues', 'filtered_out'] as const) {
    let cursor: string | undefined;
    do {
      const page = s.results({ run_id, section: section as never, limit: 200, ...(cursor ? { cursor } : {}) } as never);
      const body = page.structured as any;
      rows.push(...body.rows);
      cursor = body.next_cursor ?? undefined;
    } while (cursor);
  }
  return { summary, rows };
}

describe.each(['S-01', 'S-02', 'S-03', 'S-04', 'S-05', 'S-09'])('%s', (id) => {
  const c = cases[id];
  it(`${c.title}: the file written`, () => {
    const dir = folderFor[id]!();
    if (id === 'S-09') mkdirSync(path.join(dir, 'out'));
    const s = session([dir], {}, FULL_TOOLS);
    const out = s.saveSetup({ ...c.call });
    expect(out.structured.path).toBe(path.join(dir, c.output.path));
    expect(out.structured.format).toBe(c.output.format);
    expect(out.structured.format_version).toBe(c.output.format_version);
    expect(out.structured.replaced).toBe(c.output.replaced);
    expect(json(out.structured.path)).toEqual(c.content);
    expect(read(out.structured.path)).toBe(`${JSON.stringify(c.content, null, 2)}\n`);
    if (c.output.format === 'pramaan-setup') {
      const parsed = parseSetupFile(read(out.structured.path));
      expect(parsed.ok).toBe(true);
    } else {
      expect(validator.getValidator(mcpSchema)(json(out.structured.path)).valid).toBe(true);
      expect(() => mcpSetupFileSchema.parse(json(out.structured.path))).not.toThrow();
    }
  });
});

describe('S-01 again: the same Setup saved twice', () => {
  it('replaces the file with the same bytes', () => {
    const c = cases['S-01'];
    const dir = differential();
    const s = session([dir], {}, FULL_TOOLS);
    const first = s.saveSetup({ ...c.call });
    const bytes = read(first.structured.path);
    const second = s.saveSetup({ ...c.call });
    expect(second.structured.path).toBe(first.structured.path);
    expect(second.structured.replaced).toBe(c.again.output.replaced);
    expect(read(second.structured.path)).toBe(bytes);
  });
});

describe('S-09: folder different from the files', () => {
  it('writes an MCP setup file in `out` with relative paths', () => {
    const c = cases['S-09'];
    const dir = abFolder();
    const out = path.join(dir, 'out');
    mkdirSync(out);
    const result = session([dir], {}, FULL_TOOLS).saveSetup({ ...c.call });
    expect(result.structured.path).toBe(path.join(out, 'b_vs_a.pramaan-mcp.json'));
    expect(json(result.structured.path)).toEqual(c.content);
  });
});

describe('S-02: Pramaan loads the file it wrote', () => {
  it('gives the engine Setup that a run of the same files uses', () => {
    const c = cases['S-02'];
    const dir = twoExcel();
    const s = session([dir], {}, FULL_TOOLS);
    const out = s.saveSetup({ ...c.call });
    const parsed = parseSetupFile(read(out.structured.path));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const setup = setupOfFile(parsed.setup);
      expect(setup.comparison.filters).toEqual([{ column: 'Status', condition: 'Not equal to', values: ['Cancelled'] }]);
      expect(setup.reference.filters).toEqual([{ column: 'Status', condition: 'Not equal to', values: ['Cancelled; Void'] }]);
      expect(setup.keyPairs).toEqual([{ comparison: 'Trade ID', reference: 'Trade ID' }]);
    }
  });
});

describe('round trips: the saved file gives the same run as the inline Setup', () => {
  for (const id of ['S-01', 'S-02', 'S-03', 'S-04', 'S-05'] as const) {
    it(`${id}: ${cases[id].title}`, async () => {
      const dir = folderFor[id]!();
      const s = session([dir], {}, FULL_TOOLS);
      const saved = s.saveSetup({ ...cases[id].call });
      const direct = await runOf(s, { setup: { ...cases[id].call.setup } });
      const reloaded = await runOf(s, { setup_file: saved.structured.path });
      expect(reloaded).toEqual(direct);
      const listing = listFiles({ folder: path.dirname(saved.structured.path) }, s.context, FULL_TOOLS).structured as any;
      const entry = listing.folders.flatMap((f: any) => f.setup_files).find((f: any) => f.name === path.basename(saved.structured.path));
      expect(entry?.format).toBe(saved.structured.format);
    });
  }

  it('S-08 round trip: the hand-written MCP file and the Pramaan file it saves give the same run', async () => {
    const dir = abFolder();
    const hand = write(dir, 'hand.pramaan-mcp.json', `${JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: { file: 'b.csv' }, reference: { file: 'a.csv' }, keyPairs: ['id'] }, null, 2)}\n`);
    const s = session([dir], {}, FULL_TOOLS);
    const before = read(hand);
    const saved = s.saveSetup({ setup_file: 'hand.pramaan-mcp.json' });
    const rest = { ...cases['S-08'].output };
    delete rest.path;
    expect(saved.structured).toMatchObject(rest);
    expect(saved.structured.path).toBe(path.join(dir, cases['S-08'].output.path));
    expect(read(hand)).toBe(before);
    expect(await runOf(s, { setup_file: saved.structured.path })).toEqual(await runOf(s, { setup_file: hand }));
  });
});

describe('S-04: the unnamed Compare Pairs stay unnamed after a reload', () => {
  it('compares `name` only, and column drift excludes `amount`', async () => {
    const dir = abFolder();
    const s = session([dir], {}, FULL_TOOLS);
    const saved = s.saveSetup({ ...cases['S-04'].call });
    const run = (await s.compare({ setup_file: saved.structured.path })).structured as any;
    expect(run.columns.map((c: any) => c.column)).toEqual(['name']);
    expect(run.column_drift.excluded).toEqual(['amount']);
  });
});

describe('S-06: the name of a Pramaan setup file', () => {
  const pramaanText = (dir: string, name: string) => {
    const s = session([dir], {}, FULL_TOOLS);
    // A Pramaan setup file for the same files, written by the server itself under another folder name.
    const other = tempFolder('seed');
    cleanup.push(other);
    cpSync(path.join(dir, 'a.csv'), path.join(other, 'a.csv'));
    cpSync(path.join(dir, 'b.csv'), path.join(other, 'b.csv'));
    const seed = session([other], {}, FULL_TOOLS).saveSetup({ ...cases['S-06'].call });
    writeFileSync(path.join(dir, name), read(seed.structured.path));
    return s;
  };
  const call = () => ({ ...cases['S-06'].call });
  const [none, one, many, mcpOnly, byContent] = cases['S-06'].rules as { name: string; replaced: boolean }[];

  it('Pramaan.pramaan.json when the folder holds none', () => {
    const dir = abFolder();
    const out = session([dir], {}, FULL_TOOLS).saveSetup(call());
    expect(path.basename(out.structured.path)).toBe(none!.name);
    expect(out.structured.replaced).toBe(none!.replaced);
  });
  it('the only setup file of the folder is replaced', () => {
    const dir = abFolder();
    const s = pramaanText(dir, 'old.pramaan.json');
    const out = s.saveSetup(call());
    expect(path.basename(out.structured.path)).toBe(one!.name);
    expect(out.structured.replaced).toBe(true);
  });
  it('Pramaan.pramaan.json when there is more than one', () => {
    const dir = abFolder();
    pramaanText(dir, 'one.pramaan.json');
    const s = pramaanText(dir, 'two.pramaan.json');
    const out = s.saveSetup(call());
    expect(path.basename(out.structured.path)).toBe(many!.name);
    expect(out.structured.replaced).toBe(false);
  });
  it('an MCP setup file does not count', () => {
    const dir = abFolder();
    write(dir, 'x.pramaan-mcp.json', `${JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: { file: 'b.csv' }, reference: { file: 'a.csv' }, keyPairs: ['id'] })}\n`);
    const out = session([dir], {}, FULL_TOOLS).saveSetup(call());
    expect(path.basename(out.structured.path)).toBe(mcpOnly!.name);
    expect(out.structured.replaced).toBe(false);
  });
  it('setup files are found by content, whatever the name', () => {
    const dir = abFolder();
    const s = pramaanText(dir, 'setup.json');
    const out = s.saveSetup(call());
    expect(path.basename(out.structured.path)).toBe(byContent!.name);
    expect(out.structured.replaced).toBe(true);
  });
});

describe('S-07: a Setup loaded from a setup file is saved back to that file', () => {
  it('rewrites run-RF-07.pramaan.json in Pramaan\'s layout, with the same Setup', () => {
    const work = track(copyScenarioFolder());
    const file = setupFileOf(work, 'RF-07');
    const before = parseSetupFile(read(file));
    expect(before.ok).toBe(true);
    const s = session([work], {}, FULL_TOOLS);
    const out = s.saveSetup({ setup_file: 'run-RF-07.pramaan.json' });
    expect(out.structured).toMatchObject({ path: file, format: 'pramaan-setup', format_version: 2, replaced: true });
    const after = parseSetupFile(read(file));
    expect(after.ok).toBe(true);
    if (before.ok && after.ok) expect(setupOfFile(after.setup)).toEqual(setupOfFile(before.setup));
  });
});

describe('what an existing file of the name is', () => {
  it('a file that is not a setup file is never overwritten', async () => {
    const dir = abFolder();
    const taken = write(dir, 'Pramaan.pramaan.json', 'not a setup');
    const s = session([dir], {}, FULL_TOOLS);
    // The only setup file rule does not apply to it (it is not one by content), so the name is the default, and it is taken.
    const message = await toolErrorOf(() => s.saveSetup({ ...cases['S-06'].call }));
    expect(message).toContain('not a setup file');
    expect(read(taken)).toBe('not a setup');
  });
  it('a setup file of the other format is never overwritten', async () => {
    const dir = abFolder();
    const taken = write(dir, 'Pramaan.pramaan.json', `${JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: { file: 'b.csv' }, reference: { file: 'a.csv' }, keyPairs: ['id'] })}\n`);
    const bytes = read(taken);
    // Found by content, the file is an MCP setup file; this Setup is saved as a Pramaan setup file, under the name the file has.
    const message = await toolErrorOf(() => session([dir], {}, FULL_TOOLS).saveSetup({ ...cases['S-06'].call, file_name: 'Pramaan' }));
    expect(message).toContain('will not overwrite a setup file of the other format');
    expect(read(taken)).toBe(bytes);
  });
  it('a file_name with folders is refused', async () => {
    const s = session([abFolder()], {}, FULL_TOOLS);
    expect(await toolErrorOf(() => s.saveSetup({ ...cases['S-06'].call, file_name: '../x' }))).toContain('plain file name');
  });
  it('the files a Setup names are never written', () => {
    const dir = abFolder();
    const before = [read(path.join(dir, 'a.csv')), read(path.join(dir, 'b.csv'))];
    const s = session([dir], {}, FULL_TOOLS);
    s.saveSetup({ ...cases['S-06'].call });
    s.saveSetup({ ...cases['S-04'].call });
    expect([read(path.join(dir, 'a.csv')), read(path.join(dir, 'b.csv'))]).toEqual(before);
    expect(readdirSync(dir).sort()).toEqual(['Pramaan.pramaan.json', 'a.csv', 'b.csv', 'b_vs_a.pramaan-mcp.json']);
    expect(existsSync(path.join(dir, 'Pramaan.pramaan.json'))).toBe(true);
  });
});
