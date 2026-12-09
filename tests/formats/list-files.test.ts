/**
 * list_files with JSON and JSON Lines (SPEC §7.1, §6.2). Worked out by hand: a `.json` file is a setup file when its
 * content says so (Pramaan F22) and a JSON data file otherwise; a `.json` file that claims to be a setup file and is damaged
 * is listed as neither; `.jsonl` and `.ndjson` files are listed; hidden files and lock files are not; a file over the size
 * limit is listed with the reason; the files are not read in full, so a file that is not valid JSON is listed like any other.
 */
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listFiles } from '../../src/tools/list-files';
import { ALL_TOOLS, context } from '../support/tools';

let dir: string;
beforeAll(() => {
  dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-list-json-')));
  const files: Record<string, string> = {
    'ok.json': '[{"id": 1}]\n',
    'not-json.json': 'this is not json',
    'a.jsonl': '{"id": 1}\n',
    'b.NDJSON': '{"id": 1}\n',
    'big.json': `[${'{"id": 1},'.repeat(30)}{"id": 2}]`,
    'damaged.pramaan-mcp.json': '{"format": "pramaan-mcp-setup", "formatVersion": 1}',
    'claims.json': '{"format": "pramaan-setup", "formatVersion": 9}',
    'mcp.pramaan-mcp.json': '{"format":"pramaan-mcp-setup","formatVersion":1,"comparison":{"file":"ok.json"},"reference":{"file":"a.jsonl"},"keyPairs":["id"]}',
    '.hidden.json': '[]',
    '~$lock.json': '[]',
    '._mac.jsonl': '{}',
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('list_files', () => {
  it('lists JSON data files and JSON Lines files with one table named after the file, and keeps setup files apart', () => {
    const out = listFiles({}, context([dir], { maxFileBytes: 100 }), ALL_TOOLS);
    const folder = (out.structured as any).folders[0];
    expect(folder.files.map((f: any) => [f.name, f.format, f.tables, f.unreadable !== undefined])).toEqual([
      ['a.jsonl', 'jsonl', ['a'], false],
      ['b.NDJSON', 'jsonl', ['b'], false],
      ['big.json', 'json', null, true],
      ['not-json.json', 'json', ['not-json'], false],
      ['ok.json', 'json', ['ok'], false],
    ]);
    expect(folder.files.find((f: any) => f.name === 'big.json').unreadable).toContain('size limit');
    expect(folder.setup_files.map((s: any) => s.name)).toEqual(['mcp.pramaan-mcp.json']);
    expect(out.text).toContain('a.jsonl');
  });
});
