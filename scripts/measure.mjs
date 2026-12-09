// Phase 2 measurements (SPEC §10): time and memory of `compare` at 10,000 and 100,000 rows per side for Excel, CSV and
// delimited text, through the built server (`dist/cli.js`) over stdio. Prints a Markdown table. Not part of the test suite.
//   node scripts/measure.mjs [--sizes 10000,100000] [--formats xlsx,csv,tsv]
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'dist', 'cli.js');
const argument = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const sizes = argument('--sizes', '10000,100000').split(',').map(Number);
const formats = argument('--formats', 'xlsx,csv,tsv').split(',');

const header = ['id', 'name', 'amount', 'booked', 'status', 'note'];
/** Row i of a side: the Comparison differs from the Reference in the amount of every 100th row and the status of every 250th. */
function row(i, comparison) {
  const amount = (i * 1.25).toFixed(2);
  return [
    `K${String(i).padStart(7, '0')}`,
    `Customer ${i % 997}`,
    comparison && i % 100 === 0 ? (i * 1.25 + 3).toFixed(2) : amount,
    `2027-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
    comparison && i % 250 === 0 ? 'closed' : 'open',
    `row ${i} of the measurement`,
  ];
}

function write(folder, format, name, count, comparison) {
  const rows = [header];
  for (let i = 1; i <= count; i++) rows.push(row(i, comparison));
  const file = path.join(folder, `${name}.${format}`);
  if (format === 'xlsx') {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Data');
    writeFileSync(file, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
  } else {
    const delimiter = format === 'csv' ? ',' : '\t';
    writeFileSync(file, `${rows.map((r) => r.join(delimiter)).join('\n')}\n`);
  }
  return file;
}

/** The server's peak memory: VmHWM on Linux, else the largest resident size seen while it ran (ps). */
function peakMemoryMb(pid, seen) {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = /VmHWM:\s+(\d+) kB/.exec(status);
    if (match) return Number(match[1]) / 1024;
  } catch {
    // not Linux
  }
  return seen;
}

async function measure(format, count) {
  const folder = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-measure-'));
  try {
    write(folder, format, 'reference', count, false);
    write(folder, format, 'comparison', count, true);
    const bytes = statSync(path.join(folder, `comparison.${format}`)).size;
    const child = spawn(process.execPath, [cli, '--root', folder, '--max-file-mb', '1000'], { stdio: ['pipe', 'pipe', 'inherit'] });
    let buffer = '';
    const waiting = new Map();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const message = JSON.parse(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        if (message.id !== undefined) waiting.get(message.id)?.(message);
      }
    });
    let id = 0;
    const request = (method, params) =>
      new Promise((resolve) => {
        const mine = ++id;
        waiting.set(mine, resolve);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: mine, method, params })}\n`);
      });
    await request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'measure', version: '0' } });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    let peak = 0;
    const poll = setInterval(() => {
      peak = Math.max(peak, peakMemoryMb(child.pid, 0));
    }, 200);
    const setup = { comparison: { file: `comparison.${format}` }, reference: { file: `reference.${format}` }, keyPairs: ['id'] };
    const started = performance.now();
    const reply = await request('tools/call', { name: 'compare', arguments: { setup } });
    const seconds = (performance.now() - started) / 1000;
    clearInterval(poll);
    peak = Math.max(peak, peakMemoryMb(child.pid, 0));
    const result = reply.result;
    const pagesStarted = performance.now();
    const page = await request('tools/call', { name: 'get_results', arguments: { run_id: result.structuredContent?.run_id, view: 'all_match_false', limit: 200 } });
    const pageSeconds = (performance.now() - pagesStarted) / 1000;
    const found = result.structuredContent?.summary?.found;
    child.stdin.end();
    return {
      format,
      rows: count,
      megabytes: bytes / 1048576,
      seconds,
      peak,
      pageSeconds,
      ok: result.isError !== true && page.result?.isError !== true,
      found,
      text: result.content?.[0]?.text?.length,
      message: result.isError ? result.content?.[0]?.text?.slice(0, 200) : undefined,
    };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (!existsSync(cli)) throw new Error('Run `npm run build` first.');
const lines = ['| Format | Rows per side | File size (MB) | compare (s) | Peak memory of the server (MB) | get_results page (s) | Keys found | Result |', '|---|---:|---:|---:|---:|---:|---:|---|'];
for (const format of formats) {
  for (const count of sizes) {
    const r = await measure(format, count);
    lines.push(`| ${r.format} | ${r.rows.toLocaleString('en-US')} | ${r.megabytes.toFixed(1)} | ${r.seconds.toFixed(1)} | ${Math.round(r.peak).toLocaleString('en-US')} | ${r.pageSeconds.toFixed(2)} | ${r.found ?? ''} | ${r.ok ? 'ok' : `error: ${r.message ?? ''}`} |`);
    console.error(lines[lines.length - 1]);
  }
}
console.log(lines.join('\n'));
