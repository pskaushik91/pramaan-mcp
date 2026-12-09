/**
 * Security review, parsing (Phase 6 criterion 4; SPEC §6, §10, §11.3, §11.4). Cases SR-R01 to SR-R09 of tests/expected/packaging/security.json:
 * files built to hurt a reader (an Excel file that unpacks to more than a string can hold, a huge declared sheet range, JSON nested
 * a hundred thousand levels, member names such as `__proto__`, a single gigantic line, a million columns, an unclosed quote) and
 * values written to manipulate an agent. The server must answer with a tool error or a result, never crash, hang or leak.
 */
import { createWriteStream, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import path from 'node:path';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors';
import { describeSheet } from '../../src/tools/describe-sheet';
import { ALL_TOOLS, context, FULL_TOOLS } from '../support/tools';
import { session } from '../support/session';
import { openLegacy, startBuiltServer } from '../support/server-process';
import { tempFolder, write } from '../support/writes';

let dir: string;
beforeAll(() => {
  dir = tempFolder('review-parsing');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ctx = () => context([dir]);
/** What a tool call ends with: its text and whether it was an error, or the message of the tool error it threw. The call may throw at once. */
async function outcome(call: () => unknown): Promise<{ ok: boolean; text: string }> {
  try {
    const out = (await call()) as { text?: string };
    return { ok: true, text: out.text ?? '' };
  } catch (error) {
    if (error instanceof ToolError) return { ok: false, text: error.message };
    throw error; // anything but a tool error is a crash
  }
}
const describe1 = (file: string) => outcome(() => describeSheet({ file } as never, ctx(), ALL_TOOLS));
const compare1 = (comparison: string, reference: string, keyPairs = ['id'], extra: object = {}) =>
  outcome(() => session([dir], {}, FULL_TOOLS).compare({ setup: { comparison: { file: comparison }, reference: { file: reference }, keyPairs, ...extra } } as never));

async function smallWorkbook(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('S');
  sheet.addRow(['id', 'x']);
  sheet.addRow(['1', 'a']);
  sheet.addRow(['2', 'b']);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('SR-R01: Excel files built to hurt', () => {
  it('a sheet that declares the whole grid (A1:XFD1048576) and holds three rows is read as three rows, quickly', async () => {
    const zip = await JSZip.loadAsync(await smallWorkbook());
    const xml = (await zip.file('xl/worksheets/sheet1.xml')!.async('string')).replace(/<dimension ref="[^"]*"\/>/, '<dimension ref="A1:XFD1048576"/>');
    expect(xml).toContain('XFD1048576');
    zip.file('xl/worksheets/sheet1.xml', xml);
    writeFileSync(path.join(dir, 'bigdim.xlsx'), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    const started = Date.now();
    const out = await describe1('bigdim.xlsx');
    expect(out.ok, out.text).toBe(true);
    expect(out.text).toContain('Data rows: 2');
    expect(Date.now() - started).toBeLessThan(10_000);
    const run = await compare1('bigdim.xlsx', 'bigdim.xlsx');
    expect(run.ok, run.text).toBe(true);
  }, 60_000);

  it('a few hundred kilobytes that unpack to more than a string can hold: a tool error, and the server answers afterwards', async () => {
    // 600 MB of spaces in a sheet, deflated by a stream, so neither this test nor the file is large.
    const zip = await JSZip.loadAsync(await smallWorkbook());
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    const [head, tail] = sheet.split('<sheetData>') as [string, string];
    const chunk = Buffer.alloc(1024 * 1024, 0x20);
    let remaining = 600;
    const stream = new Readable({
      read() {
        if (remaining === 0) return void this.push(null);
        if (remaining === 600) this.push(Buffer.from(`${head}<sheetData>`));
        this.push(chunk);
        remaining--;
        if (remaining === 0) {
          this.push(Buffer.from(tail));
          this.push(null);
        }
      },
    });
    zip.file('xl/worksheets/sheet1.xml', stream);
    const bomb = path.join(dir, 'bomb.xlsx');
    const output = createWriteStream(bomb);
    zip.generateNodeStream({ streamFiles: true, compression: 'DEFLATE', compressionOptions: { level: 9 } }).pipe(output);
    await once(output, 'finish');
    expect(statSync(bomb).size).toBeLessThan(2 * 1024 * 1024);

    const started = Date.now();
    const out = await describe1('bomb.xlsx');
    expect(out.ok).toBe(false);
    expect(out.text).toMatch(/Can't read this file|too large|memory/i);
    expect(out.text).not.toContain('RangeError');
    expect(Date.now() - started).toBeLessThan(60_000);

    // The comparison runs in a worker in the built server; it also answers with a tool error and the server stays up.
    const client = startBuiltServer(['--root', dir]);
    await openLegacy(client, '2025-11-25');
    const call = await client.request('tools/call', { name: 'compare', arguments: { setup: { comparison: { file: 'bomb.xlsx' }, reference: { file: 'bomb.xlsx' }, keyPairs: ['id'] } } });
    expect(JSON.stringify(call.result)).toMatch(/isError|invalid|Can't read|memory/i);
    const tools = await client.request('tools/list', {});
    expect((tools.result!.tools as unknown[]).length).toBe(9);
    expect(await client.closeStdin(30_000)).toEqual({ code: 0, signal: null });
    rmSync(bomb);
  }, 240_000);

  it('a file that is not a zip, a zip with no workbook, and a truncated workbook are tool errors', async () => {
    writeFileSync(path.join(dir, 'notzip.xlsx'), 'this is not a zip file');
    writeFileSync(path.join(dir, 'empty.xlsx'), '');
    const good = await smallWorkbook();
    writeFileSync(path.join(dir, 'cut.xlsx'), good.subarray(0, Math.floor(good.length / 2)));
    const emptyZip = new JSZip();
    emptyZip.file('hello.txt', 'hello');
    writeFileSync(path.join(dir, 'nowb.xlsx'), await emptyZip.generateAsync({ type: 'nodebuffer' }));
    for (const name of ['notzip.xlsx', 'empty.xlsx', 'cut.xlsx', 'nowb.xlsx']) {
      const out = await describe1(name);
      expect(out.ok, name).toBe(false);
      expect(out.text, name).toMatch(/read|table|sheet|empty/i);
    }
  });
});

describe('SR-R02: JSON nested very deeply', () => {
  const depth = 100_000;
  it.each([
    ['arrays', '['.repeat(depth) + ']'.repeat(depth)],
    ['objects', '{"a":'.repeat(depth) + '1' + '}'.repeat(depth)],
    ['records of arrays', `[{"id":1,"v":${'['.repeat(depth)}${']'.repeat(depth)}}]`],
    ['an open array to the end of the file', '['.repeat(depth)],
  ])('%s: a tool error that names the problem, with a position', async (_name, text) => {
    writeFileSync(path.join(dir, 'deep.json'), text);
    for (const out of [await describe1('deep.json'), await compare1('deep.json', 'deep.json')]) {
      expect(out.ok, out.text.slice(0, 200)).toBe(false);
      expect(out.text).toMatch(/nested more than \d+ levels|line \d+|position|column/i);
      expect(out.text).not.toMatch(/RangeError|Maximum call stack/);
    }
  }, 60_000);
});

describe('SR-R03: JSON member names that attack JavaScript objects', () => {
  const names = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'valueOf', '__defineGetter__'];
  const records = (suffix: string) => `[${[1, 2, 3].map((i) => `{"id":${JSON.stringify(String(i))},${names.map((n) => `${JSON.stringify(n)}:${JSON.stringify(`${n}-${i}${suffix}`)}`).join(',')}}`).join(',')}]`;

  it('are read as ordinary columns, and compare like any other: nothing is lost and no prototype changes', async () => {
    write(dir, 'p-c.json', records(''));
    write(dir, 'p-r.json', records(''));
    const before = Object.getOwnPropertyNames(Object.prototype).sort();
    const same = await compare1('p-c.json', 'p-r.json');
    expect(same.ok, same.text).toBe(true);
    expect(same.text).toContain('Verdict: same.');
    write(dir, 'p-c2.json', records('!'));
    const different = await compare1('p-c2.json', 'p-r.json');
    expect(different.text).toContain('Verdict: different.');
    expect(different.text).toMatch(/FALSE results in total/);
    for (const name of names) expect(different.text, name).toContain(name);
    expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(before);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>)['__proto__']).toBe(Object.prototype);
    const described = await describe1('p-c.json');
    for (const name of names) expect(described.text, name).toContain(name);
  });
  it('as the key, and as header names in CSV and Excel', async () => {
    write(dir, 'k-c.json', `[{"__proto__":"a","v":"1"},{"__proto__":"b","v":"2"}]`);
    write(dir, 'k-r.json', `[{"__proto__":"a","v":"1"},{"__proto__":"b","v":"3"}]`);
    const out = await compare1('k-c.json', 'k-r.json', ['__proto__']);
    expect(out.text).toContain('Verdict: different.');
    write(dir, 'k-c.csv', '__proto__,constructor\na,1\nb,2\n');
    write(dir, 'k-r.csv', '__proto__,constructor\na,1\nb,3\n');
    const csv = await compare1('k-c.csv', 'k-r.csv', ['__proto__']);
    expect(csv.text).toContain('Verdict: different.');
    expect(csv.text).toContain('constructor');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(Object.prototype)).toEqual([]);
  });
  it('a Setup that names them as columns is a normal validation failure', async () => {
    write(dir, 'ok.csv', 'id,x\n1,2\n');
    for (const name of ['__proto__', 'constructor', 'prototype']) {
      const out = await compare1('ok.csv', 'ok.csv', [name]);
      expect(out.ok ? out.text : out.text, name).toMatch(/not in row 1|not in|not found|header/i);
    }
    expect(Object.keys(Object.prototype)).toEqual([]);
  });
});

describe('SR-R05: delimited text built to hurt', () => {
  it('one gigantic line without a delimiter (30 MB) is read as one column, and the server answers', async () => {
    writeFileSync(path.join(dir, 'oneline.csv'), `id\n${'x'.repeat(30 * 1024 * 1024)}\n`);
    const started = Date.now();
    const out = await describe1('oneline.csv');
    expect(out.ok, out.text.slice(0, 200)).toBe(true);
    expect(out.text.length).toBeLessThan(30_000);
    expect(Date.now() - started).toBeLessThan(30_000);
    rmSync(path.join(dir, 'oneline.csv'));
  }, 60_000);
  it('a header of 200,000 columns is answered within the budget', async () => {
    const header = Array.from({ length: 200_000 }, (_, i) => `c${i}`).join(',');
    writeFileSync(path.join(dir, 'wide.csv'), `${header}\n${Array.from({ length: 200_000 }, (_, i) => i).join(',')}\n`);
    const started = Date.now();
    const out = await describe1('wide.csv');
    expect(out.ok, out.text.slice(0, 200)).toBe(true);
    expect(out.text.length).toBeLessThan(40_000);
    expect(Date.now() - started).toBeLessThan(60_000);
    rmSync(path.join(dir, 'wide.csv'));
  }, 120_000);
  it('a quote opened on line 2 and never closed is reported, with its line, or read as one long value', async () => {
    writeFileSync(path.join(dir, 'open.csv'), `id,name\n1,"never closed\n2,b\n3,c\n`);
    const out = await describe1('open.csv');
    expect(out.text).not.toMatch(/RangeError|TypeError|undefined/);
    expect(out.text.length).toBeGreaterThan(10);
  });
  it('a file of only line breaks, only a byte order mark, or one NUL byte is a tool error or an empty table, never a crash', async () => {
    for (const [name, bytes] of [['lf.csv', '\n\n\n\n'], ['bom.csv', '﻿'], ['nul.csv', '\u0000'], ['cr.csv', '\r\r\r']] as const) {
      writeFileSync(path.join(dir, name), bytes);
      const out = await describe1(name);
      expect(out.text.length, name).toBeGreaterThan(5);
    }
  });
});

describe('SR-R07: diagnostics hold no value', () => {
  it('stderr of a server that read, compared, failed on a file and exported holds none of the values', async () => {
    write(dir, 'sec-c.csv', 'id,secret\n1,SENTINEL-VALUE-7731\n2,SENTINEL-VALUE-7732\n');
    write(dir, 'sec-r.csv', 'id,secret\n1,SENTINEL-VALUE-7731\n2,SENTINEL-VALUE-7739\n');
    write(dir, 'sec-bad.json', '[{"id":"SENTINEL-VALUE-7731",,}]');
    writeFileSync(path.join(dir, 'sec-bad.xlsx'), 'SENTINEL-VALUE-7731 not a workbook');
    const client = startBuiltServer(['--root', dir]);
    await openLegacy(client, '2025-11-25');
    const call = (name: string, args: object) => client.request('tools/call', { name, arguments: args });
    await call('describe_sheet', { file: 'sec-c.csv' });
    const run = await call('compare', { setup: { comparison: { file: 'sec-c.csv' }, reference: { file: 'sec-r.csv' }, keyPairs: ['id'] } });
    const runId = (run.result as { structuredContent: { run_id: string } }).structuredContent.run_id;
    await call('get_results', { run_id: runId, section: 'grid', view: 'all_match_false' });
    await call('export_results', { run_id: runId, format: 'json' });
    await call('describe_sheet', { file: 'sec-bad.json' });
    await call('describe_sheet', { file: 'sec-bad.xlsx' });
    await call('compare', { setup: { comparison: { file: 'sec-bad.json' }, reference: { file: 'sec-r.csv' }, keyPairs: ['id'] } });
    await client.closeStdin(30_000);
    const stderr = client.stderr.join('');
    expect(stderr).not.toContain('SENTINEL');
    expect(stderr).not.toContain('secret');
    expect(client.stdoutLines.every((line) => line.startsWith('{'))).toBe(true);
  }, 120_000);
});

describe('SR-R09: a Setup built to hurt', () => {
  it('names such as __proto__, and a very long key list, are validation failures or a normal run', async () => {
    write(dir, 'h.csv', 'id,x\n1,2\n');
    const many = Array.from({ length: 5000 }, (_, i) => `col${i}`);
    const out = await compare1('h.csv', 'h.csv', many);
    expect(out.ok ? out.text : out.text).toMatch(/not in|not found|header/i);
    const polluted = await outcome(() =>
      session([dir], {}, FULL_TOOLS).compare({ setup: { comparison: { file: 'h.csv' }, reference: { file: 'h.csv' }, keyPairs: ['id'], excludeColumns: ['__proto__', 'constructor'], comparePairs: ['__proto__'] } } as never),
    );
    expect(polluted.text.length).toBeGreaterThan(5);
    expect(Object.keys(Object.prototype)).toEqual([]);
  });
  it('100,000 row filters or a 10 MB value list are refused or answered without crashing, within a minute', async () => {
    const filters = Array.from({ length: 100_000 }, () => ({ column: 'x', condition: 'equals', values: ['2'] }));
    const started = Date.now();
    const out = await outcome(() =>
      session([dir], {}, FULL_TOOLS).compare({ setup: { comparison: { file: 'h.csv', filters }, reference: { file: 'h.csv' }, keyPairs: ['id'] } } as never),
    );
    expect(out.text.length).toBeGreaterThan(5);
    const big = await outcome(() =>
      session([dir], {}, FULL_TOOLS).compare({ setup: { comparison: { file: 'h.csv', filters: [{ column: 'x', condition: 'equals', values: ['2'.repeat(10 * 1024 * 1024)] }] }, reference: { file: 'h.csv' }, keyPairs: ['id'] } } as never),
    );
    expect(big.text.length).toBeGreaterThan(5);
    expect(Date.now() - started).toBeLessThan(60_000);
  }, 120_000);
});

