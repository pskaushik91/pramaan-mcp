/**
 * Security of the Release 2 readers (SPEC §6.6, §6.7, §11; Phase 8 criteria 3 and 4). Expectations:
 * tests/expected/formats/release2/release2-misc.json (limits) and the refusals of xml.json and yaml.json.
 *
 * XML: a DTD and an external entity are never loaded, and no entity is expanded, so the attack files are refused before
 * anything is fetched or read (the same tests run under `npm run test:no-network`, where every network function throws).
 * YAML: an alias expansion attack is refused within the limits of the expectation.
 */
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors';
import { loadTable } from '../../src/tables';
import { context, root } from '../support/tools';

const misc = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/release2/release2-misc.json'), 'utf8'));
const dataDir = path.join(root, 'tests/data/release2');
const read = (file: string, folder = dataDir) => loadTable({ file: path.join(folder, file) }, context([root, folder]));
const refusal = (file: string, folder = dataDir): string => {
  try {
    read(file, folder);
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    return (error as ToolError).message;
  }
  throw new Error(`${file} was read`);
};

const tempDirs: string[] = [];
afterAll(() => tempDirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const temp = (): string => {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-r2sec-')));
  tempDirs.push(dir);
  return dir;
};

describe('XML: entities are never declared, loaded or expanded', () => {
  it.each(['xxe-file.xml', 'xxe-http.xml', 'parameter-entity.xml', 'billion-laughs.xml', 'quadratic-blowup.xml'])('%s is refused before any entity is looked at', (name) => {
    const message = refusal(`xml/${name}`);
    expect(message).toContain('declares an entity');
    expect(message).toContain('never loads a DTD or an external entity and never expands entities');
  });

  it('refuses the entity attacks quickly, and without holding on to memory', () => {
    const { refuseSeconds, extraMegabytes } = misc.limits;
    for (const name of ['billion-laughs.xml', 'quadratic-blowup.xml']) {
      const before = process.memoryUsage().heapUsed;
      const started = performance.now();
      refusal(`xml/${name}`);
      expect((performance.now() - started) / 1000, name).toBeLessThan(refuseSeconds);
      expect((process.memoryUsage().heapUsed - before) / (1024 * 1024), name).toBeLessThan(extraMegabytes);
    }
  });

  it('never opens the DTD a DOCTYPE names: the file reads the same without the DTD beside it', () => {
    const withDtd = read('xml/doctype-plain.xml');
    const dir = temp();
    copyFileSync(path.join(dataDir, 'xml/doctype-plain.xml'), path.join(dir, 'doctype-plain.xml'));
    const alone = read('doctype-plain.xml', dir);
    expect(alone.sheet.rows).toEqual(withDtd.sheet.rows);
    expect(readFileSync(path.join(dataDir, 'xml/orders.dtd'), 'utf8')).toContain('ATTLIST');
  });

  it('refuses an entity declared in an internal subset even when it is never used, and reports its place', () => {
    const dir = temp();
    writeFileSync(path.join(dir, 'a.xml'), '<?xml version="1.0"?>\n<!DOCTYPE R [\n<!ENTITY unused "x">\n]>\n<R><I>1</I><I>2</I></R>\n');
    expect(refusal('a.xml', dir)).toMatch(/^a\.xml declares an entity at line 3, column 1\./);
  });

  it('refuses a document nested more deeply than 256 elements without overflowing the stack', () => {
    const dir = temp();
    writeFileSync(path.join(dir, 'deep.xml'), `${'<a>'.repeat(20000)}x${'</a>'.repeat(20000)}`);
    expect(refusal('deep.xml', dir)).toContain('nested more than 256 levels deep');
  });
});

describe('YAML: an alias expansion attack is refused within the limits', () => {
  it('refuses the alias bomb quickly, and without holding on to memory', () => {
    const { refuseSeconds, extraMegabytes } = misc.limits;
    const before = process.memoryUsage().heapUsed;
    const started = performance.now();
    expect(refusal('yaml/alias-bomb.yaml')).toBe('alias-bomb.yaml: its aliases expand to more than 100000 values, which is refused as an alias expansion attack.');
    expect((performance.now() - started) / 1000).toBeLessThan(refuseSeconds);
    expect((process.memoryUsage().heapUsed - before) / (1024 * 1024)).toBeLessThan(extraMegabytes);
  });

  it('refuses nesting deeper than the limit without overflowing the stack', () => {
    const dir = temp();
    writeFileSync(path.join(dir, 'deep.yaml'), `${'['.repeat(5000)}${']'.repeat(5000)}\n`);
    expect(() => read('deep.yaml', dir)).toThrow(ToolError);
  });
});
