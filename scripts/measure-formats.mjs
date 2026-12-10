#!/usr/bin/env node
/**
 * Measures a comparison of two files of the same format at 10,000 and 100,000 rows, for each Release 2 format (SPEC §18.4
 * Phase 8 criterion 6). Each run is `node dist/cli.js compare` in a process of its own, so the time is the whole run (start,
 * reading both files, the comparison and the verdict) and the memory is that process's peak resident set size, reported by
 * the process itself when it ends.
 *
 *   node scripts/measure-formats.mjs [rows ...]      (default 10000 100000; needs `npm run build` first)
 *
 * The data: eight columns (an id, text, a decimal amount, a date, a flag, a note and two more), the Comparison equal to the
 * Reference except for 1 row in 10 whose amount differs. Files go to a temporary folder that is removed afterwards.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parquetWriteBuffer } from 'hyparquet-writer';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

const root = path.resolve(import.meta.dirname, '..');
const writeMode = process.argv[2] === '--write';
const sizes = writeMode ? [] : process.argv.slice(2).map(Number).filter(Boolean);
if (!writeMode && sizes.length === 0) sizes.push(10_000, 100_000);

const pad = (n, w) => String(n).padStart(w, '0');
const rowOf = (i, side) => {
  const amount = (i % 997) * 1.25 + (side === 'candidate' && i % 10 === 0 ? 1 : 0);
  return {
    id: `A-${pad(i, 7)}`,
    customer: `Customer ${i % 500}`,
    amount: amount.toFixed(2),
    amountNumber: amount,
    placed: `2027-${pad((i % 12) + 1, 2)}-${pad((i % 28) + 1, 2)}`,
    active: i % 3 === 0 ? 'true' : 'false',
    note: i % 7 === 0 ? `note ${i}` : '',
    region: `R${i % 9}`,
  };
};
const rows = (n, side) => Array.from({ length: n }, (_, i) => rowOf(i + 1, side));
const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const writers = {
  xml: (file, data) => {
    const body = data.map((r) => `<Row id="${r.id}"><Customer>${xmlEscape(r.customer)}</Customer><Amount>${r.amount}</Amount><Placed>${r.placed}</Placed><Active>${r.active}</Active><Note>${r.note}</Note><Region>${r.region}</Region></Row>`).join('\n');
    writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>\n<Rows>\n${body}\n</Rows>\n`);
  },
  yaml: (file, data) => {
    const body = data.map((r) => `- id: ${r.id}\n  customer: ${r.customer}\n  amount: ${r.amount}\n  placed: "${r.placed}"\n  active: ${r.active}\n  note: "${r.note}"\n  region: ${r.region}`).join('\n');
    writeFileSync(file, `${body}\n`);
  },
  parquet: (file, data) => {
    const col = (name, f) => ({ name, data: data.map(f) });
    writeFileSync(
      file,
      Buffer.from(
        parquetWriteBuffer({
          columnData: [col('id', (r) => r.id), col('customer', (r) => r.customer), col('amount', (r) => r.amountNumber), col('placed', (r) => r.placed), col('active', (r) => r.active === 'true'), col('note', (r) => r.note), col('region', (r) => r.region)],
          rowGroupSize: 50_000,
        }),
      ),
    );
  },
  fixed: (file, data) => {
    writeFileSync(file, `${data.map((r) => `${r.id.padEnd(10)}${r.customer.padEnd(16)}${r.amount.padEnd(10)}${r.placed.padEnd(12)}${r.active.padEnd(6)}${r.note.padEnd(14)}${r.region}`).join('\n')}\n`);
  },
  ods: (file, data) => workbook(file, data, 'ods'),
  xlsb: (file, data) => xlsb(file, data),
};
function workbook(file, data, bookType) {
  const aoa = [['id', 'customer', 'amount', 'placed', 'active', 'note', 'region'], ...data.map((r) => [r.id, r.customer, r.amountNumber, r.placed, r.active, r.note, r.region])];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(aoa), 'Data');
  writeFileSync(file, XLSX.write(book, { type: 'buffer', bookType }));
}

// SheetJS's .xlsb writer keeps about 20 KB for every cell it writes (1.4 GB for 70,000 cells), so a 100,000-row file cannot be made
// with it. The sheet part is written here instead, record by record ([MS-XLSB]: BrtRowHdr, BrtCellSt, BrtCellReal), inside the
// package that SheetJS writes for a two-row sheet, so everything else in the file is SheetJS's own. The reader is the one under test.
async function xlsb(file, data) {
  const small = XLSX.utils.aoa_to_sheet([['a'], ['b']]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, small, 'Data');
  const zip = await JSZip.loadAsync(XLSX.write(book, { type: 'buffer', bookType: 'xlsb' }));
  const template = await zip.file('xl/worksheets/sheet1.bin').async('nodebuffer');
  // Split the template's records: what comes before the cells, and what comes after.
  const records = [];
  for (let i = 0; i < template.length; ) {
    const start = i;
    let id = template[i++] & 0x7f;
    if (template[i - 1] & 0x80) id |= (template[i++] & 0x7f) << 7;
    let length = 0;
    for (let shift = 0; shift < 28; shift += 7) {
      const byte = template[i++];
      length |= (byte & 0x7f) << shift;
      if (!(byte & 0x80)) break;
    }
    records.push({ id, bytes: template.subarray(start, i + length) });
    i += length;
  }
  const record = (id, payload) => {
    const head = [];
    if (id >= 0x80) head.push((id & 0x7f) | 0x80, id >> 7);
    else head.push(id);
    let length = payload.length;
    do {
      const byte = length & 0x7f;
      length >>= 7;
      head.push(length ? byte | 0x80 : byte);
    } while (length);
    return Buffer.concat([Buffer.from(head), payload]);
  };
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  const wide = (text) => Buffer.concat([u32(text.length), Buffer.from(text, 'utf16le')]);
  const rows = [['id', 'customer', 'amount', 'placed', 'active', 'note', 'region'], ...data.map((r) => [r.id, r.customer, r.amountNumber, r.placed, r.active, r.note, r.region])];
  const parts = [];
  const beginData = records.findIndex((r) => r.id === 0x91);
  for (const r of records.slice(0, beginData + 1)) {
    if (r.id === 0x94) parts.push(record(0x94, Buffer.concat([u32(0), u32(rows.length - 1), u32(0), u32(6)])));
    else parts.push(r.bytes);
  }
  rows.forEach((row, rowIndex) => {
    parts.push(record(0x00, Buffer.concat([u32(rowIndex), u32(0), Buffer.from([0x40, 0x01, 0, 0, 0]), u32(1), u32(0), u32(6)])));
    row.forEach((value, col) => {
      if (typeof value === 'number') {
        const real = Buffer.alloc(8);
        real.writeDoubleLE(value);
        parts.push(record(0x05, Buffer.concat([u32(col), u32(0), real])));
      } else {
        parts.push(record(0x06, Buffer.concat([u32(col), u32(0), wide(String(value))])));
      }
    });
  });
  for (const r of records.slice(records.findIndex((x) => x.id === 0x92))) parts.push(r.bytes);
  zip.file('xl/worksheets/sheet1.bin', Buffer.concat(parts));
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}
const layout = [
  { header: 'id', start: 1, width: 10 },
  { header: 'customer', start: 11, width: 16 },
  { header: 'amount', start: 27, width: 10 },
  { header: 'placed', start: 37, width: 12 },
  { header: 'active', start: 49, width: 6 },
  { header: 'note', start: 55, width: 14 },
  { header: 'region', start: 69, width: 4 },
];
const sideOf = (format, file) => (format === 'fixed' ? { file, format: 'fixed-width', layout } : { file });
const extension = { xml: 'xml', yaml: 'yaml', parquet: 'parquet', fixed: 'txt', ods: 'ods', xlsb: 'xlsb' };

if (writeMode) {
  // `--write <format> <rows> <reference|candidate> <file>`: the files are made in a process of their own, so that the memory
  // the writers use is not counted in the process that measures the run (a child process inherits its parent's peak).
  const [, , , format, rows_, side, file] = process.argv;
  await writers[format](file, rows(Number(rows_), side));
  process.exit(0);
}

// Each run is a process of its own that reports its peak resident set size when it ends (`process.resourceUsage().maxRSS`).
const wrapperDir = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-measure-wrapper-'));
const wrapper = path.join(wrapperDir, 'run.mjs');
writeFileSync(
  wrapper,
  `import { pathToFileURL } from 'node:url';
const cli = process.argv[2];
process.argv = [process.argv[0], cli, ...process.argv.slice(3)];
process.on('exit', () => process.stderr.write('\\nMAXRSS ' + process.resourceUsage().maxRSS + '\\n'));
await import(pathToFileURL(cli).href);
`,
);
const only = (process.env.FORMATS ?? '').split(',').filter(Boolean);
console.log('| Format | Rows | File (MB) | Time (s) | Peak memory (MB) | Exit | Verdict |');
console.log('|---|---:|---:|---:|---:|---:|---|');
const dir = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-measure-'));
try {
  for (const n of sizes) {
    for (const format of Object.keys(writers).filter((name) => only.length === 0 || only.includes(name))) {
      const reference = path.join(dir, `reference-${n}.${extension[format]}`);
      const comparison = path.join(dir, `comparison-${n}.${extension[format]}`);
      for (const [side, file] of [['reference', reference], ['candidate', comparison]]) {
        const made = spawnSync(process.execPath, [import.meta.filename, '--write', format, String(n), side, file], { stdio: 'inherit' });
        if (made.status !== 0) throw new Error(`could not write ${file}`);
      }
      const setup = path.join(dir, `setup-${format}-${n}.pramaan-mcp.json`);
      writeFileSync(setup, JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: sideOf(format, path.basename(comparison)), reference: sideOf(format, path.basename(reference)), keyPairs: [format === 'xml' ? '@id' : 'id'], threshold: 0, ignoreSign: false }));
      const args = [path.join(root, 'dist/cli.js'), 'compare', '--setup', setup, '--format', 'json'];
      const started = performance.now();
      const run = spawnSync(process.execPath, [wrapper, ...args], { encoding: 'utf8', maxBuffer: 1 << 30, env: { ...process.env, PRAMAAN_MCP_ROOTS: dir } });
      const seconds = (performance.now() - started) / 1000;
      const peak = /MAXRSS (\d+)/.exec(run.stderr ?? '');
      let verdict = `exit ${run.status}: ${(run.stderr ?? '').split('\n')[0]}`;
      try {
        verdict = JSON.parse(run.stdout).verdict.result;
      } catch {
        // not JSON: the message above stays
      }
      const r = { format, rows: n, megabytesOnDisk: +(statSync(comparison).size / 1048576).toFixed(1), seconds: +seconds.toFixed(1), peakMegabytes: peak ? Math.round(Number(peak[1]) / 1024) : null, status: run.status, verdict };
      console.log(`| ${r.format} | ${r.rows.toLocaleString('en-US')} | ${r.megabytesOnDisk} | ${r.seconds} | ${r.peakMegabytes ?? 'n/a'} | ${r.status} | ${r.verdict} |`);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
  rmSync(wrapperDir, { recursive: true, force: true });
}
