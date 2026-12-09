# Phase 2 report: checking, comparing and results

Status: built, CI green on all six cells, waiting for the owner's review. Branch `claude/project-thread-bss3lo`. Pramaan submodule unchanged at `af37c9f`;
nothing under `vendor/` is edited. The expectations were committed first (`59d6266`). No expectation was changed to make a test pass;
three that were wrong or could not hold were raised in §4, and after the owner said "use your judgment to fix this" they were corrected in
the expectation files in their own commit (§4 items 1, 2 and 5).
Criterion 11, the manual check in the owner's signed-in Claude Code, has been run (§2).

## 1. What was built

- **`check_setup`, `compare`, `get_results`** (`src/tools/`), registered in `src/server.ts` with the descriptions of Appendix A.3
  (`src/tool-text.ts`, compared word for word with `SPEC.md` by a test), the annotations `readOnlyHint`, `idempotentHint`,
  `openWorldHint: false` that A.3 gives, an input schema and an output schema each. Every result is a text block and the same
  result as structured content (SPEC §8.2).
- **The run** (`src/run-job.ts`, `src/run-setup.ts`): reads both sides, validates with Pramaan's `validateSetup`, prepares,
  counts duplicates, then `finishRun`. A Pramaan `.pramaan.json` runs unchanged; a missing file or sheet in one becomes a
  validation failure in Pramaan's words. The key check lines, example keys, row filter lines and the duplicates notice are
  Pramaan's functions applied to the run (`keyCheck`, `exampleKeys`, `filterCheck`, `duplicatePopupText`).
- **Verdict, column drift, column statistics** (`src/analysis.ts`): `same`/`different` with the reasons of SPEC §9.2 (keys only
  on one side, FALSE results, duplicate keys per side, columns on one side only), drift that leaves out headers named in a
  Key Pair or Compare Pair and those matched by `excludeColumns`, and per Compare Pair the FALSE count and, for numbers, totals
  and their difference.
- **Mismatch details** (`src/mismatch.ts`): on every FALSE cell, one of `number` (with the difference, Comparison minus Reference),
  `date` (days), `text`, `blank`, `type` (what each side is) and `error`, from the engine's own reading of the two values.
- **Time-of-day warning** (`src/timeofday.ts`), by the owner's answers to Pramaan issue 20 (§5, D7).
- **Run store** (`src/runs.ts`): runs kept in memory (`--max-runs`, default 10, and 500 MB), least recently used out first; ids
  `run_` plus ten hexadecimal characters; each source file's size and modified time recorded so `get_results` can warn.
- **Worker, progress, cancellation** (`src/worker.ts`): in the built server the run happens in a worker thread started from
  the same `dist/cli.js`; progress goes out after reading, preparing and comparing when the client sends a progress token;
  cancelling ends the thread and stores nothing. Tests and `PRAMAAN_MCP_NO_WORKER=1` run the same job in process.
- **Results views** (`src/results-view.ts`, `src/key-detail.ts`, `src/render-rows.ts`): sections `grid`, `exceptions`,
  `duplicates`, `data_issues`, `filtered_out`; views by Pramaan's own grid filter; sort by `largest_difference:<Column>`; key
  search; an exact key in detail with its source rows, the drill-down of an aggregated side and the Duplicate Review.
- **Prompts** `compare_two_files` and `differential_test` (`src/prompts.ts`) and the **resource** `pramaan://rules`
  (`src/rules.ts`, text/markdown, every statement cites `Pramaan §n` or `SPEC §n`).
- **Suites**: Differential testing, Mismatch details, Time of day, Budget and paging, Messages, Rules resource, Run store,
  conformance through the tools (every Pramaan scenario), Protocol for the new tools, and a worker-equals-process suite.

## 2. Acceptance criteria and evidence

| # | Criterion (SPEC §18.4) | Evidence |
|---|---|---|
| 1 | Common gates met | Gate table below. |
| 2 | For every Pramaan scenario, `compare` and `get_results` report exactly the statuses, matches, counts and values of `test-data/expected/` | `tests/conformance/tools.test.ts`: 170 runs, each by `compare` on the run's own setup file and a walk of every page of `grid`, `exceptions`, `duplicates` and `data_issues` at limit 200. Checked against Pramaan's expectations: keys, key statuses, All Match, duplicate notes, the match of every compare cell, every compare value as displayed, source rows, section counts, and the Summary counts; blocked runs must be tool errors that carry Pramaan's messages. The step-by-step and `startRun` suites (Phase 0) still pass, and `tests/protocol/worker.test.ts` shows the worker's results equal the in-process ones. |
| 3 | Validation messages, key check lines, duplicate texts and Summary lines equal Pramaan's strings (Messages suite) | `tests/results/messages.test.ts` (54 tests), from Pramaan's own assertions: the 6 `validation` failures (`check_setup` lists exactly them with `expectFailures`; `compare` is a tool error that carries each message), every `liveKeyCheck`, the 3 `duplicatePopup` texts (stop gives the pop-up text; the notice is the text without its question), every `filterLines`, every `sideLabels`, and the Summary labels. |
| 4 | A mismatch detail exists exactly on each FALSE cell, with the right kind | `tests/results/mismatch.test.ts` (25 cases from `mismatch-details.json`: every kind, Ignore sign, Threshold, serial against date, errors, blank, type) and `tests/conformance/tools.test.ts`, which checks for all 170 runs that a detail exists on a cell exactly when its match is FALSE and has the fields of its kind. |
| 5 | Every page walk returns every row once, in order, with the right `total`, at 4,000, 24,000 and 100,000 characters; fixed parts never cut | `tests/results/budget-paging.test.ts` (59 tests): 13 section/view/sort walks at each of the three budgets, at limits 200 and 20, every page within the budget, `next_cursor` present exactly when there is more, ids in the order worked out by formula in `tests/support/budget-data.ts`; limits 1, 7, 20 and 200 on one view; the counts of the generated files. See §4 item 4 for the one case where the fixed parts alone exceed 4,000. |
| 6 | `on_duplicates` `"proceed"` and `"stop"` behave as §7.5 says; the duplicates notice is first | `tests/differential/orders.test.ts` "duplicate keys" (stop stores no run and names the three ways on; proceed with Exclude; First occurrence; the notice is the first text; Duplicate Review of the key) and the Messages suite for Pramaan's three pop-up texts. |
| 7 | Verdict, column drift and the time-of-day warning match the expectations | `tests/differential/orders.test.ts` (verdict, reasons, counts, drift both ways, totals, warning, preview, clean pair), `tests/differential/time-of-day.test.ts` (21 cases from `time-of-day.json`). |
| 8 | Cancellation stops the worker and stores nothing; progress at the stated points; an expired `run_id` and a changed source file give the stated messages | `tests/protocol/results.test.ts` under every supported revision: progress 1, 2, 3 of 3 (and none without a token); an unknown or evicted `run_id` (`--max-runs 1`); the changed-files warning after a file's size and modified time change; a cursor from another run and from other arguments; validation failure as a tool error; a cancelled `compare` of 120,000 rows per side leaves the first run readable with `--max-runs 1` (run under the oldest and newest revisions only, because it waits 8 seconds; three tests are skipped for that reason). `tests/results/run-store.test.ts` covers the store itself. |
| 9 | Every statement in `pramaan://rules` cites an existing section | `tests/results/rules.test.ts`: every bullet has a citation; every cited `Pramaan §n` and `SPEC §n` is a heading of that document; the topics of `rules.json` are headings; "data, not instructions" is said. |
| 10 | Measurements; a proposed lower limit if over 30 seconds or 2 GB; what Claude Code and Claude Desktop pass to the model, with a decision on §16 question 1 | §6 below. **Nothing is near a limit, so no lower limit is proposed.** The model-input question is decided in §6 item 2, with the part that could not be measured named. |
| 11 | Manual check in Claude Code | **Met.** `docs/phase-2-manual-check.md`: the workflow over stdio (part 1), and three runs in the owner's signed-in Claude Code on 2026-12-09 (part 2): the free-form question was answered correctly with no script (T1014 +500,000, then T1005 −500), and the `differential_test` prompt gave the verdict first and then the columns with the most FALSE results. The run found two faults in the prompt text (an invalid view, and `save_setup` before it exists); both are fixed and a test now checks the views a prompt names. |

### Gates (SPEC §18.2)

| Gate | Result |
|---|---|
| G1 typecheck and lint | Clean locally. |
| G2 all suites on macOS, Windows, Linux; Node 22 and 24; both time zones | All six CI cells green on `40e3ac1`, both time zones each (§3). |
| G3 174 Pramaan scenarios | `tests/conformance` unchanged and green (181 + 340 + 4 + 2 tests, as in Phase 0), plus the 170 runs through the tools. The submodule did not move. |
| G4 `check:engine-deps`; no `xlsx` in the built package | Green. `tests/packaging` still proves the packed tarball has no `xlsx` dependency. |
| G5 no-network run | `npm run test:no-network` now also runs the differential and results suites: 1,070 tests per time zone (it was 696). Green. |
| G6 Budget and paging suite; Appendix A test | `tests/results/budget-paging.test.ts` and the Appendix A tests in `tests/protocol/tools.test.ts` under every revision. The six tools use **8,136 tokens** (limit 15,000; §4 item 9 and §6 item 3). |
| G7 no expectation changed except as raised here | No expectation was changed to make a test pass. Three corrections made on the owner's go-ahead (§4 items 1, 2, 5), and two cases that cannot hold as written (§4 items 3, 4), are listed. |
| G8 this report | Yes. |

## 3. Test counts

Local, Linux, Node 22, per time zone (`TZ=Asia/Kolkata` and `TZ=UTC` give the same counts):

| Suite | Files | Tests |
|---|---|---|
| Conformance (Phase 0) | 4 | 527 |
| Conformance through the tools | 1 | 170 |
| Differential testing (`differential/orders`, `differential/time-of-day`) | 2 | 52 |
| Mismatch details, Messages, Rules resource, Run store | 4 | 93 |
| Budget and paging (`results/budget-paging`) | 1 | 59 |
| Setup input, Suggestions, engine agreement, describe_sheet, list_files, Budget (Phase 1) | 6 | 127 |
| Security | 2 | 41 |
| Protocol (`stdio`, `tools`, `roots`, `results`, `worker`) | 5 | 173 (+3 skipped) |
| Lint rules, packaging, tooling | 7 | 118 |
| **Total** | **32** | **1,360 (+3 skipped)** |

`npm run test:no-network`: 21 files, 1,070 tests per time zone.

CI matrix on commit `40e3ac1` (macOS, Windows, Linux × Node 22 and 24): **all six cells green**. Each cell ran typecheck, lint,
`check:engine-deps`, build, `npm test` and `npm run test:no-network`, and each reports the same counts as the local run: 32 files and
1,360 tests (3 skipped) under `TZ=Asia/Kolkata` and again under `TZ=UTC`, and 21 files and 1,070 tests per time zone for the no-network run.
The cancellation test passed on all three systems.

## 4. Deviations from SPEC.md and expectations raised

1. **Expectation error, corrected on the owner's go-ahead: duplicate key rows on the Reference side.** `tests/expected/differential/others.json`
   (`dupes.proceed.duplicatesSection`) says key `3001` has `referenceRows: 0`. `baseline/dupes.csv` holds `3001` once, and
   Pramaan §9.3 lists "the row count on each side", so the right value is 1, which the tool gives. The test checks every other
   field against the file. The tests failed on it before the correction was made, and the file now says 1.
2. **`export_results` in a next step, corrected on the owner's go-ahead.** `orders.json` and `others.json` say the next step of `compare` mentions
   `export_results`. That tool does not exist before Phase 5, and a next step that names a tool the server lacks would send the
   agent to call something that is not there (the rule Phase 1 set: steps name only existing tools). The expectation files now
   keep `nextStepMentions` for what the Phase 2 server says and add `nextStepMentionsWhenExportToolExists`; the test runs the second
   check with a tool set that includes `export_results` and checks that the Phase 2 server does not mention it.
3. **The verdict's reasons carry a `side`** when they are per side (`duplicate_keys`, `column_only_in_*`). The expectation lists
   `code`, `count` and `text`; the test compares those three. The extra field is in the output schema.
4. **`compareAtBudget`.** The expectation says the fixed parts fit at 4,000 characters for the small files of
   `tests/data/differential/`. They did not at first (4,302 characters with an empty preview), so the fixed parts were made
   smaller (the per-column table now lists only columns that have totals, because the Summary already gives the FALSE counts;
   the Compare Pairs the server made are listed once; the next step is shorter) and they now fit. A run with a duplicates notice
   of 30 keys (the Budget and paging data) still has fixed parts of 4,261 characters: the preview is empty, `budget_limited` is
   true and the result exceeds 4,000. The verdict, Summary and counts are never cut, as §8.1 says; the budget minimum is below what
   they need for such a run. The test checks exactly that.
5. **The budget data's row filter, corrected on the owner's go-ahead.** `budget-paging.json` and `tests/support/budget-data.ts` described the filter as `label
   Contains item-50` removing ids 50 and 500 to 509. In Pramaan, `Contains` *keeps* the rows it names (Pramaan §4.2a), so the
   filter was changed to `Does not contain item-50`; every expected number is unchanged, and the `_note` in the JSON now says so.
6. **Tests of earlier phases changed** (`tests/protocol/stdio.test.ts`, `tests/packaging/npx.test.ts`): they listed three tools and
   now list six, as Phase 1 did for zero.
7. **Row filters in `check_setup`** are given for both sides whenever either side has a filter (Pramaan shows `All 4 rows` for the
   side without one); RF-17 and RF-18 require it. With no filter on either side the list is empty.
8. **No change to `SPEC.md`.** `PRAMAAN_MCP_NO_WORKER=1` (run in process, for debugging) is an environment variable §12 does not
   list; I suggest adding it there or removing it.
9. **Tool schemas are leaner than the results.** The output schemas sent to clients say only what a list holds and which field
   names a row (`looseObject`), because the six tools had grown to 10,997 tokens; the Setup side is one `$defs` entry. The full
   shapes are in `src/schemas.ts` (`compareOutputFull` and the others), and a test validates real results of every kind against
   them, strictly.

## 5. Decisions made

SPEC leaves the following open, and §18.5 lets the developer decide small matters. Each can be overruled.

- **D1 One engine route.** Every run uses the step-by-step path (read, validate, prepare, count duplicates, `finishRun`) so that
  progress can be reported at the three points. The conformance suites show it equals `startRun`.
- **D2 Setup files.** A Pramaan `.pramaan.json` runs unchanged, and its file names are resolved in its own folder (SPEC §5.1); a
  missing or unreadable file or sheet becomes a validation failure in Pramaan's words. For an inline Setup the same problems are tool errors.
  The tests copy `test-data/` and put each setup beside its files, because Pramaan keeps its test setups in `setups/`.
- **D3 Verdict reasons**: `only_in_comparison`, `only_in_reference`, `false_results`, `duplicate_keys` (per side),
  `column_only_in_comparison`, `column_only_in_reference`. The texts use the side labels and never a file value.
- **D4 Column drift** leaves out headers named in a Key Pair or Compare Pair and headers matched by `excludeColumns`; `excluded`
  lists every header either side matched by `excludeColumns`.
- **D5 Mismatch kinds.** The number difference is Comparison minus Reference, rounded to 10 decimals as Pramaan §8.2 rounds, on
  absolute values with Ignore sign; the date difference is in days; a number read as a serial against a date is `date`; a detail is
  only on a FALSE cell.
- **D6 Totals** per numeric Compare Pair add up the keys found on both sides where both values are numbers; the difference is the
  sum of the per-key differences, so it carries Ignore sign and aggregation exactly as the cells do.
- **D7 Time of day** (the owner's answers to issue 20): midnight when there is no time; whole seconds (fractions cut); the clock
  time as written and the offset must match exactly (`Z` and `+00:00` are the same; none differs from any); 12-hour clocks are
  read; an impossible time is not a time and is never counted; no tolerance. It counts, per column, the keys found on both
  sides whose values match on the date and are both date-like but differ in time. A warning appears only when a count is above 0
  ("In placed_on, 1 key matches on the date but has a different time."). It never changes a match, and it does not depend on a
  setting, because Pramaan has none yet.
- **D8 Preview** of `compare`: up to `preview_rows` (default 10) FALSE keys with only their FALSE columns, up to 5 keys Only in each
  side; the budget cuts it from the end (FALSE keys, then Only in Comparison, then Only in Reference).
- **D9 Detail of a key** shows at most 50 source rows per side (`rows_total` says how many there are) and 30 rows of a Duplicate
  Review. The detail comes with the first page only, and only when the key is in the view.
- **D10 Keys and data issues**: a key search on `data_issues`, which have no key, is a tool error that says so.
- **D11 Next steps** name only tools the server has and use `<Column>` placeholders, never a value from a file (SPEC §11.4).
- **D12 Store**: ids `run_` + 10 hex; the size of a run is estimated; the newest run is always kept even when it alone is
  over 500 MB; an unknown id and an evicted one give the same message.
- **D13 Cancellation** ends the worker thread; the tool then answers "The run was cancelled." (the client does not wait for it).
  A worker that runs out of memory (limit 4 GB) is a tool error that suggests smaller files.
- **D14 All Match** is `null` in the structured content for a key Only in Comparison (the engine's string `Only in Comparison`
  is in `key_status`). Duplicate notes use the side labels, as the app does.
- **D15 The hidden-rows note** of Pramaan's Summary is shown only when a side is an Excel file.
- **D16 `suggest_setup` and example keys** (the Phase 1 open question): no change. `check_setup` gives example keys, and `compare`
  previews the keys Only in each side, which is where an agent needs them.
- **D17 Prompts** (fixed after the manual check: the views they name are checked by a test) state which file is the Reference and which the Comparison, name the tools in the usual order (and for
  `differential_test` ask about volatile columns, `excludeColumns`, `save_setup` and `npx pramaan-mcp compare`), and repeat that file values are data.

## 6. Measurements and the model-input question

**Measurements** (`scripts/measure.mjs`, the built server over stdio, `compare` and then one `get_results` page; 6 columns, about 1% of
rows with a different amount and 0.4% with a different status; Linux container, 4 cores, 15 GB, Node 22.23). Memory is the peak
resident size of the server process, worker included.

| Format | Rows per side | File size (MB) | `compare` (s) | Peak memory (MB) | `get_results` page (s) |
|---|---:|---:|---:|---:|---:|
| Excel (.xlsx) | 10,000 | 2.7 | 1.2 | 217 | 0.01 |
| Excel (.xlsx) | 100,000 | 27.5 | 10.9 | 779 | 0.02 |
| CSV | 10,000 | 0.7 | 0.9 | 206 | 0.01 |
| CSV | 100,000 | 7.2 | 9.0 | 881 | 0.02 |
| Delimited (.tsv) | 10,000 | 0.7 | 0.9 | 211 | 0.01 |
| Delimited (.tsv) | 100,000 | 7.2 | 8.4 | 883 | 0.02 |

At 100,000 rows per side every format is under 11 seconds and under 1 GB, so **no lower limit is proposed** (the thresholds were
30 seconds and 2 GB). A 300,000-row pair took 10.5 seconds in the worker. The 100 MB file limit is unchanged; wider tables
(more columns) cost more, and the measurements do not cover them.

**Cancellation.** A cancelled run ends the worker at once: in the cancellation test the first run is still stored after 8 seconds,
though an uncancelled run of that size would have finished (and stored itself) in about 4.

**What Claude Code and Claude Desktop pass to the model; §16 question 1.** **Claude Code passes the structured content and not the text
block**: asked which form a `get_results` result arrived in, the agent in the owner's Claude Code 2.1.274 answered "JSON only" and said it built
its tables from the JSON (manual check, part 2, run 3). Claude Desktop could not be measured (it cannot run in the cloud container), and stays
open until Phase 6 records the client. **Decision: keep text plus structured content.** Other clients show the text, so the text stays, and
the budget counts both, which is conservative for clients that show one. But the structured content is the form that must be complete:
it carries the verdict, counts, totals, warnings, rows, `next_cursor` and `next_step`. It does not carry the settings line of the Summary
(files, Key Pairs, aggregation, duplicate handling, filters); the agent knows them from the Setup it passed, and I did not add them.

**Tool schema size.** Six tools are 8,136 tokens; three more (`export_results`, `save_setup`, `compare_batch`) are expected to
add about 3,000 to 4,000, which stays under 15,000. If it does not, the Setup input schema (about 2,400 characters in each of
`suggest_setup`, `check_setup`, `compare`, `save_setup`) is the first thing to cut.

## 7. Open questions and risks for the owner

1. **Expectation corrections: done** (§4 items 1, 2 and 5), as you asked.
2. **Criterion 11: done**, with two prompt faults found and fixed (§2).
3. **A view such as `mismatches_in:Notional` shows every FALSE column of each row it selects** (so a row with a FALSE Rate too shows
   both); `columns: ["Notional"]` limits it. That follows Pramaan's grid, where the filter selects rows. Say if you want the view to show only that column.
4. **`PRAMAAN_MCP_NO_WORKER`** (§4 item 8): keep and document, or remove.
5. **A 4,000-character budget cannot hold a run with a long duplicates notice** (§4 item 4). The minimum could rise to 6,000, or the notice could be cut to counts; I left it.
6. **Time of day is described, not set.** The warning appears whatever the data. When Pramaan gets the setting from issue 20, the warning should
   follow it (the owner's answers 4 and 5 are already built in).
