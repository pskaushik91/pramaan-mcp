/** The run store (SPEC §8.6): ids, the least recently used run goes first, the size limit, and the changed-files check. */
import { mkdtempSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors';
import { RunStore, sourcesChanged, SOURCE_CHANGED_WARNING, UNKNOWN_RUN_MESSAGE, type StoredRun } from '../../src/runs';
import type { StoredRunData } from '../../src/run-job';

const none = { path: '/nonexistent', size: 0, mtimeMs: 0 };
const data = (bytes = 1000, sources: unknown = { comparison: none, reference: none }): StoredRunData => ({ estimatedBytes: bytes, sources }) as unknown as StoredRunData;

describe('RunStore', () => {
  it('gives each run an id like run_ and ten hexadecimal characters, different every time', () => {
    const store = new RunStore(10);
    const ids = new Set(Array.from({ length: 50 }, () => store.add(data()).id));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^run_[0-9a-f]{10}$/);
  });

  it('keeps at most the number of runs given, dropping the least recently used', () => {
    const store = new RunStore(3);
    const a = store.add(data());
    const b = store.add(data());
    const c = store.add(data());
    store.get(a.id); // a is used again, so b is now the least recently used
    const d = store.add(data());
    expect(store.size).toBe(3);
    expect(() => store.get(b.id)).toThrow(ToolError);
    for (const run of [a, c, d]) expect(store.get(run.id).id).toBe(run.id);
  });

  it('drops runs past the size limit but always keeps the newest, even when it alone is over the limit', () => {
    const store = new RunStore(10, 1500);
    const a = store.add(data(1000));
    const b = store.add(data(1000));
    expect(() => store.get(a.id)).toThrow(ToolError);
    expect(store.get(b.id)).toBeDefined();
    const c = store.add(data(5000));
    expect(store.size).toBe(1);
    expect(store.get(c.id)).toBeDefined();
  });

  it('answers an unknown id with the message that says how to get a new run', () => {
    const store = new RunStore(2);
    let message = '';
    try {
      store.get('run_0000000000');
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe(UNKNOWN_RUN_MESSAGE);
    for (const word of ['run_id', 'compare', 'same Setup']) expect(message).toContain(word);
  });
});

describe('sourcesChanged', () => {
  let dir: string;
  let file: string;
  beforeAll(() => {
    dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-store-')));
    file = path.join(dir, 'a.csv');
    writeFileSync(file, 'id\n1\n');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const stamp = () => {
    const s = statSync(file);
    const source = { path: file, size: s.size, mtimeMs: s.mtimeMs };
    return { comparison: source, reference: source };
  };
  const run = (): StoredRun => new RunStore(1).add(data(10, stamp()));

  it('is false for an unchanged file', () => {
    expect(sourcesChanged(run())).toBe(false);
  });

  it('is true when the size changed, when the modified time changed and when the file is gone', () => {
    const r = run();
    writeFileSync(file, 'id\n1\n2\n');
    expect(sourcesChanged(r)).toBe(true);
    const r2 = run();
    const later = new Date(Date.now() + 120_000);
    utimesSync(file, later, later);
    expect(sourcesChanged(r2)).toBe(true);
    const r3 = run();
    rmSync(file);
    expect(sourcesChanged(r3)).toBe(true);
  });

  it('has the warning of SPEC §8.6', () => {
    expect(SOURCE_CHANGED_WARNING).toBe('The source files changed after this run. Run compare again to see the current data.');
  });
});
