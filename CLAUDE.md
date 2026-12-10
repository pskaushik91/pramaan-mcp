# CLAUDE.md

Guidance for Claude Code (claude.ai/code) when working in this repository.

## What this is

Pramaan MCP is a local, stdio Model Context Protocol server that wraps the comparison engine of the Pramaan web app
(Reference table against Comparison table, row by row on a key). **`SPEC.md` is the authoritative document.** Read the
relevant sections before changing behaviour. This file records how to work here, not what to build.

Status: Phases 0 to 6 are accepted and merged (`1.0.0-rc.2` is on npm under `next`, published by the release workflow). Phase 7 (publishing: `1.0.0`, listings, Pramaan's link) is in progress: the tooling, the listing tracker and the steps are built and in review, see `docs/phase-7-report.md`; the release pull request and the tag wait for the owner's yes after the client checks (SPEC §14.8, MD2). Phase 8 (Release 2 formats: XML, YAML, Parquet, fixed-width, `.ods`/`.xlsb`/`.numbers`) is built and in review, see `docs/phase-8-report.md`; it changes no version. Update this line and **Commands** as phases are accepted.

## How work proceeds (SPEC §18)

- One phase at a time (Phases 0 to 8). A phase is done only when every common gate (G1 to G8, §18.2) and every
  acceptance criterion of the phase (§18.4) is met, each checked by a named test or a recorded manual check.
- **Expectations first.** Before a phase's code, write the expected results its tests check, by reasoning from `SPEC.md`
  and Pramaan's `SPEC.md`, never by running this code. Commit them in their own commit. **An expectation is never
  changed to make a test pass**; one that looks wrong is raised in the phase report.
- At the end of a phase write `docs/phase-<n>-report.md` (what was built; each criterion with its evidence; test counts
  per suite on each CI system; deviations; decisions; open questions), commit, then **stop** for the owner's review.
  The next phase starts only after the owner accepts the report.
- When the spec is unclear or contradicts itself, ask the owner rather than guessing. The owner delegates small decisions
  to the developer: decide them, then list each in the phase report.
- Subagents (the Agent tool): never use the Fable model. The most capable model to use is Opus (`claude-opus-5-5`);
  pick Sonnet or Haiku for lighter work (owner instruction).

## Pramaan is a pinned submodule: never patch `vendor/`

- `vendor/pramaan` is Pramaan at the commit recorded in this repository. **Nothing under `vendor/` is ever edited.**
  When the MCP needs an engine change, it is made in Pramaan (SPEC §2.1) and the submodule is moved forward.
- Only the modules of SPEC §2.2 may be imported from it, and ESLint enforces that (`eslint.config.js`;
  `tests/lint/rules.test.ts` proves the rule fires). Tests may also use Pramaan's `tests/engine/*`,
  `tests/export/read-export.ts` and `scripts/test-data/*`.
- This repository adds **no comparison logic**: what matches, what is a duplicate, how values are read and every status
  come from the engine.
- Clone with `git clone --recurse-submodules`, or run `git submodule update --init`. Moving the submodule: run the whole
  suite, re-count the scenarios in `tests/expected/conformance.json` (G3), and record the move in `CHANGELOG.md`.
- `npm run check:engine-deps` fails when SheetJS, ExcelJS or Zod differ from `vendor/pramaan/package-lock.json`.
  SheetJS comes from the `cdn.sheetjs.com` tarball, **never the npm registry `xlsx`**.

## Terminology

Use Pramaan's terms exactly (Reference and Comparison, never left/right, old/new or base/target; Key Pair, Compare Pair,
Setup, Group, data issue). The six status values are literal strings. User-facing messages quoted in the specs are used
verbatim.

## Rules that are easy to get wrong

- **Nothing but MCP messages on stdout.** Diagnostics go to stderr and never include values, headers or file contents
  (SPEC §11.3).
- **No network** in `src/`: ESLint forbids `fetch`, `http`, `https`, `net`, `tls`, `dgram`, `dns` (and related), and
  `npm run test:no-network` runs the scenario suite with them replaced by functions that throw.
- **Node only**: `tsconfig.json` has no DOM lib. Files are compared after Unicode NFC normalisation (`src/paths.ts`).
- Every runtime library is **bundled** into `dist/cli.js` by `scripts/build.mjs`; the published `package.json` has no
  dependencies at all (`scripts/pack-manifest.mjs` removes `devDependencies` while `npm pack` runs).
- Dates and time zones: every suite runs under `TZ=Asia/Kolkata` and `TZ=UTC` (as Pramaan does).

## Commands

- `npm run typecheck`, `npm run lint` (G1).
- `npm test`: Vitest under `TZ=Asia/Kolkata`, then `TZ=UTC`. A global setup builds `dist/cli.js` first. Suites live in
  `tests/`: `conformance/` (engine conformance and step-by-step path over every Pramaan scenario, and the same scenarios through the
  tools), `formats/` (JSON and JSON Lines readers, the same data across formats, JSON in the discovery tools, Budget and paging), `discovery/` (Setup input, Suggestions, describe_sheet, list_files, Budget and paging, engine agreement), `differential/`
  (verdict, drift, duplicates, time of day, `compare_batch`, the command line), `results/` (mismatch details, Messages, Budget and paging for results, Rules resource, run store), `exports/` (Excel and JSON results files, saved setups and their round trips, the two JSON Schemas, Budget), `security/` (folders, paths, symlinks, the write rules,
  configuration; the Phase 6 `review-*` tests of `docs/security-review.md`), `protocol/` (the built server over stdio, every supported MCP revision, the Appendix A test, roots, results tools, the worker),
  `packaging/` (`npm pack`, `npx` from the tarball, no `xlsx`; versions in step across every carrier, `server.json`, `.mcpb`, plugin, release workflow, README, examples, tool output schemas; validators live in `tools/validators` with their own lock, `npm ci --prefix tools/validators`),
  `lint/`, `tooling/`.
- The command line (SPEC §9.5): `node dist/cli.js compare --setup <file> [--export xlsx|json --out <folder>] [--format json]` and
  `node dist/cli.js compare-batch --comparison <folder> --reference <folder> --setup <template>`; exit 0 same, 1 different, 2 invalid or unreadable.
- `npm run test:no-network`: the conformance, discovery, formats, differential, results and security suites with network functions replaced by throwing ones (G5).
- `npm run check:engine-deps` (G4), `npm run scan:secrets` (secret scan of tracked files and all history).
- `npm run schemas` (rebuilds and writes `schemas/`), `npm run build`: `dist/cli.js` (esbuild bundle) and `THIRD_PARTY_LICENSES`.
- Release scripts (Phase 6): `node scripts/check-version.mjs` (every carrier of the version agrees: `package.json`, `server.json`, `mcpb/manifest.json`, plugin, `plugin/.mcp.json`, `Dockerfile`), `node scripts/make-mcpb.mjs` (the `.mcpb` bundle), `node scripts/changelog-entry.mjs <version>` (release notes), `node scripts/make-examples.mjs`, `node scripts/verify-release.mjs <version>` (Phase 7: after a release, checks npm, provenance, the MCP Registry entry and the GitHub release from outside; read-only, set `GITHUB_TOKEN` if GitHub rate-limits). The release workflow (`.github/workflows/release.yml`) publishes only after the owner approves each job; never publish by hand.
- One test: `TZ=UTC npx vitest run tests/conformance/engine.test.ts -t "AG-13"`.

## Layout

`src/server.ts` (MCP wiring, tool registration, prompts, the rules resource, roots), `src/cli.ts` (the `pramaan-mcp` command, stdio), `src/cli-run.ts` (the `compare` and `compare-batch` commands, SPEC §9.5), `src/batches.ts` (kept batch results, for paging), `src/tool-names.ts`, `src/tools/` (one
file per tool), `src/tool-text.ts` (Appendix A.3 descriptions), `src/schemas.ts` (input and output schemas), `src/suggest.ts`,
`src/setup-input.ts`, `src/budget.ts`, `src/config.ts`, `src/run.ts` (reading and the two engine routes), `src/run-job.ts` and `src/worker.ts` (a run, in a worker thread in the built server), `src/runs.ts` (run store), `src/results-view.ts`, `src/analysis.ts`, `src/results-file.ts` (the JSON results file), `src/save-setup-file.ts` and `src/writes.ts` (setup file text; never-overwrite writes), `src/json-schemas.ts` (the schemas in `schemas/`, `npm run schemas`), `src/paths.ts`
(allowed folders, NFC file lookup), `src/instructions.ts` (Appendix A.1 text), `tests/expected/` (expected
results, written first), `plugin/` (skeleton Claude plugin), `docs/` (phase reports). See SPEC §2.2 for the full plan.

Release 2 readers (Phase 8): `src/readers/xml-parse.ts` and `xml.ts` (own parser: no DTD, no entity, ever), `yaml.ts` (the `yaml` library, core schema), `parquet.ts` (`hyparquet`, asynchronous) with `src/parquet-cache.ts` (a Parquet file is decoded before a synchronous read: `withParquet`; tool handlers that read tables on the main thread and the run executors are wrapped in it), and `fixed-width.ts` (the `layout` option). Test data for them is written by `scripts/make-release2-data.mjs` into `tests/data/release2/`; `scripts/measure-formats.mjs` makes the 10,000 and 100,000 row measurements.
