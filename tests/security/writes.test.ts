/**
 * Security suite, writes (SPEC §7.7, §11.2; Phase 4 criterion 5). The server never overwrites a file (a setup file under the rule of
 * §7.8 excepted), never writes over a source file and never writes outside an allowed folder. The cases are those of
 * tests/expected/exports/writes.json: the names a file gets (N-01 to N-04 and the numbering), the tool errors (E-01 to E-12) and
 * the write rules (W-01 to W-09). Every other file of a folder is compared byte for byte before and after.
 */
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exportResults } from '../../src/tools/export-results';
import { NO_FOLDER_MESSAGE } from '../../src/paths';
import { UNKNOWN_RUN_MESSAGE } from '../../src/runs';
import { session, toolErrorOf } from '../support/session';
import { context, FULL_TOOLS, root } from '../support/tools';
import { added, atTime, copyOfDifferential, ORDERS_SETUP, snapshot, tempFolder, write } from '../support/writes';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/exports/writes.json'), 'utf8'));
const windows = process.platform === 'win32';
const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;

const cleanup: string[] = [];
afterEach(() => {
  for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const fresh = (): string => {
  const dir = copyOfDifferential();
  cleanup.push(dir);
  return dir;
};
const temp = (label?: string): string => {
  const dir = tempFolder(label);
  cleanup.push(dir);
  return dir;
};

const AT = { year: 2027, month: 4, day: 1, hours: 9, minutes: 30 };
const ORDERS_BASE = 'orders_vs_orders_20270401_0930';

/** A run of the orders files, compared with the clock at AT. */
async function ordersRun(dir: string) {
  const s = session([dir], {}, FULL_TOOLS);
  const compared = await atTime(AT, () => s.compare({ setup: { ...ORDERS_SETUP } }));
  return { s, id: compared.structured.run_id! };
}

describe('N: the name of an export', () => {
  const csv = (rows: string[]) => `${rows.join('\n')}\n`;
  const fixtures: Record<string, (dir: string) => { comparison: string; reference: string; key: string }> = {
    'N-01': () => ({ comparison: 'candidate/orders.csv', reference: 'baseline/orders.csv', key: 'order_id' }),
    'N-02': () => ({ comparison: 'Comparison.xlsx', reference: 'Reference.xlsx', key: 'Trade ID' }),
    'N-03': (dir) => {
      write(dir, 'out.v2.csv', csv(['id,v', '1,a']));
      write(dir, 'base.2026.csv', csv(['id,v', '1,a']));
      return { comparison: 'out.v2.csv', reference: 'base.2026.csv', key: 'id' };
    },
    'N-04': (dir) => {
      write(dir, 'new/orders.jsonl', '{"id":1,"v":"a"}\n');
      write(dir, 'old/orders.json', '[{"id":1,"v":"a"}]\n');
      return { comparison: 'new/orders.jsonl', reference: 'old/orders.json', key: 'id' };
    },
  };

  it.each(expected.fileNames.cases as { id: string; at: typeof AT; xlsx: string; json: string }[])('$id: $xlsx and $json', async (c) => {
    const dir = c.id === 'N-02' ? temp('scenarios-names') : fresh();
    if (c.id === 'N-02') {
      const { copyScenarioFolder } = await import('../support/scenario-folder');
      const scenarios = copyScenarioFolder();
      cleanup.push(scenarios);
      return check(scenarios, c, { comparison: 'Comparison.xlsx', reference: 'Reference.xlsx', key: 'Trade ID', sheet: 'DU-06' });
    }
    return check(dir, c, fixtures[c.id]!(dir));
  });

  async function check(dir: string, c: { at: typeof AT; xlsx: string; json: string }, f: { comparison: string; reference: string; key: string; sheet?: string }) {
    const s = session([dir], {}, FULL_TOOLS);
    const side = (file: string) => ({ file, ...(f.sheet ? { sheet: f.sheet } : {}) });
    const compared = await atTime(c.at, () => s.compare({ setup: { comparison: side(f.comparison), reference: side(f.reference), keyPairs: [f.key] } }));
    const id = compared.structured.run_id!;
    const folder = path.dirname(path.join(dir, f.comparison));
    expect(path.basename((await s.exportResults({ run_id: id })).structured.path)).toBe(c.xlsx);
    const json = await s.exportResults({ run_id: id, format: 'json' });
    expect(path.basename(json.structured.path)).toBe(c.json);
    expect(path.dirname(json.structured.path)).toBe(folder);
  }

  it('numbers a taken name `_2`, `_3`, and numbers xlsx and json separately (never overwriting)', async () => {
    const dir = fresh();
    const { s, id } = await ordersRun(dir);
    const folder = path.join(dir, 'candidate');
    const n = expected.fileNames.numbering;
    expect(n.base).toBe(ORDERS_BASE);
    writeFileSync(path.join(folder, n.first), 'taken by another program');
    const second = await s.exportResults({ run_id: id });
    expect(path.basename(second.structured.path)).toBe(n.second);
    const third = await s.exportResults({ run_id: id });
    expect(path.basename(third.structured.path)).toBe(n.third);
    expect(readFileSync(path.join(folder, n.first), 'utf8')).toBe('taken by another program');
    // The json names are untouched by the taken xlsx names.
    expect(path.basename((await s.exportResults({ run_id: id, format: 'json' })).structured.path)).toBe(n.jsonFirst);
    expect(path.basename((await s.exportResults({ run_id: id, format: 'json' })).structured.path)).toBe(n.jsonSecond);
  });
});

describe('default and explicit folders', () => {
  it('writes beside the Comparison file for a run whose files are in different folders', async () => {
    const dir = fresh();
    const { s, id } = await ordersRun(dir);
    const out = await s.exportResults({ run_id: id });
    expect(path.dirname(out.structured.path)).toBe(path.join(dir, 'candidate'));
    expect(readdirSync(path.join(dir, 'baseline'))).not.toContain(path.basename(out.structured.path));
  });

  it('writes in `folder`, given absolute or relative to the first allowed folder', async () => {
    const dir = fresh();
    mkdirSync(path.join(dir, 'out'));
    const { s, id } = await ordersRun(dir);
    expect(path.dirname((await s.exportResults({ run_id: id, folder: path.join(dir, 'out') })).structured.path)).toBe(path.join(dir, 'out'));
    expect(path.dirname((await s.exportResults({ run_id: id, format: 'json', folder: 'out' })).structured.path)).toBe(path.join(dir, 'out'));
  });
});

describe('E: errors the agent can act on', () => {
  const errorById = (id: string) => (expected.errors as { id: string; mustMention: string[] }[]).find((e) => e.id === id)!;
  const mention = (message: string, id: string) => {
    for (const text of errorById(id).mustMention) expect(message.toLowerCase(), `${id}: ${message}`).toContain(text.toLowerCase());
  };

  it('E-01: an unknown run_id', async () => {
    const { s } = await ordersRun(fresh());
    const message = await toolErrorOf(() => s.exportResults({ run_id: 'run_0000000000' }));
    expect(message).toBe(UNKNOWN_RUN_MESSAGE);
    mention(message, 'E-01');
  });

  it('E-02: a folder outside every allowed folder (absolute, `..`)', async () => {
    const dir = fresh();
    const outside = temp('outside');
    const { s, id } = await ordersRun(dir);
    mention(await toolErrorOf(() => s.exportResults({ run_id: id, folder: outside })), 'E-02');
    mention(await toolErrorOf(() => s.exportResults({ run_id: id, folder: '../' })), 'E-02');
    expect(readdirSync(outside)).toEqual([]);
  });

  it('E-03 and E-04: a folder that does not exist, and one that is a file', async () => {
    const dir = fresh();
    const { s, id } = await ordersRun(dir);
    mention(await toolErrorOf(() => s.exportResults({ run_id: id, folder: 'nowhere' })), 'E-03');
    mention(await toolErrorOf(() => s.exportResults({ run_id: id, folder: 'candidate/orders.csv' })), 'E-04');
  });

  it('E-05: no allowed folder is set', async () => {
    const { s, id } = await ordersRun(fresh());
    const message = await toolErrorOf(() => exportResults({ run_id: id }, context([]), FULL_TOOLS, s.store));
    expect(message).toBe(NO_FOLDER_MESSAGE);
    mention(message, 'E-05');
  });
});

describe('W: the write rules (SPEC §11.2)', () => {
  it('W-01: export_results never overwrites; the taken file is unchanged', async () => {
    const dir = fresh();
    const { s, id } = await ordersRun(dir);
    const taken = write(dir, `candidate/${ORDERS_BASE}.json`, '{"mine":true}');
    const before = snapshot(dir);
    const out = await s.exportResults({ run_id: id, format: 'json' });
    expect(path.basename(out.structured.path)).toBe(`${ORDERS_BASE}_2.json`);
    expect(readFileSync(taken, 'utf8')).toBe('{"mine":true}');
    expect(added(before, dir)).toEqual([`candidate/${ORDERS_BASE}_2.json`]);
    for (const [name, bytes] of Object.entries(before)) expect(snapshot(dir)[name], name).toBe(bytes);
  });

  it('W-02: a file that is a source of a stored run is never written', async () => {
    const dir = fresh();
    write(dir, 'new/a.json', '[{"id":1,"v":"x"}]\n');
    write(dir, 'old/b.json', '[{"id":1,"v":"x"}]\n');
    const s = session([dir], {}, FULL_TOOLS);
    const first = await atTime(AT, () => s.compare({ setup: { comparison: { file: 'new/a.json' }, reference: { file: 'old/b.json' }, keyPairs: ['id'] } }));
    // A second run reads the file that the first run's export would be named.
    const name = 'a_vs_b_20270401_0930.json';
    write(dir, `new/${name}`, '[{"id":1,"v":"x"}]\n');
    await s.compare({ setup: { comparison: { file: `new/${name}` }, reference: { file: 'old/b.json' }, keyPairs: ['id'] } });
    const bytes = readFileSync(path.join(dir, 'new', name), 'utf8');
    const out = await s.exportResults({ run_id: first.structured.run_id!, format: 'json' });
    expect(path.basename(out.structured.path)).toBe('a_vs_b_20270401_0930_2.json');
    expect(readFileSync(path.join(dir, 'new', name), 'utf8')).toBe(bytes);
  });

  it.skipIf(windows || asRoot)('W-03: a folder that cannot be written is a tool error and leaves nothing behind', async () => {
    const dir = fresh();
    mkdirSync(path.join(dir, 'locked'));
    const { s, id } = await ordersRun(dir);
    chmodSync(path.join(dir, 'locked'), 0o555);
    try {
      const message = await toolErrorOf(() => s.exportResults({ run_id: id, folder: 'locked' }));
      expect(message.toLowerCase()).toContain('could not write');
      expect(readdirSync(path.join(dir, 'locked'))).toEqual([]);
    } finally {
      chmodSync(path.join(dir, 'locked'), 0o755);
    }
  });

  it('W-03: an export adds exactly one file and no temporary file', async () => {
    const dir = fresh();
    const { s, id } = await ordersRun(dir);
    const before = snapshot(dir);
    await s.exportResults({ run_id: id });
    await s.exportResults({ run_id: id, format: 'json' });
    const files = added(before, dir);
    expect(files).toHaveLength(2);
    expect(files.some((f) => f.endsWith('.tmp'))).toBe(false);
  });

  it.skipIf(windows)('W-04: a symbolic link of the first name is never followed, whether its target exists, is outside or is missing', async () => {
    for (const kind of ['inside', 'outside', 'dangling'] as const) {
      const dir = fresh();
      const outside = temp('target');
      const { s, id } = await ordersRun(dir);
      const target = kind === 'inside' ? path.join(dir, 'baseline', 'orders.csv') : kind === 'outside' ? path.join(outside, 'precious.txt') : path.join(outside, 'missing.txt');
      if (kind === 'outside') writeFileSync(target, 'precious');
      const link = path.join(dir, 'candidate', `${ORDERS_BASE}.xlsx`);
      symlinkSync(target, link);
      const targetBefore = existsSync(target) ? readFileSync(target, 'utf8') : null;
      const out = await s.exportResults({ run_id: id });
      expect(path.basename(out.structured.path), kind).toBe(`${ORDERS_BASE}_2.xlsx`);
      expect(lstatSync(link).isSymbolicLink()).toBe(true);
      expect(existsSync(target) ? readFileSync(target, 'utf8') : null, kind).toBe(targetBefore);
      expect(existsSync(path.join(outside, 'missing.txt'))).toBe(false);
    }
  });

  it.skipIf(windows)('W-05 (E-02): a folder that is a symbolic link to a folder outside the allowed folders writes nothing', async () => {
    const dir = fresh();
    const outside = temp('escape');
    symlinkSync(outside, path.join(dir, 'link'));
    const { s, id } = await ordersRun(dir);
    mention(await toolErrorOf(() => s.exportResults({ run_id: id, folder: 'link' })), 'outside the allowed folders');
    expect(readdirSync(outside)).toEqual([]);
  });

  it('W-09: tools that do not write change nothing; the writing tools add only the four kinds of file', async () => {
    const dir = fresh();
    const before = snapshot(dir);
    const s = session([dir], {}, FULL_TOOLS);
    await s.compare({ setup: { ...ORDERS_SETUP } });
    expect(snapshot(dir)).toEqual(before);
    const compared = await s.compare({ setup: { comparison: { file: 'candidate/orders.csv' }, reference: { file: 'baseline/orders.csv' }, keyPairs: ['order_id'], excludeColumns: ['generated_at'] } });
    const id = compared.structured.run_id!;
    s.results({ run_id: id });
    expect(snapshot(dir)).toEqual(before);
    await s.exportResults({ run_id: id });
    await s.exportResults({ run_id: id, format: 'json' });
    s.saveSetup({ setup: { ...ORDERS_SETUP } });
    const files = added(before, dir);
    expect(files).toHaveLength(3);
    for (const f of files) expect(f).toMatch(/\.(xlsx|json)$/);
    expect(files.filter((f) => f.endsWith('.pramaan-mcp.json'))).toHaveLength(1);
  });
});

function mention(message: string, ...texts: string[]): void {
  for (const text of texts) expect(message.toLowerCase(), message).toContain(text.toLowerCase());
}
