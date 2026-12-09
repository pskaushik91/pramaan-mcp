// Writes examples/: the same eight Reference orders and eight Comparison orders in CSV, JSON and Excel (SPEC §14.9).
// The files are committed; run `node scripts/make-examples.mjs` to write them again. The Excel files are written
// with fixed properties (no creation time), so the same data gives the same bytes.
import ExcelJS from 'exceljs';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.join(root, 'examples');
mkdirSync(folder, { recursive: true });

const columns = ['order_id', 'customer', 'amount', 'order_date', 'status'];
const reference = [
  ['1001', 'Asha Traders', 1200.5, '2027-04-03', 'shipped'],
  ['1002', 'Bharat Foods', 845, '2027-04-03', 'shipped'],
  ['1003', 'Chandra Textiles', 15000, '2027-04-04', 'pending'],
  ['1004', 'Deepa Stores', 230.75, '2027-04-05', 'shipped'],
  ['1005', 'Eshan Metals', 5600, '2027-04-05', 'cancelled'],
  ['1006', 'Farida Spices', 99.99, '2027-04-06', 'shipped'],
  ['1007', 'Gopal Cycles', 4100, '2027-04-07', 'pending'],
  ['1008', 'Hari Paints', 760.25, '2027-04-07', 'shipped'],
];
// The Comparison differs from the Reference in four ways: 1002 has two digits of the amount swapped, 1005 spells the
// status differently, 1006 is missing and 1009 is new.
const comparison = reference.map((row) => [...row]);
comparison[1][2] = 854;
comparison[4][4] = 'canceled';
comparison.splice(5, 1);
comparison.push(['1009', 'Ishwar Tools', 310, '2027-04-08', 'shipped']);

const csvCell = (value) => (/[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
const csv = (rows) => `${[columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
const json = (rows) => `${JSON.stringify(rows.map((row) => Object.fromEntries(columns.map((name, i) => [name, row[i]]))), null, 2)}\n`;

async function xlsx(rows, file) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Pramaan MCP examples';
  workbook.created = new Date(Date.UTC(2027, 3, 9));
  workbook.modified = new Date(Date.UTC(2027, 3, 9));
  const sheet = workbook.addWorksheet('Orders');
  sheet.addRow(columns);
  for (const [id, customer, amount, date, status] of rows) {
    const [y, m, d] = date.split('-').map(Number);
    sheet.addRow([id, customer, amount, new Date(Date.UTC(y, m - 1, d)), status]);
  }
  sheet.getColumn(4).numFmt = 'yyyy-mm-dd';
  for (const [index, width] of [10, 20, 12, 12, 12].entries()) sheet.getColumn(index + 1).width = width;
  await workbook.xlsx.writeFile(path.join(folder, file));
}

for (const [name, rows] of [['reference', reference], ['comparison', comparison]]) {
  writeFileSync(path.join(folder, `orders-${name}.csv`), csv(rows));
  writeFileSync(path.join(folder, `orders-${name}.json`), json(rows));
  await xlsx(rows, `orders-${name}.xlsx`);
}
writeFileSync(
  path.join(folder, 'orders.pramaan-mcp.json'),
  `${JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: { file: 'orders-comparison.json' }, reference: { file: 'orders-reference.json' }, keyPairs: ['order_id'] }, null, 2)}\n`,
);
console.log('examples written');
