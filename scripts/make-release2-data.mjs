#!/usr/bin/env node
/**
 * Writes the test files of Phase 8 (XML, YAML, Parquet, fixed-width text and the cross-format data sets of Release 2;
 * SPEC §6.6 to §6.9, §13) into tests/data/release2/, or into the folder given as the first argument. Text files are written
 * byte for byte from the literals below. Parquet files are written with hyparquet-writer (a development dependency) from
 * the values below. The files compressed with GZIP and ZSTD (compressed-*.parquet) use Node's zlib, whose output is not the
 * same on every platform, so a test checks only that they read, and not their bytes. Workbooks (.ods, .xlsb) are not written
 * here: the tests build them from the descriptions in tests/expected/formats/release2/spreadsheets.json and cross2.json.
 *
 * The expected tables for these files were written by hand, from SPEC §6.1 and §6.6 to §6.9, before the readers existed
 * (tests/expected/formats/release2/).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { parquetWriteBuffer } from 'hyparquet-writer';

const out = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../tests/data/release2'));

function write(relative, content) {
  const file = path.join(out, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const utf8 = (text) => Buffer.from(text, 'utf8');

// ------------------------------------------------------------------------------------------------------------- XML

write(
  'xml/basic.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<!-- orders -->
<Orders>
  <Order id="A-001" status="open">
    <Customer>Asha</Customer>
    <Amount>1250.50</Amount>
    <Note></Note>
  </Order>
  <Order id="A-002">
    <Customer>Ravi &amp; Sons</Customer>
    <Amount currency="INR">20</Amount>
    <Placed>2027-03-15</Placed>
  </Order>
  <Order id="A-003" status="closed">
    <Customer><![CDATA[Meena <vip>]]></Customer>
    <Amount>0.1</Amount>
    <Note>gift</Note>
  </Order>
</Orders>
`,
);
write(
  'xml/records.xml',
  `<Export><Meta><Count>2</Count></Meta><Data><Orders><Order id="1"><V>a</V></Order><Order id="2"><V>b</V></Order></Orders><Refunds><Refund id="9"/></Refunds></Data></Export>\n`,
);
write(
  'xml/two-names.xml',
  `<Root><Order id="1"/><Order id="2"/><Refund id="9"/><Refund id="10"/></Root>\n`,
);
write(
  'xml/multi-parent.xml',
  `<Catalog><Shelf name="s1"><Book id="1"/><Book id="2"/></Shelf><Shelf name="s2"><Book id="3"/></Shelf></Catalog>\n`,
);
write(
  'xml/namespaces.xml',
  `<root xmlns="urn:a" xmlns:b="urn:b" xmlns:c="urn:c">
  <item b:code="X1" c:code="Y1"><b:name>Asha</b:name><c:age>30</c:age><b:tag>t</b:tag></item>
  <item b:code="X2" c:code="Y2"><b:name>Ravi</b:name><c:age>31</c:age></item>
</root>
`,
);
write('xml/mixed.xml', `<List><Row><Name>Asha<Sub>x</Sub> Rao</Name><K>1</K></Row><Row><Name>Ravi</Name><K>2</K></Row></List>\n`);
write(
  'xml/entities.xml',
  `<T><R a="x&#10;y\tz &lt; &#x41;"><V>&lt;b&gt; &quot;q&quot; &apos;s&apos; &#65;&#x263A; é</V><W>  padded  </W><X> </X></R><R a="2"><V>2</V></R></T>\n`,
);
write('xml/crlf.xml', `<T>\r\n<R><V>line1\r\nline2</V></R>\r\n<R><V>a</V></R>\r\n</T>\r\n`);
write('xml/bom.xml', Buffer.concat([BOM, utf8(`<T><R><V>1</V></R><R><V>2</V></R></T>\n`)]));
write(
  'xml/utf16le.xml',
  Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`<T><R><V>Zoë</V></R><R><V>2</V></R></T>\n`, 'utf16le')]),
);
write(
  'xml/latin1.xml',
  Buffer.concat([utf8(`<?xml version="1.0" encoding="ISO-8859-1"?>\n<T><R><V>Caf`), Buffer.from([0xe9]), utf8(`</V></R><R><V>b</V></R></T>\n`)]),
);
write(
  'xml/doctype-plain.xml',
  `<?xml version="1.0"?>
<!DOCTYPE Orders SYSTEM "orders.dtd">
<Orders><Order id="1"/><Order id="2"/></Orders>
`,
);
write('xml/orders.dtd', `<!ATTLIST Order status CDATA "open">\n<!ENTITY dtdonly "from the dtd">\n`);
write(
  'xml/doctype-subset.xml',
  `<?xml version="1.0"?>
<!DOCTYPE Orders [
  <!ELEMENT Orders (Order*)>
  <!ATTLIST Order status CDATA "open">
]>
<Orders><Order id="1"/><Order id="2"/></Orders>
`,
);
write('xml/empty-elements.xml', `<T><R><A/><B></B><C a="1"/></R><R><A>x</A></R></T>\n`);
write('xml/deep.xml', `${'<a>'.repeat(300)}${'</a>'.repeat(300)}\n`);
write('xml/no-repeat.xml', `<Order><A>1</A><B>2</B></Order>\n`);
write(
  'xml/repeat-deep.xml',
  `<Root><A><B><C>1</C><C>2</C></B><B><C>3</C></B></A><D><E>1</E><E>2</E></D></Root>\n`,
);

// Security: documents that declare entities are refused, never expanded and never fetched.
write(
  'xml/xxe-file.xml',
  `<?xml version="1.0"?>
<!DOCTYPE T [ <!ENTITY xxe SYSTEM "file:///etc/hostname"> ]>
<T><R><V>&xxe;</V></R><R><V>2</V></R></T>
`,
);
write(
  'xml/xxe-http.xml',
  `<?xml version="1.0"?>
<!DOCTYPE T [ <!ENTITY xxe SYSTEM "http://127.0.0.1:9/never"> ]>
<T><R><V>&xxe;</V></R><R><V>2</V></R></T>
`,
);
write(
  'xml/parameter-entity.xml',
  `<?xml version="1.0"?>
<!DOCTYPE T [ <!ENTITY % remote SYSTEM "http://127.0.0.1:9/never.dtd"> %remote; ]>
<T><R><V>1</V></R><R><V>2</V></R></T>
`,
);
const laughs = [`<!ENTITY lol "lol">`];
for (let i = 1; i <= 9; i++) laughs.push(`<!ENTITY lol${i} "${`&lol${i - 1 || ''};`.replace('&lol;', '&lol;').repeat(10)}">`);
write(
  'xml/billion-laughs.xml',
  `<?xml version="1.0"?>
<!DOCTYPE lolz [
${laughs.join('\n')}
]>
<lolz><R><V>&lol9;</V></R><R><V>2</V></R></lolz>
`,
);
write(
  'xml/quadratic-blowup.xml',
  `<?xml version="1.0"?>
<!DOCTYPE T [ <!ENTITY a "${'x'.repeat(2000)}"> ]>
<T><R><V>${'&a;'.repeat(2000)}</V></R><R><V>2</V></R></T>
`,
);
write('xml/undeclared-entity.xml', `<T><R><V>&nbsp;</V></R></T>\n`);

// Invalid files.
write('xml/invalid-mismatch.xml', `<A><B>x</A>\n`);
write('xml/invalid-unclosed.xml', `<A><B>x</B>\n`);
write('xml/invalid-empty.xml', ``);
write('xml/invalid-unquoted.xml', `<A b=1/>\n`);
write('xml/invalid-duplicate-attribute.xml', `<A><B x="1" x="2"/></A>\n`);
write('xml/invalid-two-roots.xml', `<A/><B/>\n`);
write('xml/invalid-text-first.xml', `hello<A/>\n`);
write('xml/invalid-lt-in-attribute.xml', `<A><B x="a<b"/></A>\n`);
write('xml/invalid-bad-char-ref.xml', `<A><B>&#0;</B></A>\n`);
write('xml/invalid-utf8.xml', Buffer.concat([utf8(`<T><R><V>Caf`), Buffer.from([0xe9]), utf8(`</V></R></T>\n`)]));
write('xml/invalid-closing-only.xml', `</A>\n`);
write('xml/invalid-unterminated-comment.xml', `<A><!-- never ends</A>\n`);

// ------------------------------------------------------------------------------------------------------------ YAML

write(
  'yaml/basic.yaml',
  `- id: 1
  name: Asha
  amount: 1250.50
  active: true
  joined: 2027-03-15
  note: null
- id: 2
  name: Ravi
  amount: 20
  active: false
  joined: 2027-03-16
  nickname: R
- amount: 0.1
  name: Meena
  id: 3
  active: yes
  note: gift
  joined: ""
`,
);
write(
  'yaml/core-schema.yaml',
  `country: NO
"on": on
"off": off
"yes": y
v: Yes
tilde: ~
empty:
date: 2027-03-15
stamp: 2027-03-15T10:30:00Z
version: 1.10
octal: 0o17
hex: 0x1F
sexagesimal: 1:30
lead0: 007
plus: +5
neg: -12.5
exp: 1e3
inf: .inf
nan: .nan
str: "123"
quoted_true: "true"
tagged: !!str 123
multi: |
  line1
  line2
folded: >
  a
  b
`,
);
write(
  'yaml/anchors.yaml',
  `defaults: &d
  region: south
  tier: 1
orders:
  - id: 1
    <<: *d
  - id: 2
    region: &r north
    zone: *r
`,
);
write(
  'yaml/multi-document.yaml',
  `---
id: 1
name: Asha
---
id: 2
name: Ravi
tags: [a, b]
...
`,
);
write(
  'yaml/wrapped.yaml',
  `status: ok
data:
  orders:
    - id: 1
    - id: 2
  count: 2
`,
);
write(
  'yaml/flow.yaml',
  `# a comment
- {id: 1, name: "Zoë", tags: [b, a], n: [1, 2.50, true, ~, "é"], e: {}, l: []}
- {id: 2, name: 'it''s', tags: [b, a]}
`,
);
write(
  'yaml/duplicate-keys.yaml',
  `- id: 1
  v: first
  v: second
  w: 1
`,
);
write('yaml/bom.yaml', Buffer.concat([BOM, utf8(`- id: 1\n- id: 2\n`)]));
write('yaml/empty.yaml', ``);
write('yaml/comments-only.yaml', `# nothing here\n`);
write('yaml/scalar-root.yaml', `just text\n`);
write('yaml/not-objects.yaml', `- 1\n- 2\n`);
write('yaml/single-mapping.yaml', `id: 1\nname: Asha\ntags: [a]\n`);
write('yaml/two-arrays.yaml', `orders:\n  - id: 1\n  - id: 2\nrefunds:\n  - id: 9\n`);
write('yaml/invalid-flow.yaml', `- id: 1\n  name: [unclosed\n- id: 2\n`);
write('yaml/invalid-tab.yaml', `- id: 1\n\tname: x\n`);
write('yaml/invalid-utf8.yaml', Buffer.concat([utf8(`- name: Caf`), Buffer.from([0xe9]), utf8(`\n`)]));
write('yaml/undefined-alias.yaml', `- *missing\n`);
write(
  'yaml/alias-bomb.yaml',
  `a: &a ["lol","lol","lol","lol","lol","lol","lol","lol","lol"]
b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]
c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]
d: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]
e: &e [*d,*d,*d,*d,*d,*d,*d,*d,*d]
f: &f [*e,*e,*e,*e,*e,*e,*e,*e,*e]
g: [*f,*f,*f,*f,*f,*f,*f,*f,*f]
`,
);

// ------------------------------------------------------------------------------------------------------ fixed-width

const pad = (text, width, right = false) => (right ? String(text).padStart(width) : String(text).padEnd(width));
const fixedLine = (id, name, amount, placed) => `${pad(id, 5)}${pad(name, 10)}${pad(amount, 8, true)}${pad(placed, 10)}`;
write(
  'fixed-width/basic.txt',
  [fixedLine('A-001', 'Asha', '1250.50', '2027-03-15'), `${pad('A-002', 5)}${pad('Ravi', 10)}${pad('20.00', 8, true)}`, fixedLine('A-003', 'Meena', '0.10', '2027-03-17')].join('\n') + '\n',
);
write(
  'fixed-width/crlf.txt',
  [fixedLine('A-001', 'Asha', '1250.50', '2027-03-15'), '', fixedLine('A-003', 'Meena', '0.10', '2027-03-17')].join('\r\n'),
);
write('fixed-width/unicode.txt', `😀abZoë x\nb😀cdAnn  y\n`);
write('fixed-width/latin1.txt', Buffer.concat([utf8(`A-001Caf`), Buffer.from([0xe9]), utf8(`      \n`)]));
write('fixed-width/short-lines.txt', `A-001Asha\nA-002\n\nA\n`);
write('fixed-width/bom.txt', Buffer.concat([BOM, utf8(`A-001Asha\n`)]));
write('fixed-width/empty.txt', ``);
write('fixed-width/blank-fields.txt', `A-001          \n     Ravi      \n`);

// ------------------------------------------------------------------------------------------------------------ Parquet

const day = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
/** One OPTIONAL column of a Parquet schema. */
const col = (name, kind, data, extra = {}) => ({ name, kind, data, extra });
const KINDS = {
  INT32: { type: 'INT32' },
  INT64: { type: 'INT64' },
  FLOAT: { type: 'FLOAT' },
  DOUBLE: { type: 'DOUBLE' },
  BOOLEAN: { type: 'BOOLEAN' },
  STRING: { type: 'BYTE_ARRAY', converted_type: 'UTF8' },
  BINARY: { type: 'BYTE_ARRAY' },
  DATE: { type: 'INT32', converted_type: 'DATE' },
  TIMESTAMP_MILLIS: { type: 'INT64', converted_type: 'TIMESTAMP_MILLIS' },
  TIMESTAMP_MICROS: { type: 'INT64', converted_type: 'TIMESTAMP_MICROS' },
};
function parquet(columns, options = {}) {
  const schema = [{ name: 'root', num_children: columns.length }];
  for (const column of columns) {
    if (column.kind === 'LIST_STRING') {
      schema.push(
        { name: column.name, repetition_type: 'OPTIONAL', converted_type: 'LIST', num_children: 1 },
        { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
        { name: 'element', type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'OPTIONAL' },
      );
    } else if (column.kind === 'STRUCT_XY') {
      schema.push(
        { name: column.name, repetition_type: 'OPTIONAL', num_children: 2 },
        { name: 'x', type: 'INT32', repetition_type: 'OPTIONAL' },
        { name: 'y', type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'OPTIONAL' },
      );
    } else if (column.kind === 'DECIMAL') {
      schema.push({ name: column.name, converted_type: 'DECIMAL', repetition_type: 'OPTIONAL', ...column.extra });
    } else {
      schema.push({ name: column.name, repetition_type: 'OPTIONAL', ...KINDS[column.kind] });
    }
  }
  const buffer = parquetWriteBuffer({
    columnData: columns.map((column) => ({ name: column.name, data: column.data })),
    schema,
    ...options,
  });
  return Buffer.from(buffer);
}

write(
  'parquet/basic.parquet',
  parquet([
    col('id', 'INT32', [1, 2, 3]),
    col('big', 'INT64', [1234567890123456789n, 2n, null]),
    col('f', 'FLOAT', [0.1, 2.5, 3]),
    col('d', 'DOUBLE', [0.1, 2.5, 3]),
    col('s', 'STRING', ['a', '', null]),
    col('b', 'BOOLEAN', [true, false, null]),
    col('day', 'DATE', [day(2027, 3, 15), day(2027, 3, 16), null]),
    col('ts', 'TIMESTAMP_MILLIS', [new Date(Date.UTC(2027, 2, 15, 10, 30, 45)), null, new Date(0)]),
  ]),
);
write(
  'parquet/decimals.parquet',
  parquet([
    col('price', 'DECIMAL', [125050n, -5n, 0n, null], { type: 'INT64', scale: 2, precision: 12 }),
    col('wide', 'DECIMAL', [1234567890123456789012n, 710n, -1n, null], { type: 'FIXED_LEN_BYTE_ARRAY', type_length: 16, scale: 2, precision: 38 }),
    col('whole', 'DECIMAL', [7, -12, 0, null], { type: 'INT32', scale: 0, precision: 9 }),
  ]),
);
write(
  'parquet/special.parquet',
  parquet([col('d', 'DOUBLE', [NaN, Infinity, -Infinity, -0, 1e21, 1.5e-7, 0.30000000000000004])]),
);
write(
  'parquet/nested.parquet',
  parquet([
    col('id', 'INT32', [1, 2, 3]),
    col('tags', 'LIST_STRING', [['b', 'a'], [], null]),
    col('st', 'STRUCT_XY', [{ x: 1, y: 'q' }, null, { x: 2, y: null }]),
  ]),
);
write(
  'parquet/row-groups.parquet',
  parquet(
    [col('id', 'INT32', [1, 2, 3, 4, 5]), col('name', 'STRING', ['a', 'b', 'c', 'd', 'e'])],
    { rowGroupSize: 2 },
  ),
);
write(
  'parquet/timestamps.parquet',
  parquet([
    col('millis', 'TIMESTAMP_MILLIS', [new Date(Date.UTC(2027, 2, 15, 0, 0, 0)), new Date(Date.UTC(2027, 2, 15, 23, 59, 0)), new Date(Date.UTC(1969, 11, 31, 23, 59, 59))]),
    col('micros', 'TIMESTAMP_MICROS', [1805000000000000n, 0n, -1n]),
    col('day', 'DATE', [day(1969, 12, 31), day(1970, 1, 1), day(2100, 2, 28)]),
  ]),
);
write('parquet/binary.parquet', parquet([col('b', 'BINARY', [Uint8Array.from([0, 255, 16]), Uint8Array.from([]), null])]));
write('parquet/no-rows.parquet', parquet([col('id', 'INT32', []), col('name', 'STRING', [])]));
write('parquet/uncompressed.parquet', parquet([col('id', 'INT32', [1, 2, 3]), col('name', 'STRING', ['a', 'b', 'c'])], { codec: 'UNCOMPRESSED' }));
write('parquet/compressed-gzip.parquet', parquet([col('id', 'INT32', [1, 2, 3]), col('name', 'STRING', ['a', 'b', 'c'])], { codec: 'GZIP', compressors: { GZIP: (input) => new Uint8Array(zlib.gzipSync(input)) } }));
write('parquet/compressed-zstd.parquet', parquet([col('id', 'INT32', [1, 2, 3]), col('name', 'STRING', ['a', 'b', 'c'])], { codec: 'ZSTD', compressors: { ZSTD: (input) => new Uint8Array(zlib.zstdCompressSync(input)) } }));
write('parquet/not-parquet.parquet', `id,name\n1,a\n`);
write('parquet/truncated.parquet', parquet([col('id', 'INT32', [1, 2, 3]), col('name', 'STRING', ['a', 'b', 'c'])]).subarray(0, 60));
write('parquet/empty.parquet', Buffer.alloc(0));

// ------------------------------------------------------------------------- cross-format data sets for Release 2
// The base and typed data sets of tests/data/formats/cross/ (same values) as XML, YAML, Parquet and fixed-width text.
const BASE = {
  baseline: [
    ['A-001', 'Asha', 100, [2027, 3, 15], true, 'first'],
    ['A-002', 'Ravi', 250.5, [2027, 3, 15], false, null],
    ['A-003', 'Meena', 75, [2027, 3, 16], true, 'gift'],
    ['A-004', 'Kiran', 20.25, [2027, 3, 16], true, null],
    ['A-005', 'Dev', 300, [2027, 3, 17], false, 'rush'],
    ['A-006', 'Tara', 10, [2027, 3, 18], true, null],
  ],
  candidate: [
    ['A-001', 'Asha', 100, [2027, 3, 15], true, 'first'],
    ['A-002', 'Ravi', 260.5, [2027, 3, 15], false, null],
    ['A-003', 'Meena', 75, [2027, 3, 17], true, 'gift'],
    ['A-005', 'Dev', 300, [2027, 3, 17], true, 'rush'],
    ['A-006', 'Tara', 10, [2027, 3, 18], true, 'N/A'],
    ['A-007', 'Sunil', 40, [2027, 3, 19], true, 'new'],
  ],
};
const iso = ([y, m, d]) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const amountText = (n) => String(n);
for (const [which, rows] of Object.entries(BASE)) {
  const file = (name) => `cross2/base/${which}.${name}`;
  write(
    file('xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<Orders>\n${rows
      .map(
        (r) =>
          `  <Order><id>${r[0]}</id><customer>${r[1]}</customer><amount>${amountText(r[2])}</amount><placed_on>${iso(r[3])}</placed_on><active>${r[4]}</active>${r[5] === null ? '<note/>' : `<note>${r[5]}</note>`}</Order>\n`,
      )
      .join('')}</Orders>\n`,
  );
  write(
    file('yaml'),
    rows
      .map((r) => `- id: ${r[0]}\n  customer: ${r[1]}\n  amount: ${amountText(r[2])}\n  placed_on: "${iso(r[3])}"\n  active: ${r[4]}\n  note: ${r[5] === null ? 'null' : r[5]}\n`)
      .join(''),
  );
  write(
    file('parquet'),
    parquet([
      col('id', 'STRING', rows.map((r) => r[0])),
      col('customer', 'STRING', rows.map((r) => r[1])),
      col('amount', 'DOUBLE', rows.map((r) => r[2])),
      col('placed_on', 'DATE', rows.map((r) => day(...r[3]))),
      col('active', 'BOOLEAN', rows.map((r) => r[4])),
      col('note', 'STRING', rows.map((r) => r[5])),
    ]),
  );
  write(
    file('txt'),
    rows.map((r) => `${pad(r[0], 5)}${pad(r[1], 8)}${pad(amountText(r[2]), 8, true)} ${iso(r[3])} ${pad(String(r[4]).toUpperCase(), 6)}${r[5] ?? ''}`.trimEnd()).join('\n') + '\n',
  );
}

const TYPED = {
  baseline: [
    { ref: '1250.50', amount: '10', flag: true, note: 'alpha' },
    { ref: '007', amount: '1000', flag: false, note: null },
    { ref: '1234567890123456789', amount: '1,250.50', flag: true, note: null },
    { ref: '42', amount: '0.1', flag: true, note: 'x' },
  ],
  candidate: [
    { ref: '1250.50', amount: '10', flag: true, note: 'alpha' },
    { ref: '7', amount: '1000', flag: false, note: null },
    { ref: '1234567890123456789', amount: '1250.5', flag: true, note: 'N/A' },
    { ref: '42', amount: '0.2', flag: true, note: 'x' },
  ],
};
for (const [which, rows] of Object.entries(TYPED)) {
  const file = (name) => `cross2/typed/${which}.${name}`;
  write(
    file('xml'),
    `<Rows>\n${rows.map((r) => `  <Row><ref>${r.ref}</ref><amount>${r.amount}</amount><flag>${r.flag}</flag>${r.note === null ? '<note/>' : `<note>${r.note}</note>`}</Row>\n`).join('')}</Rows>\n`,
  );
  // YAML states types: plain numbers are numbers, quoted text is text.
  const yamlRows = {
    baseline: [
      `{ref: 1250.50, amount: 10, flag: true, note: alpha}`,
      `{ref: "007", amount: 1e3, flag: false, note: null}`,
      `{ref: 1234567890123456789, amount: "1,250.50", flag: true, note: ""}`,
      `{ref: 42, amount: 0.1, flag: true, note: x}`,
    ],
    candidate: [
      `{ref: 1250.50, amount: 10.0, flag: true, note: alpha}`,
      `{ref: 7, amount: 1000, flag: false}`,
      `{ref: "1234567890123456789", amount: 1250.5, flag: true, note: N/A}`,
      `{ref: 42, amount: 0.2, flag: true, note: x}`,
    ],
  };
  write(file('yaml'), yamlRows[which].map((r) => `- ${r}\n`).join(''));
  write(
    file('parquet'),
    parquet([
      col('ref', 'STRING', rows.map((r) => r.ref)),
      col('amount', 'STRING', rows.map((r) => r.amount)),
      col('flag', 'BOOLEAN', rows.map((r) => r.flag)),
      col('note', 'STRING', rows.map((r) => r.note)),
    ]),
  );
  write(file('txt'), rows.map((r) => `${pad(r.ref, 20)}${pad(r.amount, 9)}${pad(String(r.flag), 6)}${r.note ?? ''}`.trimEnd()).join('\n') + '\n');
}

// A tiny folder for list_files and the file-type checks.
write('listing/a.xml', `<T><R><V>1</V></R><R><V>2</V></R></T>\n`);
write('listing/b.yaml', `- id: 1\n- id: 2\n`);
write('listing/c.yml', `- id: 1\n`);
write('listing/d.parquet', parquet([col('id', 'INT32', [1, 2])]));
write('listing/e.txt', `A-001Asha\n`);
write('listing/notes.md', `not a data file\n`);

// suggest_setup: the s1 and s2 data of tests/data/formats/suggest/ in the new formats.
write(
  'suggest/s1/orders.xml',
  `<Orders>
  <Order><id>A-1</id><customer><id>7</id></customer><total>10.5</total></Order>
  <Order><id>A-2</id><customer><id>8</id></customer><total>20</total></Order>
  <Order><id>A-3</id><customer><id>9</id></customer><total>30</total></Order>
</Orders>
`,
);
write(
  'suggest/s1/orders.yaml',
  `- {id: A-1, customer: {id: 7}, total: 10.5}
- {id: A-2, customer: {id: 8}, total: 25}
- {id: A-3, customer: {id: 9}, total: 30}
`,
);
write('suggest/s2/orders.txt', `A-1      10.5\nA-2        20\nA-3        30\n`);
write(
  'suggest/s2/orders.parquet',
  parquet([col('id', 'STRING', ['A-1', 'A-2', 'A-3']), col('total', 'DOUBLE', [10.5, 25, 30])]),
);
