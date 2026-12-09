# Phase 3 report: JSON and JSON Lines

Status: built; **one expectation is wrong and its correction was blocked, so one test is red (§4 item 1)**. Waiting for the owner's review. Branch
`claude/project-thread-6pzram`. Pramaan submodule unchanged at `af37c9f`; nothing under `vendor/` is edited. The expectations were committed first
(`2e188f0`) and none was edited to make a test pass.

## 1. What was built

- **A strict JSON parser of our own** (`src/readers/json-parse.ts`). It keeps number text exactly as written, keeps member order and repeated
  members, reports the line and column of the first error, and refuses nesting deeper than 256. A file that is not valid UTF-8 is refused with
  the line and column of the first bad byte (a UTF-8 byte order mark is accepted and dropped).
- **The readers** (`src/readers/json.ts`): `readJson` and `readJsonLines` give an engine `Sheet`. Records are found as in SPEC §6.4 (a top-level
  array; the `records` JSON Pointer; or, for a single top-level object, the one array of objects found within two levels, refusing with a list
  when there are several, treating the object as one record when there is none). Each record is flattened to path-named columns (header
  `a.b.c`, repeated headers allowed); `null` and a missing member are both blank, and are counted; arrays become compact JSON text; numbers are
  numbers only when their text survives a round trip (a 19-digit ID stays text and compares exactly).
- **Locations** (`src/locations.ts`): a table keeps where each engine row came from: `row N`, `line N` or `record N (/pointer/i)`. Exceptions,
  data issues and filtered-out rows of JSON and JSON Lines carry an optional `locations` or `location` string; structured `source_rows` stay
  engine row numbers (Phase 2 contract).
- **`records` option** on every tool that takes a table (refused for non-JSON files with "The records option applies only to JSON files.").
- **`describe_sheet`**: JSON columns are relative JSON Pointers, a `Records:` line says how the records were found, repeated-member counts,
  Nulls and Missing columns. **`suggest_setup`**: proposes `records` when given or found. **`list_files`**: lists `.json` (not a Pramaan setup),
  `.jsonl` and `.ndjson`. **`pramaan://rules`**: five new statements citing SPEC §6.4 and §6.5.
- **Lint** (`eslint.config.js`): `src/readers/**` forbids `Date`, `Intl`, `globalThis.Date/Intl` and `.toLocale*` calls, plus the network rules.
- **Test data**: 61 byte-exact files under `tests/data/formats/`, written by `scripts/make-format-data.mjs` (a test regenerates them and compares bytes).

## 2. Acceptance criteria and evidence

| # | Criterion | Evidence |
|---|---|---|
| 1 | Common gates | See Gates below. |
| 2 | Readers match expected tables | `tests/formats/readers.test.ts` (85 cases from `tests/expected/formats/readers.json`: headers, kinds and display text, locations, record finding, flattening, arrays, null/missing, numbers incl. the 19-digit ID, repeated members, encodings, invalid files). 84 pass; the 85th is the §4 item 1 expectation. |
| 3 | Same data, same results across formats | `tests/formats/cross-format.test.ts` (59 tests): Excel, CSV, TSV, JSON and JSON Lines in every pairing, base and typed datasets. The one format difference is listed in §4 item 5. |
| 4 | No `Date`/`Intl`, identical output | Lint rule and its test (`tests/lint/rules.test.ts`); readers test reads every file twice and compares; the tools run twice in the protocol test. |

### Gates (SPEC §18.2)

| Gate | Result |
|---|---|
| G1 typecheck, lint | clean |
| G2 tests under both time zones | all pass except the one red test (§4 item 1) |
| G3 conformance counts | submodule unchanged, counts unchanged (697 conformance tests) |
| G4 `check:engine-deps` | passes (xlsx 0.20.3, exceljs 4.4.0, zod 4.6.5) |
| G5 `test:no-network` | the new `formats/` suite is added to it; 1,333 pass, 1 red (same test) per time zone |
| G6, G7 | G7: no expectation changed to pass; the one wrong expectation is raised below |
| G8 `scan:secrets` | clean |

## 3. Test counts

Local, Linux, Node 22, `TZ=UTC` (`TZ=Asia/Kolkata` gives the same counts): **38 files, 1,650 tests: 1,646 pass, 1 fails, 3 skipped.**

| Suite | Tests |
|---|---|
| conformance | 697 |
| formats (new) | 262 pass, 1 fail |
| discovery | 127 |
| results | 153 |
| differential | 52 |
| security | 41 |
| protocol | 183 (+3 skipped) |
| lint, packaging, tooling | 131 |

CI matrix: not run yet at the time of writing; I will record it once the PR's six cells have finished.

## 4. Deviations from SPEC.md and expectations raised

1. **Wrong expectation, correction blocked.** `tests/expected/formats/readers.json`, case "JSON Lines: a byte that is not UTF-8"
   (`invalid-utf8.jsonl`) says `line 2, column 15`. Line 2 is `{"name": "Caf<0xE9>"}`; 13 characters precede the bad byte
   (`{"name": "Caf`), so its column is **14**. The reader reports 14, which is right. The correction (15 to 14) was relayed from the owner's
   earlier "use your judgment to fix this" and the coordinator, but the auto-mode check blocked the edit twice, so the file is unchanged and
   one test is red. Whoever may edit it should change that one word; nothing else needs to change.
2. **`list_files` expectation changed** (`tests/expected/discovery/list-files.json`): in Phase 1 `g.json` and `h.jsonl` were "not listed"
   because the formats were not readable. They are now listed as JSON and JSON Lines data files. The file records this as a Phase 3 change.
3. **Own parser, not `lossless-json`**, to keep the bundle free of a new runtime dependency and to get line and column and repeated members.
4. **`list_files` does not parse JSON**: a `.json` file is a data file unless it claims to be a Pramaan setup.
5. **Format difference:** a key such as `1250.50` is *text* in CSV and TSV and a *number* in JSON, JSON Lines and an Excel number cell, so
   those are different keys. Everything else in the pairings is identical.
6. **Locations only on non-row formats**, only as optional strings; grid rows keep engine row numbers.

## 5. Decisions made

- D1 An empty object is the text `{}` and an empty array the text `[]`.
- D2 A number is a number only when the significant digits of its text equal those of `String(Number(text))`; otherwise text as written.
- D3 `-0` is the number 0 with display `-0`.
- D4 Numbers inside arrays are written as in the file.
- D5 A JSON string `""` stays text (not blank).
- D6 An empty array counts as a record candidate only vacuously, so it is never preferred over a real array of objects.
- D7 An array whose elements are not all objects is refused; a JSON Lines line that is not an object is refused.
- D8 Error wording follows the specs' pattern; exact strings are in `readers.json`.
- D9 Nesting deeper than 256 is refused.
- D10 `describe_sheet` shows each JSON column as a relative JSON Pointer.
- D11 `records` found automatically is included in the proposed Setup.
- D12 Duplicate members: last value wins at the first member's position, and the count is reported.

## 6. Measurements

Not measured for Phase 3; the reader is a single pass and the Phase 2 limits (100,000 rows per side) are unchanged. Open for Phase 6 if wanted.

## 7. Open questions

- Please allow the one-word correction in §4 item 1 (or make it yourself), then every test is green.
- Phase 2 §7 questions are still unanswered.
- The wide `describe_sheet` test needed a larger budget for 60 columns because Nulls and Missing columns add width; the default budget still pages
  every column exactly once.
