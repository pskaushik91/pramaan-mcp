#!/usr/bin/env node
/**
 * Writes the test files of the Format readers and Cross-format runs suites (SPEC §13) into tests/data/formats/, or into
 * the folder given as the first argument. The files are written byte for byte from the literals below, so a second
 * run gives identical files (a test regenerates them into a temporary folder and compares). Excel workbooks are not
 * written here: the tests build them from the descriptions in tests/expected/formats/cross.json.
 *
 * The expected tables for these files were written by hand, from SPEC §6.1, §6.4 and §6.5, before the readers existed
 * (tests/expected/formats/).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../tests/data/formats'));

function write(relative, content) {
  const file = path.join(out, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const utf8 = (text) => Buffer.from(text, 'utf8');

// ---------------------------------------------------------------------------------------------------- JSON readers

write(
  'json/basic.json',
  `[
  {"id": 1, "name": "Asha", "amount": 1250.50, "active": true, "joined": "2027-03-15", "note": null},
  {"id": 2, "name": "Ravi", "amount": 20, "active": false, "joined": "2027-03-16", "nickname": "R"},
  {"id": 3, "amount": 0.1, "name": "Meena", "active": true, "note": "gift", "joined": ""}
]
`,
);

write(
  'json/nested.json',
  `[
  {"id": 1, "customer": {"id": 7, "name": {"first": "Asha", "last": "Rao"}}, "meta": {}, "extra": null},
  {"id": 2, "customer": {"id": 8}, "meta": {"v": 1}, "extra": {"k": true}},
  {"id": 3, "customer": null}
]
`,
);

write(
  'json/arrays.json',
  `[
  {"id": 1, "tags": ["b", "a"], "items": [{"y": 2, "x": 1.0}, {"x": 1}], "empty": []},
  {"id": 2, "tags": ["b", "a"], "items": [{"x": 1.0, "y": 2}, {"x": 1}], "empty": [], "n": [1, 2.50, true, null, "é"]}
]
`,
);

write('json/wrapped-level2.json', `{"status": "ok", "data": {"orders": [{"id": 1}, {"id": 2}], "count": 2}, "links": ["a"]}\n`);
write('json/wrapped-level1.json', `{"orders": [{"id": 1, "v": "x"}], "total": 1}\n`);
write('json/two-arrays.json', `{"orders": [{"id": 1}, {"id": 2}], "refunds": [{"id": 9}], "nested": {"items": [{"k": 1}]}}\n`);
write('json/pointer-escapes.json', `{"a/b": {"c~d": [{"id": 1}]}, "x": [{"id": 2}], "y": [{"id": 3}]}\n`);
write('json/single-object.json', `{"id": 1, "name": "Asha", "tags": ["a"]}\n`);

write(
  'json/lossless.json',
  `[
  {"id": 1234567890123456789, "a": 9007199254740993, "b": 9007199254740992, "c": 1e400, "d": 0.1, "e": 1250.50, "f": -0, "g": 1E3, "h": 12345678901234567890.5, "i": 0.30000000000000004, "j": 1.5e-7, "k": 100000000000000000000, "l": 1e-400, "m": 123456789.123456789}
]
`,
);

write('json/duplicate-members.json', `[{"id": 1, "v": "first", "v": "second", "w": 1, "obj": {"p": 1, "p": 2}}, {"id": 2, "v": "x"}]\n`);
write('json/repeated-header.json', `[{"a.b": 1, "a": {"b": 2}, "c": 3}]\n`);
write('json/bom.json', Buffer.concat([BOM, utf8(`[{"id": 1}]\n`)]));
write(
  'json/unicode.json',
  `[{"name": "Zoë", "esc": "caf\\u00e9", "emoji": "\\ud83d\\ude00", "slash": "a\\/b\\n", "decomposed": "Cafe\\u0301"}]\n`,
);
write('json/empty-array.json', `[]\n`);
write('json/empty-objects.json', `[{}, {}]\n`);
write('json/empty-object.json', `{}\n`);
write('json/deep.json', `${'['.repeat(300)}${']'.repeat(300)}\n`);

// ------------------------------------------------------------------------------------------------ invalid JSON files

write('json/invalid-trailing-comma.json', `[\n  {"id": 1},\n]\n`);
write('json/invalid-unterminated.json', `[{"id": 1},\n{"id": 2}`);
write('json/invalid-empty.json', ``);
write('json/invalid-blank.json', `  \n\n`);
write('json/invalid-leading-zero.json', `[{"id": 01}]\n`);
write('json/invalid-nan.json', `[{"v": NaN}]\n`);
write('json/invalid-single-quotes.json', `[{'id': 1}]\n`);
write('json/invalid-control-char.json', `[{"note": "line1\nline2"}]\n`);
write('json/invalid-escape.json', `["a\\qb"]\n`);
write('json/invalid-unicode-escape.json', `["\\u12G4"]\n`);
write('json/invalid-trailing-content.json', `[{"id": 1}] x\n`);
write('json/jsonl-in-json.json', `{"id": 1}\n{"id": 2}\n`);
write('json/invalid-utf8.json', Buffer.concat([utf8(`[{"name": "Caf`), Buffer.from([0xe9]), utf8(`"}]\n`)]));
write('json/utf16le.json', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('[]', 'utf16le')]));
write('json/scalar-root.json', `42\n`);
write('json/array-of-scalars.json', `[1, 2]\n`);
write('json/mixed-records.json', `[{"id": 1}, null]\n`);

// ------------------------------------------------------------------------------------------------ JSON Lines readers

write(
  'jsonl/basic.jsonl',
  `{"id": 1, "name": "Asha", "amount": 1250.50}

{"id": 2, "name": "Ravi", "note": null}

{"id": 3, "name": "Meena", "amount": 0}
`,
);
write('jsonl/crlf.jsonl', `{"id": 1}\r\n{"id": 2}\r\n`);
write('jsonl/no-final-newline.jsonl', `{"id": 1}\n{"id": 2}`);
write('jsonl/bom.jsonl', Buffer.concat([BOM, utf8(`{"id": 1}\n{"id": 2}\n`)]));
write('jsonl/nested.jsonl', `{"id": 1, "customer": {"id": 7}, "tags": ["b", "a"]}\n{"id": 2, "customer": {"id": 8, "name": "Ravi"}, "tags": []}\n`);
write('jsonl/empty.jsonl', ``);
write('jsonl/blank-only.jsonl', `\n\n`);
write('jsonl/invalid-line.jsonl', `{"id": 1}\n{"id": 2,}\n{"id": 3}\n`);
write('jsonl/not-object.jsonl', `{"id": 1}\n[1, 2]\n`);
write('jsonl/two-values-on-a-line.jsonl', `{"id": 1} {"id": 2}\n`);
write('jsonl/invalid-utf8.jsonl', Buffer.concat([utf8(`{"id": 1}\n{"name": "Caf`), Buffer.from([0xe9]), utf8(`"}\n`)]));

// ------------------------------------------------------------------------------------------------- cross-format data
// Base data set: the same six and six rows in CSV, TSV, JSON and JSON Lines (Excel: tests/expected/formats/cross.json).

const BASELINE = [
  ['A-001', 'Asha', '100.00', '2027-03-15', 'TRUE', 'first'],
  ['A-002', 'Ravi', '250.50', '2027-03-15', 'FALSE', ''],
  ['A-003', 'Meena', '75', '2027-03-16', 'TRUE', 'gift'],
  ['A-004', 'Kiran', '20.25', '2027-03-16', 'TRUE', ''],
  ['A-005', 'Dev', '300', '2027-03-17', 'FALSE', 'rush'],
  ['A-006', 'Tara', '10', '2027-03-18', 'TRUE', ''],
];
const CANDIDATE = [
  ['A-001', 'Asha', '100', '2027-03-15', 'TRUE', 'first'],
  ['A-002', 'Ravi', '260.50', '2027-03-15', 'FALSE', ''],
  ['A-003', 'Meena', '75.00', '2027-03-17', 'TRUE', 'gift'],
  ['A-005', 'Dev', '300', '2027-03-17', 'TRUE', 'rush'],
  ['A-006', 'Tara', '10', '2027-03-18', 'TRUE', 'N/A'],
  ['A-007', 'Sunil', '40', '2027-03-19', 'TRUE', 'new'],
];
const BASE_HEADER = ['id', 'customer', 'amount', 'placed_on', 'active', 'note'];
const delimited = (header, rows, delimiter) => [header, ...rows].map((row) => row.join(delimiter)).join('\n') + '\n';

write('cross/base/baseline.csv', delimited(BASE_HEADER, BASELINE, ','));
write('cross/base/candidate.csv', delimited(BASE_HEADER, CANDIDATE, ','));
write('cross/base/baseline.tsv', delimited(BASE_HEADER, BASELINE, '\t'));
write('cross/base/candidate.tsv', delimited(BASE_HEADER, CANDIDATE, '\t'));

// In JSON the amounts are numbers (written as in the CSV), the flags are booleans, and the note is a string, null or missing.
const baselineRecords = [
  `{"id": "A-001", "customer": "Asha", "amount": 100.00, "placed_on": "2027-03-15", "active": true, "note": "first"}`,
  `{"id": "A-002", "customer": "Ravi", "amount": 250.50, "placed_on": "2027-03-15", "active": false, "note": null}`,
  `{"id": "A-003", "customer": "Meena", "amount": 75, "placed_on": "2027-03-16", "active": true, "note": "gift"}`,
  `{"id": "A-004", "customer": "Kiran", "amount": 20.25, "placed_on": "2027-03-16", "active": true}`,
  `{"id": "A-005", "customer": "Dev", "amount": 300, "placed_on": "2027-03-17", "active": false, "note": "rush"}`,
  `{"id": "A-006", "customer": "Tara", "amount": 10, "placed_on": "2027-03-18", "active": true, "note": ""}`,
];
const candidateRecords = [
  `{"id": "A-001", "customer": "Asha", "amount": 100, "placed_on": "2027-03-15", "active": true, "note": "first"}`,
  `{"id": "A-002", "customer": "Ravi", "amount": 260.50, "placed_on": "2027-03-15", "active": false, "note": null}`,
  `{"id": "A-003", "customer": "Meena", "amount": 75.00, "placed_on": "2027-03-17", "active": true, "note": "gift"}`,
  `{"id": "A-005", "customer": "Dev", "amount": 300, "placed_on": "2027-03-17", "active": true, "note": "rush"}`,
  `{"id": "A-006", "customer": "Tara", "amount": 10, "placed_on": "2027-03-18", "active": true, "note": "N/A"}`,
  `{"id": "A-007", "customer": "Sunil", "amount": 40, "placed_on": "2027-03-19", "active": true, "note": "new"}`,
];
const asJson = (records) => `[\n${records.map((r) => `  ${r}`).join(',\n')}\n]\n`;
// JSON Lines files carry a blank line between records, which a reader skips.
const asJsonl = (records) => `${records.join('\n\n')}\n`;
write('cross/base/baseline.json', asJson(baselineRecords));
write('cross/base/candidate.json', asJson(candidateRecords));
write('cross/base/baseline.jsonl', asJsonl(baselineRecords));
write('cross/base/candidate.jsonl', asJsonl(candidateRecords));

// Typed data set: values whose type the format states (JSON numbers) against the same text in delimited text.
const TYPED_HEADER = ['ref', 'amount', 'flag', 'note'];
write(
  'cross/typed/baseline.csv',
  `${TYPED_HEADER.join(',')}\n1250.50,10,TRUE,alpha\n007,1e3,FALSE,\n1234567890123456789,"1,250.50",TRUE,\n42,0.1,TRUE,x\n`,
);
write('cross/typed/candidate.csv', `${TYPED_HEADER.join(',')}\n1250.50,10.0,TRUE,alpha\n7,1000,FALSE,\n1234567890123456789,1250.5,TRUE,N/A\n42,0.2,TRUE,x\n`);
write(
  'cross/typed/baseline.tsv',
  `${TYPED_HEADER.join('\t')}\n1250.50\t10\tTRUE\talpha\n007\t1e3\tFALSE\t\n1234567890123456789\t1,250.50\tTRUE\t\n42\t0.1\tTRUE\tx\n`,
);
write('cross/typed/candidate.tsv', `${TYPED_HEADER.join('\t')}\n1250.50\t10.0\tTRUE\talpha\n7\t1000\tFALSE\t\n1234567890123456789\t1250.5\tTRUE\tN/A\n42\t0.2\tTRUE\tx\n`);
const typedBaseline = [
  `{"ref": 1250.50, "amount": 10, "flag": true, "note": "alpha"}`,
  `{"ref": "007", "amount": 1e3, "flag": false, "note": null}`,
  `{"ref": 1234567890123456789, "amount": "1,250.50", "flag": true, "note": ""}`,
  `{"ref": 42, "amount": 0.1, "flag": true, "note": "x"}`,
];
const typedCandidate = [
  `{"ref": 1250.50, "amount": 10.0, "flag": true, "note": "alpha"}`,
  `{"ref": 7, "amount": 1000, "flag": false}`,
  `{"ref": "1234567890123456789", "amount": 1250.5, "flag": true, "note": "N/A"}`,
  `{"ref": 42, "amount": 0.2, "flag": true, "note": "x"}`,
];
write('cross/typed/baseline.json', asJson(typedBaseline));
write('cross/typed/candidate.json', asJson(typedCandidate));
write('cross/typed/baseline.jsonl', asJsonl(typedBaseline));
write('cross/typed/candidate.jsonl', asJsonl(typedCandidate));

// ----------------------------------------------------------------------------------------------- suggest_setup data

// s1: the same three orders as a JSON file (the array is at /data/orders) and as a JSON Lines file; only one total differs.
write(
  'suggest/s1/data.json',
  `{"data": {"orders": [
  {"id": "A-1", "customer": {"id": 7}, "total": 10.5},
  {"id": "A-2", "customer": {"id": 8}, "total": 20},
  {"id": "A-3", "customer": {"id": 9}, "total": 30}
]}}
`,
);
write(
  'suggest/s1/data.jsonl',
  `{"id": "A-1", "customer": {"id": 7}, "total": 10.5}
{"id": "A-2", "customer": {"id": 8}, "total": 25}
{"id": "A-3", "customer": {"id": 9}, "total": 30}
`,
);
// s2: a JSON file against a CSV file whose headers are spelled differently (dotted, camel case, snake case).
write(
  'suggest/s2/orders.json',
  `[
  {"order": {"id": "A-1"}, "customerId": 7, "total": 10.5, "created_at": "2027-03-15"},
  {"order": {"id": "A-2"}, "customerId": 8, "total": 20, "created_at": "2027-03-16"},
  {"order": {"id": "A-3"}, "customerId": 9, "total": 30, "created_at": "2027-03-17"}
]
`,
);
write('suggest/s2/orders.csv', `Order ID,Customer ID,total,Created At\nA-1,7,10.5,2027-03-15\nA-2,8,20,2027-03-16\nA-3,9,30,2027-03-17\n`);
