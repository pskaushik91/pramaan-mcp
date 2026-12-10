# Phase 8 report: Release 2 formats

Status: built, in your review. Branch `claude/project-thread-882ig3`. Pramaan submodule unchanged at `af37c9f`; nothing under `vendor/` is edited. No version
changes in this phase (the release is a separate step, §7 question 5). The expectations were committed first and alone (`b689b58`); none of them was edited
afterwards except the two files listed in §5.

## 1. What was built

- **XML** (`src/readers/xml-parse.ts`, `xml.ts`). Its own parser, written for this, so that security holds by construction: it never opens a file, never
  opens a socket and has no entity table. A DOCTYPE is skipped (the DTD is never loaded; default attribute values are not applied); a DOCTYPE that
  declares any entity is refused with its line and column, so only the five predefined entities and character references are ever expanded. Records are
  the elements at the `records` element path, or the one element name that repeats under the root, else the file is refused with the candidates.
  Columns: `@name`, child elements, nested elements joined with `.`, text beside children as `#text`, repeated children as compact JSON text; every value is text.
- **YAML** (`src/readers/yaml.ts`). The `yaml` library with the 1.2 core schema (`NO`, `on`, dates stay text), walked into the same tree the JSON reader uses, so
  records, flattening and `records` (a JSON Pointer) are the JSON rules. Several documents give one record per document. Aliases are expanded within a
  budget.
- **Parquet** (`src/readers/parquet.ts`, `src/parquet-cache.ts`). `hyparquet` with the plain-JavaScript decoders of `hyparquet-compressors` (GZIP, BROTLI, ZSTD, LZ4)
  imported file by file, so the bundle holds no WebAssembly; Snappy is `hyparquet`'s own JavaScript. Typed values keep their types (§5 D-P1 to D-P7).
- **Fixed-width text** (`src/readers/fixed-width.ts`): `format: "fixed-width"` plus a `layout` of `{ header, start, width }`; decoding as delimited text.
- **Other workbooks** (`.ods`, `.xlsb`, `.numbers`): handed to Pramaan's reader under an `.xlsx` name (its dispatch is on the extension and then the content);
  nothing in Pramaan changed.
- **Tools.** `list_files` lists the new extensions; `describe_sheet` gives XML columns as element paths with a Missing column, YAML as JSON pointers with Nulls
  and Missing, Parquet and fixed-width as column letters, and a `Records:` line (`Orders/Order (repeated under the root, 3 records)`, `one per document`);
  `suggest_setup` repeats `records` (found automatically for XML), `format` and `layout` in the proposed Setup; `save_setup` writes an MCP setup file for
  any side that needs these options (and for `.ods`, `.xlsb`, `.numbers`, which the web app cannot open); `pramaan://rules`, the README and the CHANGELOG
  (Unreleased) cover them. Locations: XML `record 3 (/Orders/Order[3])`, YAML `record 3 (/2)` or `record 2 (document 2)`, Parquet `record 3`, fixed-width `line 3`.
- **Threading.** `hyparquet` is asynchronous and `loadTable` is synchronous (about 90 call sites). A Parquet file is decoded ahead of the read into a small cache
  (path, size, modification time); `loadTable` throws `ParquetPending` when the file is not there, and `withParquet` decodes it and runs the function again.
  It wraps the in-process executor, the run worker's main function and the four tools that read tables on the main thread (`describe_sheet`,
  `suggest_setup`, `save_setup`, `get_results`).
- **Test data and tooling.** `scripts/make-release2-data.mjs` writes `tests/data/release2/` (about 100 files, byte for byte, except the zlib-compressed
  Parquet files); `scripts/measure-formats.mjs` makes the measurements of §2.
- **Not built:** the JSON `explode` option ("if still wanted", §6.4). I recommend leaving it until someone asks (§7 question 2).

## 2. Acceptance criteria and evidence

| # | Criterion | Evidence | Met |
| --- | --- | --- | --- |
| 1 | Common gates | §3 | Yes locally; CI below |
| 2 | Format readers and Cross-format runs suites pass for each new format | `tests/formats/readers2.test.ts` (108: XML 19 cases and 28 refusals, YAML 11 and 13, Parquet 11 and 4, fixed-width 8 and 8, data regeneration), `spreadsheets.test.ts` (18, `.ods` and `.xlsb`), `cross-format2.test.ts` (200: the 96 pairings that involve a new format, for the base and the typed data set, plus locations), `discovery2.test.ts` (8), `setup2.test.ts` (3), `tests/protocol/release2.test.ts` (6, through the built server and its worker) | Yes |
| 3 | XML: DTDs and external entities never loaded; entity expansion attacks refused | `tests/security/release2-parsing.test.ts` (11): `xxe-file`, `xxe-http`, `parameter-entity`, `billion-laughs` and `quadratic-blowup` are refused before anything is looked at, in under 2 s and under 200 MB of extra memory; the DTD that `doctype-plain.xml` names is never opened (the file reads the same with the DTD gone); 20,000 nested elements are refused without a stack overflow. These files also run under `npm run test:no-network` | Yes |
| 4 | YAML: `NO`, `on`, dates stay text under the core schema | `readers2.test.ts` YAML cases (core-schema, anchors, multi-document, numbers); the alias bomb is refused in the same limits (`release2-parsing.test.ts`) | Yes |
| 5 | Parquet and the other formats add no native code to the bundle | `tests/packaging/release2.test.ts` (10): no `.node`, no `.wasm`, no `WebAssembly`, no `process.dlopen` in `dist/cli.js`; the four libraries are development dependencies; `npx.test.ts` still shows the tarball has six files and no dependencies | Yes |
| 6 | Measurements at 10,000 and 100,000 rows for each new format | the table below | Yes |
| 7 | `pramaan://rules` and the README cover each new format | `tests/formats/rules2.test.ts` (13); the existing rules suite still passes (every statement cites its section) | Yes |

**Measurements** (`node scripts/measure-formats.mjs`; one `compare` of two files of the same format in a process of its own, so the time is the whole command
and the memory its peak resident set; eight-column rows, one row in ten differs; Linux sandbox, one run each, so read them as sizes, not as benchmarks):

| Format | Rows | File (MB) | Time (s) | Peak memory (MB) |
|---|---:|---:|---:|---:|
| XML | 10,000 | 1.6 | 1.5 | 274 |
| XML | 100,000 | 15.7 | 12.3 | 1,524 |
| YAML | 10,000 | 1.2 | 2.3 | 436 |
| YAML | 100,000 | 11.6 | 22.0 | 1,824 |
| Parquet | 10,000 | 0.1 | 1.1 | 236 |
| Parquet | 100,000 | 0.7 | 7.5 | 885 |
| Fixed-width | 10,000 | 0.7 | 1.3 | 242 |
| Fixed-width | 100,000 | 6.8 | 9.6 | 876 |
| `.ods` | 10,000 | 7.3 | 2.5 | 388 |
| `.ods` | 100,000 | 72.6 | 22.9 | 1,445 |
| `.xlsb` | 10,000 | 0.2 | 1.5 | 262 |
| `.xlsb` | 100,000 | 1.6 | 10.5 | 1,003 |

Nothing passes 30 s or 2 GB, so I propose nothing; YAML is the closest (22 s, 1.8 GB at 100,000 rows), because the whole file is parsed into a tree before it is
mapped. SheetJS's `.xlsb` writer keeps about 20 KB for every cell it writes (1.4 GB for 70,000 cells), so the 100,000-row `.xlsb` is made by writing the sheet part
record by record inside a SheetJS package (`scripts/measure-formats.mjs`); the reader under test is unchanged, and the output reads back to the same values.

## 3. Gates (G1 to G8), local Linux run

| Gate | Result |
| --- | --- |
| G1 `npm run typecheck`, `npm run lint` | clean |
| G2 `npm test`, both time zones | 75 files, 3022 passed, 9 skipped, 0 failed, in each of `Asia/Kolkata` and `UTC` |
| G3 conformance scenario count | unchanged: 697 tests in `tests/conformance`, `tests/expected/conformance.json` not touched (submodule not moved) |
| G4 `npm run check:engine-deps` | xlsx 0.20.3, exceljs 4.4.0, zod 4.6.5 match Pramaan |
| G5 `npm run test:no-network` | 47 files, 2330 passed, 3 skipped, in each time zone (the new XML, YAML, Parquet and security tests are in it) |
| G6 `npm audit --omit=dev` | 0 vulnerabilities |
| G7 expectations unchanged to pass | two files changed, both with a reason, §5 |
| G8 `npm run scan:secrets` | clean, tracked files and all history |

Tests per suite (`TZ=UTC`; `Asia/Kolkata` is identical): conformance 697, differential 131, discovery 127, exports 390, **formats 615** (was 263), lint 73,
**packaging 325** (was 285), **protocol 241** (was 235), results 153, **security 216** (was 205), tooling 54. The packaging count also includes the `.mcpb` and plugin tests,
which need `npm ci --prefix tools/validators`. The skips are the same nine as before.

CI on GitHub (PR 24, commit 5e80fb8, all six cells green): `npm test` (each of Asia/Kolkata and UTC) and `npm run test:no-network` (each time zone) gave

| Cell | `npm test` | `test:no-network` |
|---|---|---|
| ubuntu-latest, Node 22 | 75 files, 3023 passed, 8 skipped | 47 files, 2331 passed, 2 skipped |
| ubuntu-latest, Node 24 | 75 files, 3023 passed, 8 skipped | 47 files, 2331 passed, 2 skipped |
| macos-latest, Node 22 | 75 files, 3023 passed, 8 skipped | 47 files, 2331 passed, 2 skipped |
| macos-latest, Node 24 | 75 files, 3023 passed, 8 skipped | 47 files, 2331 passed, 2 skipped |
| windows-latest, Node 22 | 75 files, 3019 passed, 12 skipped | 47 files, 2327 passed, 6 skipped |
| windows-latest, Node 24 | 75 files, 3019 passed, 12 skipped | 47 files, 2327 passed, 6 skipped |

The skips are the existing conditional tests (`skipIf`/`runIf`) for one platform or one protocol revision; Windows skips more because the symbolic link and folder-permission tests do not run there. The first CI run failed one test on every cell: `crlf.txt` and `crlf.xml` had been staged before `.gitattributes` marked `tests/data/release2` as `-text`, so Git stored them with LF; they are now committed with their CRLF bytes.

## 4. Deviation from the SPEC: `layout`, not `columns`

SPEC §6.9 and A.2 say the fixed-width side gives `columns`. `describe_sheet` already has a `columns` parameter (the columns to profile), and its input is "a
`Side` plus `columns`", so one object would have two meanings. The option is named **`layout`**. I edited SPEC §6.9 and the `Side` table of A.2 to match
(format list, `records` for XML, the new row), and `tests/expected/appendix-a.json` (the expectation of the tool schemas) to carry `layout` and the new `format`
values. I did not touch A.3 or `src/tool-text.ts`.

## 5. Decisions I made (delegated), and expectations that changed

**Changed expectations (G7).**

1. `tests/expected/formats/readers.json`: two messages now read "The records option applies only to JSON, YAML and XML files." (they said "JSON files").
   The option now applies to three formats, so the old text would be false.
2. `tests/expected/appendix-a.json`: the `format` enum and the `layout` property of every `Side` (11 enums, 11 sides). See §4.

**Decisions.** XML: D-X1 a DOCTYPE that declares any entity is refused; one that does not is skipped and its DTD never read. D-X2 namespace declarations are not
columns, and prefixes are dropped unless two columns would collide. D-X3 an empty element is blank, and is not "missing". D-X4 CRLF and CR in text become LF, a
tab or line break in an attribute becomes a space, text beside children is the text nodes joined as written (white space only is ignored). D-X5 nesting over
256 elements is refused; the file is UTF-8 (BOM removed), UTF-16 with a BOM, or ISO-8859-1 / windows-1252 when its declaration says so; other declared encodings
are refused. D-X6 in `describe_sheet` an XML column is named by its relative path (`Amount/@currency`) while its header joins with `.` (`Amount.@currency`).
YAML: D-Y1 a number is a number only when its text as written is a JSON number, so `0x1F`, `0o17`, `+5`, `007`, `.inf`, `.nan` stay text as written. D-Y2 the merge
key `<<` is an ordinary member (YAML 1.2 dropped it); a repeated key uses the last value at the first position and is counted, as in JSON. D-Y3 aliases may expand
to `max(100,000, 50 x the file size)` values. D-Y4 several documents: one record each, empty documents skipped, `records` refused. Parquet: D-P1 integers are
numbers with their digits as display text, a 64-bit integer beyond 2^53 is text. D-P2 a FLOAT shows the shortest decimal that gives the same 32-bit float (0.1, not
0.10000000149011612). D-P3 a DOUBLE shows JavaScript's shortest text; NaN and the infinities are text; -0 is 0 shown as `-0`. D-P4 a decimal is read from its unscaled
integer (never through a float), shows exactly its scale's digits (`1250.50`), and is a number only when that text survives a round trip through a 64-bit float.
D-P5 DATE and time stamps are dates read as written (no time zone), floor-divided so pre-1970 times land on the right day, with the engine's own time rule (seconds
dropped, no time part at midnight). D-P6 lists and structs are compact JSON with sorted members; an unannotated BYTE_ARRAY is lower-case hex. D-P7 an empty string is
text, a null is blank. D-P8 the decode-ahead design of §1. Fixed-width: D-F1 padding (spaces and tabs) is trimmed; a column is counted in code points; a line of no
characters is skipped. Spreadsheets: D-S1 `.ods`, `.xlsb` and `.numbers` go to Pramaan's reader under an `.xlsx` name. D-S2 such a side is never saved as a Pramaan
setup file. Test support: the `.ods` writer of SheetJS drops number formats unless the displayed text is given, so `tests/support/workbook.ts` gives it.

## 6. Limits I know of

- **`.numbers` is unverified.** No Numbers file could be made or fetched here (the SheetJS test files were not reachable), so a `.numbers` file is accepted by extension
  and a damaged one is refused as unreadable, but a real one has never been read by this server. It needs a file from a Mac with Numbers (§7 question 3).
- Parquet: BSON, INTERVAL and a few other rare logical types make `hyparquet` throw; the message then says "not a Parquet file, or it is damaged", which is not
  quite true. A decimal inside a list or struct is read as a floating point number (a column of decimals is exact).
- The sentence in `setup2.json` "asking for a Pramaan setup file for such a Setup is refused" has no request path to test: `save_setup` chooses the format from the Setup. The
  test checks that such a Setup is always saved as an MCP setup file, even under a `.pramaan.json` file name.
- `describe_sheet` and `suggest_setup` read a whole Parquet file into memory first, as every format is read.
- PR 20 (Glama) changes tool texts and may touch `src/schemas.ts` parameter descriptions that I edited (`records`, the new `layout`); a merge conflict there is
  textual only.

## 7. Open questions for you

1. Do you accept the name `layout` for the fixed-width option (§4)?
2. JSON `explode` (SPEC §6.4, "if still wanted"): I did not build it. Want it as its own small phase, or never?
3. `.numbers`: can you save one small `.numbers` file (a header and two rows, from Numbers on your Mac) into the repository's `tests/data/release2/`? Then I add the reading test.
4. Parquet files with rare logical types are reported as damaged. Worth a better message, or leave?
5. Release: Phase 8 changes no version. Once accepted, do you want `1.1.0` (minor, as SPEC §14.8 says for Release 2) cut right after the Glama thread's `1.0.1`, or the two together?
6. YAML at 100,000 rows takes 22 s and 1.8 GB. Acceptable, or should I stream-parse (a larger change)?
