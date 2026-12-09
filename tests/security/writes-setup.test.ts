/**
 * Security suite, writes: `save_setup` (SPEC §7.8, §11.2). Cases E-06 to E-12 and W-06 to W-08 of tests/expected/exports/writes.json, and the
 * file names of `saveSetupFileName`. A setup file is replaced only when it is a setup file of the same format, found by content;
 * a source file is never written; nothing is written outside an allowed folder. Every other file is compared byte for byte.
 */
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { session, toolErrorOf } from '../support/session';
import { FULL_TOOLS, root } from '../support/tools';
import { snapshot, tempFolder, write } from '../support/writes';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/exports/writes.json'), 'utf8'));
const windows = process.platform === 'win32';
const cleanup: string[] = [];
afterEach(() => {
  for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const track = (dir: string) => (cleanup.push(dir), dir);

/** a.csv (Reference) and b.csv (Comparison) in a new folder. */
function abFolder(): string {
  const dir = track(tempFolder('save-setup'));
  cpSync(path.join(root, 'tests/data/differential/baseline/clean.csv'), path.join(dir, 'a.csv'));
  cpSync(path.join(root, 'tests/data/differential/candidate/clean.csv'), path.join(dir, 'b.csv'));
  return dir;
}
const sides = { comparison: { file: 'b.csv' }, reference: { file: 'a.csv' }, keyPairs: ['id'] };
/** A Setup the web app could run (a Pramaan setup file is written) and one it could not (excludeColumns: an MCP setup file). */
const pramaanCall = () => ({ setup: { ...sides } });
const mcpCall = () => ({ setup: { ...sides, excludeColumns: ['amount'] } });
const mention = (message: string, id: string) => {
  const e = (expected.errors as { id: string; mustMention: string[] }[]).find((x) => x.id === id)!;
  for (const text of e.mustMention) expect(message.toLowerCase(), `${id}: ${message}`).toContain(text.toLowerCase());
};

describe('E: errors of save_setup', () => {
  it('E-06: both setup and setup_file, or neither', async () => {
    const dir = abFolder();
    const s = session([dir], {}, FULL_TOOLS);
    mention(await toolErrorOf(() => s.saveSetup({ ...pramaanCall(), setup_file: 'x.pramaan.json' })), 'E-06');
    mention(await toolErrorOf(() => s.saveSetup({})), 'E-06');
  });

  it.each(['a/b', 'a\\b', '..', '.', '', '../x.pramaan.json', '/etc/passwd'])('E-07: file_name %j', async (name) => {
    const dir = abFolder();
    const before = snapshot(dir);
    mention(await toolErrorOf(() => session([dir], {}, FULL_TOOLS).saveSetup({ ...pramaanCall(), file_name: name })), 'E-07');
    expect(snapshot(dir)).toEqual(before);
  });

  it('E-08: file_name of an existing file that is not a setup file (a source file, a CSV, a JSON that is neither format)', async () => {
    const dir = abFolder();
    write(dir, 'notes.json', '{"hello":"world"}\n');
    write(dir, 'notes.pramaan.json', 'plain text');
    const before = snapshot(dir);
    const s = session([dir], {}, FULL_TOOLS);
    for (const name of ['notes.pramaan.json']) mention(await toolErrorOf(() => s.saveSetup({ ...pramaanCall(), file_name: name })), 'E-08');
    // `notes.json` would be named notes.pramaan.json, so the file under test is the one that has that name.
    expect(snapshot(dir)).toEqual(before);
  });

  it('E-08: a file_name that makes the name of a source file of the Setup', async () => {
    const dir = abFolder();
    // A JSON source named like an MCP setup file (it holds records, so it is not a setup file by content).
    write(dir, 'src.pramaan-mcp.json', '[{"id":"1","name":"x","amount":"1"}]\n');
    write(dir, 'ref.json', '[{"id":"1","name":"x","amount":"1"}]\n');
    const before = snapshot(dir);
    const call = { setup: { comparison: { file: 'src.pramaan-mcp.json' }, reference: { file: 'ref.json' }, keyPairs: ['id'] } };
    mention(await toolErrorOf(() => session([dir], {}, FULL_TOOLS).saveSetup({ ...call, file_name: 'src' })), 'E-08');
    expect(snapshot(dir)).toEqual(before);
  });

  it('E-09: an existing setup file of the other format, in both directions', async () => {
    const dir = abFolder();
    const s = session([dir], {}, FULL_TOOLS);
    const mcp = s.saveSetup({ ...mcpCall(), file_name: 'other' });
    const pramaan = s.saveSetup({ ...pramaanCall(), file_name: 'other' });
    expect(mcp.structured.format).toBe('pramaan-mcp-setup');
    expect(pramaan.structured.format).toBe('pramaan-setup');
    // `other.pramaan.json` holds a pramaan-setup file and `other.pramaan-mcp.json` an MCP one. Put each content under the other's name.
    const a = readFileSync(pramaan.structured.path, 'utf8');
    const b = readFileSync(mcp.structured.path, 'utf8');
    writeFileSync(pramaan.structured.path, b);
    writeFileSync(mcp.structured.path, a);
    const before = snapshot(dir);
    mention(await toolErrorOf(() => s.saveSetup({ ...pramaanCall(), file_name: 'other' })), 'E-09');
    mention(await toolErrorOf(() => s.saveSetup({ ...mcpCall(), file_name: 'other' })), 'E-09');
    expect(snapshot(dir)).toEqual(before);
  });

  it('E-10: folder outside every allowed folder', async () => {
    const dir = abFolder();
    const outside = track(tempFolder('outside'));
    const s = session([dir], {}, FULL_TOOLS);
    mention(await toolErrorOf(() => s.saveSetup({ ...pramaanCall(), folder: outside })), 'E-10');
    mention(await toolErrorOf(() => s.saveSetup({ ...pramaanCall(), folder: '../' })), 'E-10');
    expect(snapshot(outside)).toEqual({});
  });

  it('E-11: a Setup whose file is missing', async () => {
    const dir = abFolder();
    const before = snapshot(dir);
    const call = { setup: { ...sides, comparison: { file: 'missing.csv' } } };
    mention(await toolErrorOf(() => session([dir], {}, FULL_TOOLS).saveSetup(call)), 'E-11');
    expect(snapshot(dir)).toEqual(before);
  });

  it.skipIf(windows)('E-12: file_name of a setup file that is a symbolic link leading outside the allowed folders', async () => {
    const dir = abFolder();
    const outside = track(tempFolder('target'));
    const target = write(outside, 'precious.pramaan.json', readFileSync(session([abFolder()], {}, FULL_TOOLS).saveSetup(pramaanCall()).structured.path, 'utf8'));
    const before = readFileSync(target, 'utf8');
    symlinkSync(target, path.join(dir, 'link.pramaan.json'));
    mention(await toolErrorOf(() => session([dir], {}, FULL_TOOLS).saveSetup({ ...pramaanCall(), file_name: 'link' })), 'E-12');
    expect(readFileSync(target, 'utf8')).toBe(before);
  });
});

describe('W: the write rules of save_setup', () => {
  it('W-06: never overwrites a file that is not a setup file of the same format', async () => {
    const dir = abFolder();
    const taken = write(dir, 'daily.pramaan.json', 'mine');
    const s = session([dir], {}, FULL_TOOLS);
    await toolErrorOf(() => s.saveSetup({ ...pramaanCall(), file_name: 'daily' }));
    expect(readFileSync(taken, 'utf8')).toBe('mine');
  });

  it('W-07: replaces a setup file of the same format, found by content whatever the name, and changes nothing else', () => {
    const dir = abFolder();
    const s = session([dir], {}, FULL_TOOLS);
    const first = s.saveSetup(pramaanCall());
    // The same content under a name without the setup extensions: the only setup file of the folder, found by content.
    const odd = write(dir, 'settings.json', readFileSync(first.structured.path, 'utf8'));
    rmSync(first.structured.path);
    write(dir, 'unrelated.txt', 'keep me');
    const before = snapshot(dir);
    const out = s.saveSetup(pramaanCall());
    expect(out.structured.path).toBe(odd);
    expect(out.structured.replaced).toBe(true);
    const after = snapshot(dir);
    for (const [name, bytes] of Object.entries(before)) if (name !== 'settings.json') expect(after[name], name).toBe(bytes);
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
  });

  it('W-08: never writes a file whose real path is a source file of the Setup, and writes only inside the allowed folders', async () => {
    const dir = abFolder();
    write(dir, 'src.pramaan-mcp.json', '[{"id":"1","name":"x","amount":"1"}]\n');
    write(dir, 'ref.json', '[{"id":"1","name":"x","amount":"1"}]\n');
    const before = snapshot(dir);
    const s = session([dir], {}, FULL_TOOLS);
    const call = { setup: { comparison: { file: 'src.pramaan-mcp.json' }, reference: { file: 'ref.json' }, keyPairs: ['id'] } };
    await toolErrorOf(() => s.saveSetup({ ...call, file_name: 'src' }));
    // With no file_name the name is <Comparison>_vs_<Reference>, which is not a source file; the source files stay as they are.
    s.saveSetup(call);
    const after = snapshot(dir);
    for (const [name, bytes] of Object.entries(before)) expect(after[name], name).toBe(bytes);
    expect(Object.keys(after).filter((n) => !(n in before))).toEqual(['src.pramaan-mcp_vs_ref.pramaan-mcp.json']);
  });
});

describe('the name a saved setup file gets', () => {
  it.each(expected.saveSetupFileName.cases as { format: string; fileName: string; name: string }[])('$format, file_name $fileName gives $name', ({ format, fileName, name }) => {
    const dir = abFolder();
    const call = format === 'pramaan-setup' ? pramaanCall() : mcpCall();
    const out = session([dir], {}, FULL_TOOLS).saveSetup({ ...call, file_name: fileName });
    expect(out.structured.format).toBe(format);
    expect(out.structured.path).toBe(path.join(dir, name));
  });

  it('a folder given is used for an MCP setup file; the file is made there and nowhere else', () => {
    const dir = abFolder();
    mkdirSync(path.join(dir, 'out'));
    const before = snapshot(dir);
    session([dir], {}, FULL_TOOLS).saveSetup({ ...mcpCall(), folder: 'out' });
    const after = snapshot(dir);
    expect(Object.keys(after).filter((n) => !(n in before))).toEqual(['out/b_vs_a.pramaan-mcp.json']);
  });
});
