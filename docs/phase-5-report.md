# Phase 5 report: Batch and command-line runs

Status: built, all tests pass locally; waiting for the owner's review. Branch `claude/project-thread-x3flbh`. Pramaan submodule unchanged at
`af37c9f`; nothing under `vendor/` is edited. The expectations were committed first (`d9e1929`). One of my own hand-written expectations was wrong
and is corrected in its own commit (`d0efcfb`); it needs your approval (G7), see §4 item 1.

## 1. What was built

- **`compare_batch`** (`src/tools/compare-batch.ts`, `src/batches.ts`). Pairs the top-level files of two folders, runs the `compare` job on each
  pair with one Setup template, and returns the batch verdict, the totals, and one line per pair or unpaired file.
  - **Template**: an inline `setup`, or a `.pramaan-mcp.json` file, with no `file` on either side. The input schema has no `file` in the template's
    sides (a `file` is a protocol error); a template file that names one, a Pramaan web app setup file, a missing `keyPairs`, both or neither of
    `setup` and `setup_file` are tool errors that say what to change.
  - **Pairing**: `same_name` (default) or `same_stem`, names compared after NFC normalisation. The files are the ones `list_files` lists (a supported
    format, not a setup file, a lock file or a hidden file, no link leading out of the folder). `include` and `exclude` patterns (`*` any characters,
    case ignored) apply to the file names of both folders. A name (or stem) shared by several files on a side cannot be paired: all its files are listed
    as unpaired, with the reason `ambiguous`.
  - **Lines** (D1): pairs that are `different`, then pairs that `could_not_run` or were `stopped_for_duplicates`, then files only in the Comparison
    folder, then files only in the Reference folder, then pairs that are `same`; each group in name order. A pair line has the counts (`found`,
    `only_in_comparison`, `only_in_reference`, `false_results`, `duplicate_keys`), the verdict's reasons, its `run_id` and whether the run is still kept
    (`run_kept`), and any time-of-day warning; a pair that could not run has Pramaan's validation messages (or the tool error) as `problems`.
  - **Verdict and totals**: `same` only when at least one pair was made, every pair is `same` and no file is unpaired (D2). Reasons, in order:
    `pairs_different`, `pairs_could_not_run`, `pairs_stopped_for_duplicates`, `files_only_in_comparison`, `files_only_in_reference`, `no_pairs`.
  - **Run store**: each pair's run is held in a store of its own while the batch runs, then joins the run store, so the oldest runs are dropped as
    SPEC §9.4 says; every line stays and says `run_kept: false`; `get_results` and `export_results` on a dropped run answer with the instruction to
    run the pair again (an id the server never made still gets the old "unknown or expired" message). A cancelled batch stores nothing.
  - **Budget and paging**: the verdict, folders and totals are fixed parts; the lines are cut from the end, 100 at most per page, with `total`,
    `returned`, `next_cursor`. The cursor names the call (a hash of its arguments) and the kept batch result (`BatchStore`, the last 5 batches), so
    paging runs nothing again. **Progress** is reported after each pair (`progress` pairs done, `total` pairs).
- **Command-line runs** (`src/cli-run.ts`, `src/cli.ts`): `pramaan-mcp compare --setup <file>` and `pramaan-mcp compare-batch --comparison <folder>
  --reference <folder> --setup <template>`, with `--export xlsx|json` (repeatable), `--out`, `--format text|json`, `--include`, `--exclude`, `--match`,
  and (D8) `--on-duplicates`, `--preview-rows`, `--root`, `--max-file-mb`, `--max-runs`, `--help`, `--version`. They run the same functions as the
  tools, with no budget. Exit 0 same, 1 different, 2 invalid Setup, unreadable file, a pair that could not run, or a wrong command line.
  Every run is exported as soon as its pair has run, so `--export` writes a file for every pair even when the run store keeps fewer.
- **Wiring**: `compare_batch` is registered after `compare` (the order of A.3) with the annotations of `compare`; `TOOL_NAMES` (`src/tool-names.ts`) is the one
  list the server and the command line use for next steps; `defaultExecutor` in `src/worker.ts`; `entriesOf` of `list_files` is reused for pairing.

## 2. Acceptance criteria and evidence

| # | Criterion | Evidence |
|---|---|---|
| 1 | Common gates | See Gates below. |
| 2 | `same_name` and `same_stem` pairing, unpaired files, per-pair validation failures and batch totals match the expectations; the batch table pages within the budget | `tests/differential/batch.test.ts` (39 tests), against `tests/expected/differential/batch.json`: the scenarios `differential`, `differentialStop`, `names`, `namesIncludeA`, `namesExclude`, `stemsSameName`, `stemsSameStem` (verdict, totals, every line in order, text, progress, stored runs); each completed line equals the `compare` of that pair and its stored run has the grid `compare` gives; pairing rules (lock and hidden files, case, NFC spellings, patterns); empty batches; every error; paging at budgets 4,000, 24,000 and 100,000 (60 pairs: each page within the budget, verdict and totals complete on every page, every line once in order, nothing run again); cursor refusals; cancellation. The same through the built server: `tests/protocol/batch.test.ts` (4 revisions, 32 tests): output schema, worker equals in-process, progress, cursors across calls, `--max-runs 1`, cancellation. |
| 3 | Command-line results equal the tool results for the same Setup; exit codes are 0, 1 and 2 as §9.5 says, on all three systems | `tests/differential/cli.test.ts` (40 tests) runs the built `dist/cli.js` for every case of `tests/expected/differential/cli.json`: CL-01 to CL-08 (exit 0, 1, 2, stderr, `--on-duplicates stop`, `--format json`), CL-20 to CL-29 (usage errors), CB-01 to CB-07 (batch exit codes), and the exports. The text and the JSON equal the tool's for clean, orders and dupes, and for the batch scenarios (run ids and the run time aside). The three systems: the CI matrix (below). |
| 4 | Runs that do not fit in the run store are reported as §9.4 says | `batch.test.ts`, "the run store": 25 pairs, `--max-runs 10`: p16 to p25 kept, p01 to p15 dropped oldest first, every line stays, `runs_not_kept` 15, the text marks each dropped run, `get_results` and `export_results` on a dropped run say to run the pair again, a kept run answers, older runs make room as with `compare`. CLI: 40 pairs with `--max-runs 3`, every line in one result. |

### Gates (SPEC §18.2)

| Gate | Result |
|---|---|
| G1 typecheck, lint | clean |
| G2 tests under both time zones | all pass locally (`TZ=Asia/Kolkata` and `TZ=UTC`); CI below |
| G3 conformance counts | submodule unchanged; 697 conformance tests as before |
| G4 `check:engine-deps` | passes (xlsx 0.20.3, exceljs 4.4.0, zod 4.6.5) |
| G5 `test:no-network` | passes: 1,846 pass, 1 skipped per time zone (the differential suites, which now include the batch and command-line tests, are in it; the command-line tests start the built CLI in a child process, which has the network, so they check exit codes and output, not the no-network rule; the batch tests run in process under it) |
| G6 Appendix A and budget | the tools/list result is 39,579 characters, about 11,309 tokens at 3.5 characters per token, under 15,000 (`compare_batch` adds 5,422 characters); the Appendix A test passes under all four revisions with `compare_batch` between `compare` and `get_results`; the batch paging test is in `tests/differential/batch.test.ts` |
| G7 expectations | one expectation of this phase corrected, see §4 item 1; no earlier phase's expectation changed except `tests/expected/appendix-a.json` and the tool lists in the two protocol tests gained `compare_batch` (each phase adds its own, as their comments say) |
| G8 `scan:secrets` and this report | clean; the report lists every criterion |

## 3. Test counts

Local, Linux, Node 22.23.5, `TZ=UTC` (`TZ=Asia/Kolkata` gives the same counts): **51 files, 2,219 tests: 2,212 pass, 7 skipped, 0 fail**.

| Suite | Tests |
|---|---|
| conformance | 697 |
| exports | 390 |
| protocol | 235 (+6 skipped) |
| formats | 263 |
| results | 153 |
| differential | 131 (was 52: +39 batch, +40 command line) |
| discovery | 127 |
| security | 84 (+1 skipped) |
| lint, packaging, tooling | 132 |

Skipped: the 3 protocol skips of earlier phases; 3 more protocol skips are the cancellation test of `batch.test.ts`, which runs under the oldest and the
newest revision only (as the cancellation test of Phase 2 does); W-03 (a read-only folder) because this sandbox runs as root.
CI matrix: to be recorded when the PR's six cells have finished.

## 4. Deviations from SPEC.md and expectations raised

1. **A wrong expectation of mine, corrected (needs your approval, G7).** My hand-written batch expectation called `notes.txt` "not a table Pramaan reads".
   SPEC §6.2 lists `.txt` as delimited text, so the first run of the batch tests paired it and one pair more appeared. The expectation was wrong, not
   the code. I corrected it in its own commit (`d0efcfb`): the fixture is `notes.md` and the expectation says `notes.md` (two words in
   `tests/expected/differential/batch.json`, and the fixture's name). Nothing else of any expectation was changed. If you would rather keep the
   `.txt` fixture and have it listed as a pair, say so.
2. **Lines come problems first (D1)**, not "the table, then failures, then files with no partner". SPEC §9.4 lists the parts; it does not fix their
   order in a paged list. With the table first, the page an agent reads first would hold the `same` lines of a 1,000-pair batch and the failures would
   be pages away.
3. **A batch that compared nothing is `different` (D2)**, reason `no_pairs`. §9.4 says `same` only when every pair is `same` and no file is unpaired,
   which an empty batch satisfies; a test whose output folder is empty must not pass.
4. **The `file` is refused in a template by the input schema** (a protocol error), because A.3 says "`SetupInput` without `file` on either side". An
   in-process call or a template file that names one gets a tool error.
5. **`THIRD_PARTY_LICENSES`**: unchanged by this phase (a local build rewrites its line endings on this machine; it is not committed).
6. **CHANGELOG and README**: the Phase 4 entry was missing from `CHANGELOG.md`; I added it with Phase 5's, and brought the README's status line up to date.

## 5. Decisions made

- D1 Line order as in §4 item 2.
- D2 An empty batch is `different` (§4 item 3).
- D3 The "FALSE count" of a line is the number of FALSE results (cells), the same count as the verdict reason `12 FALSE results in total`; keys with a FALSE
  result are in the run (`get_results`).
- D4 A batch with a pair that could not run exits **2**, before 1: the Setup (or a file) is invalid for that pair, as for one `compare`. The result is still printed.
  A pair stopped by `--on-duplicates stop` is not `same`: the batch is `different`, exit 1; one `compare` that stops for duplicates also exits 1 (§9.2 makes
  a run with duplicate keys `different`).
- D5 A message about an invalid Setup or an unreadable file goes to stderr and stdout stays empty (for `compare`); the messages are the tool errors, which name
  headers and files, so they are results, not diagnostics (§11.3).
- D6 **The working folder is an allowed folder** in a command-line run, besides the folders named (`--root`, the setup file's folder, `--comparison`,
  `--reference`, `--out`): a setup file may name files elsewhere in the project (`../out/candidate/x.csv`) without `--root`. §11.1 says "the folders named on
  the command line"; the user running the command is the one who allows.
- D7 File name patterns ignore case (the same result on every system); pairing compares names exactly after NFC.
- D8 The command line has more options than §9.5 lists: `--on-duplicates`, `--preview-rows`, `--root`, `--max-file-mb`, `--max-runs` (the tools' own parameters
  and settings), `--help`, `--version`. `--out` is created when `--export` is given.
- D9 A name or stem shared by several files on a side is listed as unpaired, `ambiguous`; the server never guesses a partner.
- D10 `--export` on the command line writes after each pair; the JSON form adds an `exports` list, the text form ends with `Wrote <path>` lines.
- D11 The command line passes the full tool list for the "Next:" line, so its text equals the tool's; the line mentions tools a command-line run does not have.
- D12 A template is an MCP setup file; a Pramaan `.pramaan.json` names two files and is refused.

## 6. Measurements

20 pairs of 10,000 rows (3 columns) with `compare-batch`, the built CLI, Linux: 12.3 seconds in all (about 0.6 s a pair, each in a worker thread), 400 FALSE results
found, 10 of the 20 runs not kept (the default `--max-runs`). No other measurement was taken.

## 7. Open questions

- **A template cannot be saved.** SPEC §7.8 says "a batch template is an MCP setup file with no `file` on either side", but `save_setup` normalises a Setup, which reads
  both files, so it cannot write a file-less one. Templates are written by hand today (the tests' are in `tests/data/differential/batch/templates/`). Should `save_setup`
  accept a Setup with no files and write such a template? It is a small addition; I did not make it unasked.
- **Exit 2 for a pair that could not run (D4).** A CI check where the candidate lost the key column of one file exits 2 ("cannot be read"), not 1 ("different"). Say if you
  want 1 for validation failures of a pair.
- **`list_files` shows a template** as a setup file with empty file names. Harmless; say if it should say "template".
- Phase 2, 3 and 4 open questions are still as recorded in their reports.
