# Phase 1 report: discovery for Excel, CSV and delimited text

Status: reviewed by the owner on 2026-12-09 (token limit raised, decisions D1 to D19 accepted with "use your judgment"); CI green on all six cells; criterion 6 run in the owner's signed-in Claude Code. Waiting on the merge of the pull request.
Branch `claude/project-thread-jzrwa6`. Pramaan submodule unchanged at `af37c9f`; nothing under `vendor/` is edited.

## 1. What was built

- **`list_files`, `describe_sheet`, `suggest_setup`** (`src/tools/`), registered in `src/server.ts` with the descriptions
  of Appendix A.3 (`src/tool-text.ts`, compared word for word with `SPEC.md` by a test), the annotations
  `readOnlyHint`, `idempotentHint`, `openWorldHint: false`, an input schema and an output schema each (`src/schemas.ts`).
  Every result is a text block and the same result as structured content (SPEC §8.2).
- **Allowed folders and path checks** (`src/config.ts`, `src/paths.ts`, `src/roots.ts`): `--root` (repeatable),
  `PRAMAAN_MCP_ROOTS`, `CLAUDE_PROJECT_DIR` and MCP roots. With no folder every file tool refuses with the §11.1 message.
  A path is checked lexically first (so "outside" says nothing about what exists outside), walked name by name after NFC
  normalisation, resolved to its real path, and the real path must still lie inside an allowed folder, which is what stops
  a symbolic link escape.
- **Reading**: Excel and CSV through Pramaan's own `listSheets` and `readSheet`; delimited text (`.tsv`, `.tab`, `.txt`,
  `.psv`, `.dat`, or `format: "delimited"`) through Pramaan's CSV code with delimiter detection (`src/readers/delimited.ts`).
- **Setup input** (`src/setup-input.ts`): `SetupInput` (§5.1, §5.2), the normalisation of §5.3 and the
  `.pramaan-mcp.json` file format. `suggest_setup` and the Setup-input suite need it now; `check_setup` and `compare`
  (Phase 2) will use it unchanged.
- **Response budget** (`src/budget.ts`): text plus structured content stay within `--max-result-chars` (default 24,000;
  4,000 to 100,000); lists are cut from the end, whole items at a time; `total`, `returned`, `next_cursor` and
  `budget_limited` say what was cut; cursors are opaque and checked.
- **Server instructions**: Appendix A.1, unchanged from Phase 0 (a test compares them with `SPEC.md`).
- **Suites**: Setup input, Suggestions, Security (folders, paths), Budget and paging, Protocol for these tools, an Appendix A
  test, and an engine-agreement suite (§2 criterion 4 and 5).

## 2. Acceptance criteria and evidence

| # | Criterion (SPEC §18.4) | Evidence |
|---|---|---|
| 1 | Common gates met | See the gate table below. |
| 2 | Each tool returns its §7 outputs in both forms of §8.2; structured content validates against its output schema | `tests/protocol/tools.test.ts` "returns text and structured content that validates against each output schema": each tool is called over stdio under every supported revision, and the structured content is validated with Ajv against the `outputSchema` the server sent in `tools/list`. The in-process suites also parse every result with the Zod schema. |
| 3 | No allowed folder: refusal with the §11.1 message; paths outside, `..`, symlink escapes, NFC names; folders from `--root`, `PRAMAAN_MCP_ROOTS`, `CLAUDE_PROJECT_DIR`, MCP roots | `tests/security/paths.test.ts` (15 path cases, 3 symlink cases, no-folder refusal in every tool, "outside" answer independent of whether the outside file exists), `tests/security/config.test.ts`, `tests/protocol/tools.test.ts` "allowed folders" (each way, under every revision), `tests/protocol/roots.test.ts` (roots asked once on 2025-era revisions; asked inside the call on 2026-07-28). Cases from `tests/expected/discovery/security.json`, written before the code. |
| 4 | `suggest_setup` matches every hand-written expectation | `tests/discovery/suggest.test.ts`: 13 cases (key, alternatives, confidence and reasons, possible pairs, volatile columns, aggregate alternative) from `tests/expected/suggest/`. `tests/discovery/engine-agreement.test.ts` also prepares each suggested key with the engine's own `prepare` and requires equal duplicate, blank and matched-key counts. Two of the 13 cases failed on the first run and the code, not the expectation, was changed (§4). |
| 5 | Messages Pramaan words equal Pramaan's strings | `tests/discovery/describe.test.ts` "messages Pramaan words": an unreadable workbook gives `UNREADABLE_MESSAGE` (compared with the engine export); the merged-cells note equals `mergedCellsNote` for the same sheet. `list_files` unreadable reasons equal `UNREADABLE_MESSAGE` for Corrupt.xlsx and Protected.xlsx. |
| 6 | Manual check in Claude Code | **Met.** Run in the owner's signed-in Claude Code on 2026-12-09: the agent called `list_files` then `suggest_setup` (plus a repeat with `excludeColumns`, two `describe_sheet` calls and Claude Code's own `ToolSearch`), wrote no script, found the two files, and explained the key (Trade ID), the medium confidence and the unconfirmed Notional pair correctly. One detail was invented: it named the wrong ID as the one only in the new file. See `docs/phase-1-manual-check.md` §3. |

### Gates (SPEC §18.2)

| Gate | Result |
|---|---|
| G1 typecheck and lint | Clean locally and in all six CI cells. |
| G2 all suites on macOS, Windows, Linux; Node 22 and 24; both time zones | All six CI cells green on `0d1332c`, both time zones each (§3). |
| G3 174 Pramaan scenarios | Re-run: `tests/conformance` unchanged and green under both time zones (181 + 340 + 4 + 2 tests, counts as in Phase 0). |
| G4 `check:engine-deps`; no `xlsx` in the built package | Green; `tests/packaging` still proves the packed tarball has no `xlsx` dependency. `THIRD_PARTY_LICENSES` now also carries SheetJS (xlsx 0.20.3, Apache-2.0), because the bundle now reads Excel. |
| G5 no-network run | `npm run test:no-network` now also runs the discovery and security suites with the network functions replaced by throwing ones (696 tests per time zone; it was 528 with the conformance suites alone); green. |
| G6 Budget and paging suite; Appendix A test | `tests/discovery/budget.test.ts` (14 tests, budgets 4,000 / 24,000 / 100,000) and the Appendix A tests in `tests/protocol/tools.test.ts` (descriptions word for word, parameters, annotations, tokens), under every revision. The three tools use **3,867 tokens**; the limit was raised from 6,000 to 15,000 by the owner (§4, item 10). |
| G7 no expectation changed except as raised here | Only the token limit, by the owner's ruling (§4, item 10). One earlier correction (before any code) and one inconsistency are raised in §4. |
| G8 this report | Yes. |

## 3. Test counts

Local, Linux, Node 22, per time zone (`TZ=Asia/Kolkata` and `TZ=UTC` give the same counts):

| Suite | Files | Tests |
|---|---|---|
| Conformance (Phase 0) | 4 | 527 |
| Setup input (`discovery/setup-input`) | 1 | 32 |
| Suggestions (`discovery/suggest`) | 1 | 16 |
| Engine agreement and similarity (`discovery/engine-agreement`) | 1 | 35 |
| describe_sheet (`discovery/describe`) | 1 | 21 |
| list_files (`discovery/list-files`) | 1 | 9 |
| Budget and paging (`discovery/budget`) | 1 | 14 |
| Security (`security/paths`, `security/config`) | 2 | 41 |
| Protocol (`protocol/stdio`, `protocol/tools`, `protocol/roots`) | 3 | 90 |
| Lint rules, packaging, tooling (Phase 0, plus `tooling/pack-manifest`) | 7 | 118 |
| **Total** | **22** | **903** |

`npm run test:no-network`: 13 files, 696 tests per time zone.

CI matrix on commit `0d1332c` (macOS, Windows, Linux × Node 22 and 24): **all six cells green**. Each cell ran typecheck, lint,
`check:engine-deps`, build, `npm test` and `npm run test:no-network`, and each reports the same counts as the local run:
22 files and 903 tests under `TZ=Asia/Kolkata` and again under `TZ=UTC`, and 13 files and 696 tests per time zone for the
no-network run. The symbolic link tests ran on Windows too (the runner can create links), so none was skipped.

The first two CI runs of this PR failed, and the failures are in §4, items 7 to 9: a race in Phase 0's `prepack` step
(Linux, Node 24), and two test-side Windows path issues (short `RUNNER~1` names, and `/` against `\\` in an expected path).
None was a server fault.

## 4. Deviations from SPEC.md and why

1. **`describe.json` expectation, corrected before any code** (commit `233cc3b`, after `ecce248`): the distinct count of the
   Date column of `profile-basic.csv` was 4; Pramaan §6.1 (dates in any format are one value per day) gives 3. Caught while
   re-deriving the profile by hand, before code existed.
2. **`list-files.json` built folder is inconsistent** (raised, not changed): it sets the size limit to 100 bytes so that
   `big.csv` (164 bytes) is refused, and also expects the workbook `a.xlsx` (several KB) to be listed with its sheets.
   Both cannot hold. The expectation file is untouched; the test lists the folder twice: at the default limit for formats,
   tables and unreadable reasons, and at 100 bytes for the size-limit reason (`big.csv` and `a.xlsx` both over it).
3. **Two Phase 0 tests changed** (`tests/protocol/stdio.test.ts`, `tests/packaging/npx.test.ts`): they asserted that the
   server lists zero tools, which Phase 1 ends by design (§18.4). They now assert the three tool names.
4. **Two `suggest_setup` cases failed on their first run and the code was changed to meet them**, expectations untouched:
   `identifier-tiebreak` (the identifier-name test was case sensitive, so "Customer ID" was not recognised) and
   `filters-off` (a composite key was found where one column is unique on one side only; see D4 below).
5. **ESLint**: `@typescript-eslint/no-explicit-any` is off for `tests/` only, because tests read hand-written expectation
   files whose shape the assertions check.
6. **The similarity cases and the CSV reader comparison of `engine-agreement.test.ts`** were written after the code, from the four rules of
   SPEC §7.3 step 1, not before it (the expectations-first rule covers the suites of §18.3; these are unit tests added on
   top). They are listed here so they are not mistaken for expectations written first.
7. **A race in Phase 0's `prepack` step, found by the first CI run of this PR and fixed here.** `scripts/pack-manifest.mjs` rewrote
   `package.json` in place, so a protocol test that started `node dist/cli.js` during `npm pack` could read a half-written file
   ("Invalid package config", Linux Node 24). Phase 0 had fewer protocol tests and did not hit it. The script now replaces the manifest
   atomically (write beside it, rename over it). `tests/tooling/pack-manifest.test.ts` hammers a copy with a reader: 6,851 bad
   reads in 1.5 million before the fix, 0 after; the new test fails on the old script and passes on the new one.
8. **Windows paths in the tests (two fixes).** The first CI run failed on Windows (both Node versions) because the tests compared the
   server's paths (the operating system's long form, `realpathSync.native`) with temporary folders resolved by the JavaScript
   `realpathSync`, which keeps `RUNNER~1`; the tests now use `realpathSync.native`, as the server does. The second run failed
   because the hand-written expectation spells a path with `/` and Windows answers with `\`; the test now normalises the
   expected path with `path.normalize` (the expectation file is unchanged). No server change.
9. **JSON and JSON Lines are not read yet.** `format: "json"` or `"jsonl"` gives a message saying they arrive in Phase 3;
   `.json` and `.jsonl` files are not listed by `list_files` (they would all show as unreadable), though their formats are in
   the input schema as Appendix A.2 has them.
10. **Token limit raised from 6,000 to 15,000** (owner's ruling, 2026-12-09; the number is mine). `SPEC.md` Appendix A and G6,
    `tests/expected/appendix-a.json` (`tokenLimit`) and the comment in `tests/protocol/tools.test.ts` changed. This is the one
    expectation change after code existed; it follows the owner's ruling, not a failing test.

## 5. Decisions made

SPEC §7.3 leaves the following open, and §18.5 lets the developer decide small matters. Each is stated so the owner can
overrule it; the hand-written expectations were written from these.

**Suggestion**
- **D1 Coverage** = keys found on both sides over the keys of either side (the union), 3 decimals. Main = 19/21 = 90.5%.
- **D2 Key tiers.** Tier 0: unique on both sides, no blank key parts, coverage ≥ 0.5. Tier 1: such a key on one column with
  coverage under 0.5. Tier 2: anything else (duplicates or blanks).
- **D3 Ranking.** Within tier 0: coverage (to the nearest 5%), then an identifier-like name (ID, Ref, Code, Key, No, Number,
  `#`, `_id`, `xId`), then fewer columns, then column order. Tier 1: coverage first. Tier 2: fewest rows in repeated or blank
  keys, then as tier 0.
- **D4 Composite search.** Only when every single column repeats on both sides (a column that repeats on one side only is a
  key with duplicate rows to report, not a sign the key needs more columns). The best 8 single columns are combined into
  keys of 2, then 3 columns, stopping at the first size with a unique key or after 5 seconds (`search_stopped_early`).
  Combinations found on under half the keys are discarded.
- **D5 Alternatives**: up to 3 other tier 0 keys. None when the best key is not tier 0.
- **D6 Confidence.** High: tier 0, coverage ≥ 0.9 and no possible pairs. Medium: tier 0 otherwise. Low: tier 1 and 2.
- **D7 Reason codes**: `key_unique_both`, `key_duplicates` (per side), `key_blank` (per side), `coverage_high` (≥ 0.9),
  `coverage_medium` (0.5 to 0.9), `coverage_low`, `possible_pairs`, `search_stopped_early`, `no_paired_headers`,
  `no_key_columns`. Reason texts never contain headers or values, which come from the user's files (§11.4); headers appear
  only in the structured fields that carry them.
- **D8 Possible pairs** among headers found on one side only, one to one, strongest first: the same words spelled
  differently; one name contains the other (3 letters or more); most words shared; spelling within a quarter of the length
  (4 letters or more). Never used in the proposed Setup.
- **D9 Volatile columns**: a Compare Pair that differs on at least 90% of at least 3 matched keys and either has a name like
  created/updated/timestamp/`_at` or half its values carry a time of day (`time_stamp`), or has a name like uuid/request id/
  run id or half its values are UUIDs (`generated_id`).
- **D10 Aggregate alternative**: offered when the best key repeats on a side and more than half the Compare Pairs are
  numeric on the repeating side(s); numeric pairs get `Sum`; the rest are listed as left out.
- **D11 `excludeColumns`** entries match with Pramaan's header rule, `*` matching any characters; they never apply to an
  explicit `comparePairs`, and an entry that names a Key Pair or an explicit Compare Pair header is an error.

**Output and budget**
- **D12 Output schemas** are those in `src/schemas.ts` (snake_case fields; lists as `{items, total, returned}`; the proposed
  Setup in the input form of §5.2 with absolute file paths). Integers are `number` in the schemas: Zod writes `integer` with a 16-digit minimum and maximum
  each time.
- **D13 Budget** counts text plus the JSON of the structured content. Page caps: 100 entries for `list_files`, 60 profiles for
  `describe_sheet`. `suggest_setup` halves its unpaired, possible-pair and volatile lists until it fits, then leaves the
  Compare Pairs out (`compare_pairs_omitted: true`); the key, reasons, confidence and Key Pairs are never cut.
- **D14 Cursor** = `pm1.` + base64url JSON of tool, a hash of the arguments, the position and, for files, size and
  modification time. A cursor from other arguments or from before the file changed is refused with a message that says so.
- **D15 Example values** are the first 5 distinct values as written, cut at 60 characters; a cell in a table is cut at 120
  characters with its length noted, `|` and line breaks escaped.

**Files and folders**
- **D16 Listing** follows Pramaan's `classifyEntry` (so `~$`, `._`, `.DS_Store`, subfolders are ignored) plus the delimited
  text extensions; setup files are found by content; a file over `--max-file-mb` is listed with the reason "over the size
  limit" and is not read; at most 20 sheet names are listed per file, with the total.
- **D17 Names from setup files** are reported in NFC (Pramaan's setup files keep the name as the system stored it).
- **D18 MCP roots** are read once. On 2025-era revisions the server asks with `roots/list` at the first file tool call, only
  if the client declared roots. On 2026-07-28 (which has no server-to-client requests) the first call returns an input
  request for the roots and the client retries; the answer is kept for the connection. A failure to read roots leaves the
  configured folders as they are.
- **D19 A folder that is configured but does not exist** gives "None of the allowed folders can be read" and names them, not
  the "no folder is set" message, which would send the user to the wrong fix.

## 6. Open questions and risks for the owner

1. **Token budget: settled.** Nine tools would not have fitted in 6,000 tokens (three use 3,867, almost all output schemas). The owner
   ruled on 2026-12-09 to raise the limit; I chose 15,000 (about three times the current size for nine tools, with room for
   the larger `SetupInput` and result schemas of Phases 2 to 4) and edited `SPEC.md` (Appendix A and G6) and the Appendix A
   expectation to match. If Phases 2 to 4 approach it, shared `$defs` and shorter schema descriptions come before another rise.
2. **Criterion 6 is met** (see §2). The agent invented which key is only on one side, because `suggest_setup` says one is but
   not which. Phase 2's `check_setup` gives example keys (SPEC §7.4); whether `suggest_setup` should too is open.
3. **Roots on 2026-07-28 cost one extra round trip on the first call** (and again on every call if a client never sends them,
   since the answer is only kept once received). A client that offers roots but does not answer inputRequired requests
   would get no folder from them; the other three ways still work. Phase 6 records which clients do what.
4. **Delimiter detection** among comma, semicolon, tab and pipe is Pramaan's (F35). A `.txt` with a single column and no
   delimiter reads as one column; `describe_sheet` shows that, and `delimiter` overrides.
5. **Symbolic link tests skip on a Windows account that cannot create links.** If CI shows a skip, the owner may want a
   runner with the right to do it (G2 asks for all suites).
6. The `suggest_setup` search time limit (5 seconds) is a guess; there is no test that forces it (a test passes a time limit of 0), and 100,000-row tables have not been timed here.
