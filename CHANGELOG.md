# Changelog

One entry per release, engine moves included (SPEC §14.8).

## Unreleased

Nothing yet.

## 1.1.1

Listing text only: the tools, their parameters, their results and the file formats are the same as in 1.1.0. At the owner's request, every place the server is listed now leads with what the Pramaan and portfolio websites say (SPEC §14.1 and §14.9 amended):

- The one-line description (npm, the MCP Registry, the `.mcpb` bundle) is now "Deterministic compare of Excel, CSV, JSON, XML, YAML, Parquet tables: reconciliation, tests and CI." (99 characters; the registry allows 100).
- The README opening, the short description in `docs/listing.md`, the `.mcpb` long description and the plugin and marketplace descriptions say that tested code, not a language model, decides every match; that any supported format can be compared with any other, the Release 2 formats included; and name the use cases: reconciliation, differential testing and checks in CI.
- The npm and `.mcpb` keywords widen from nine to nineteen (adding `model-context-protocol`, `xml`, `yaml`, `parquet`, `spreadsheet`, `data-diff`, `data-validation`, `regression-testing`, `deterministic` and `ci`); the plugin's keywords follow. `docs/listing.md` records the GitHub About text and topics.
- The version moves in `package.json`, `server.json`, the `.mcpb` manifest, the plugin and its pinned `.mcp.json`, the `Dockerfile` and the README. The Pramaan engine is still at commit `af37c9f`.

## 1.1.0

Release 2 formats (Phase 8, SPEC §6.2, §6.6 to §6.9), released as a minor version (SPEC §14.8). Existing setups and results are unchanged, and `list_files` also names sub-folders (below). The version moves in `package.json`, `server.json`, the `.mcpb` manifest, the plugin and its pinned `.mcp.json`, the `Dockerfile` and the README. The Pramaan engine is still at commit `af37c9f`.

- XML (`.xml`): the records are the elements at the `records` element path, or the one element name that repeats under the root; attributes are `@name`, repeated children become compact JSON text, every value is text. A DTD is never loaded and a file that declares an entity is refused, so no entity is ever expanded.
- YAML (`.yaml`, `.yml`): read with the YAML 1.2 core schema (`NO`, `on` and dates stay text), then mapped as JSON; a file of several documents gives one record per document; an alias expansion attack is refused.
- Parquet (`.parquet`): typed columns; `DATE` and time stamp columns become dates, decimals keep their scale, lists and structs become compact JSON text. Read with `hyparquet`, which needs no native code: the bundle still has no WebAssembly and no `.node` file.
- Fixed-width text (`format: "fixed-width"`): the side gives a `layout`, a list of `{ header, start, width }`. The SPEC calls this option `columns`; `describe_sheet` already has a `columns` parameter, so it is named `layout`.
- Other workbooks (`.ods`, `.xlsb`, `.numbers`) are read through SheetJS and Pramaan's reader like Excel files. `.numbers` is accepted by extension; no Numbers file could be made to check a reading.
- `describe_sheet` and `suggest_setup` cover the new formats (XML columns are element paths; the proposed Setup repeats `records`, `format` and `layout`), `list_files` lists them, `save_setup` writes an MCP setup file for a side that needs them, `pramaan://rules` and the README describe them.
- The `records` option is now accepted for JSON, YAML and XML, and its refusal message says so.
- Not built: the JSON `explode` option (SPEC §6.4, "if still wanted").

Housekeeping:

- `list_files` now names the sub-folders at the top level of a folder, with their paths (at most 50, with their total, on the first page), so an agent asked to compare two folders can find them. Their files are still not listed: pass a sub-folder's path as `folder`. Hidden folders and links that lead outside the folder are left out. Its description also names the Release 2 formats (SPEC §7.1 and A.3 amended).
- Release workflow: the MCP Registry step waits until npm serves the new version and tries the publish again a few times, so it no longer fails once on every release.
- GitHub Actions moved to their current versions: `actions/checkout` 7.0.1, `actions/setup-node` 7.2.0, `actions/dependency-review-action` 5.0.1 (all on the Node 24 runtime) and `sigstore/cosign-installer` 4.1.4.

## 1.0.1

Tool texts only: the tools, their parameters and their results are the same as in 1.0.0. Written after Glama's tool-quality review of 1.0.0 (SPEC Appendix A.3 amended with the owner's approval):

- Every tool description now names the tool to use instead, says when not to use it, and says what happens with paging, limits and failures (a folder that is not allowed, a run that has expired, a file over the size limit).
- Parameter descriptions added or made specific: `cursor` (list_files, describe_sheet, compare_batch, get_results), `reference` and `comparison` of suggest_setup, `run_id`, `view`, `limit`, `preview_rows`, `on_duplicates`, `format`, `folder`, `threshold` and `ignoreSign`.
- The tools/list result is about 12,700 tokens, under the limit of 15,000.

Only the version moves otherwise, in `package.json`, `server.json`, the `.mcpb` manifest, the plugin and its pinned `.mcp.json`, the `Dockerfile` and the README. The Pramaan engine is still at commit `af37c9f`.

## 1.0.0

First release. It holds the same code as `1.0.0-rc.2`: only the version moves, in `package.json`, `server.json`, the `.mcpb` manifest, the plugin and its pinned `.mcp.json`, the `Dockerfile` and the README. It is the first version published to npm under the dist-tag `latest` and to the MCP Registry, and `pramaan-mcp@1` now resolves to it.

What it does: compares a Reference table with a Comparison table on a key, with the tested rules of Pramaan, for Excel, CSV, delimited text, JSON and JSON Lines, through nine tools (`list_files`, `describe_sheet`, `suggest_setup`, `check_setup`, `compare`, `compare_batch`, `get_results`, `export_results`, `save_setup`), two prompts, the `pramaan://rules` resource and a command line (`compare`, `compare-batch`). It runs on your computer and makes no network requests. The Pramaan engine is at commit `af37c9f`.

Checked by hand before this release: Claude Code (server) on macOS, and Claude Desktop (`.mcpb`) on macOS for the main comparison. Other clients and Windows were not checked by hand; the README's table says which. A problem found in one of them is a patch release.

## 1.0.0-rc.2

Second release candidate, and the first published by the release workflow (npm trusted publishing with provenance, after the owner's approval in the `release` environment). It holds the same code as `1.0.0-rc.1`; only the version moves, in `package.json`, `server.json`, the `.mcpb` manifest, the plugin and its pinned `.mcp.json`, the `Dockerfile` and the README.

## 1.0.0-rc.1

First release candidate of 1.0.0, published to npm under the dist-tag `next` (SPEC §14.8). It holds the work of Phases 0 to 6.

Phase 6:

- Packaging: the npm package (one bundled file, no dependencies, `mcpName` for the MCP Registry), `server.json`, the `.mcpb` bundle for Claude Desktop (allowed folders as a required directory list), the Claude plugin with the `compare-tables` skill and the repository's plugin marketplace, the release workflow (npm trusted publishing with provenance, the MCP Registry, a GitHub release with the `.mcpb` and its checksum, each after the owner's approval), `examples/`, the JSON Schemas of every tool's output, `PRIVACY.md`, `SECURITY.md`, `CONTRIBUTING.md`, issue templates, `glama.json` and a `Dockerfile`.
- `--root` takes one or more folders (`--root a b`), because Claude Desktop passes a directory list as separate arguments.
- The server's identity carries the Pramaan icon.
- Security review of path handling, writes and parsing: `docs/security-review.md`. Four findings fixed: a file given with different letter case, or through an alias of an allowed folder, was refused on macOS and Windows (paths are now checked on their real paths); `save_setup` `file_name` now refuses Windows device names, stream names (`a:b`), characters Windows does not allow, and a trailing dot or space. On Windows, a new file is never created through a link that leads nowhere, and a path with an NTFS stream name (`ok.csv::$DATA`) is refused.

Earlier phases:

- Phase 5: `compare_batch` (pairs the files of two folders by name or by name without extension, runs each pair with one Setup template, one line per pair, files with no partner, totals and a batch verdict, paged within the budget; runs that do not fit in the run store are dropped oldest first) and the command-line runs `pramaan-mcp compare` and `pramaan-mcp compare-batch` (exit codes 0, 1 and 2, `--export xlsx|json`, `--format json`).
- Phase 4: `export_results` (Excel workbook and JSON results file), `save_setup` (Pramaan and MCP setup files), the write rules and the JSON Schemas of the two file formats; ExcelJS is now bundled.
- Phase 3: JSON and JSON Lines readers (own strict parser: numbers kept as written, repeated members, line and column errors), the `records` option, record finding within two levels, flattening to path-named columns, native locations (`record N (/pointer/i)`, `line N`) in exceptions and data issues, and the JSON and JSON Lines parts of `list_files`, `describe_sheet` and `suggest_setup`.
- Phase 2: `check_setup`, `compare` and `get_results` with mismatch details, the verdict, column drift, the time-of-day warning, a run store, a worker thread, progress and cancellation; the prompts `compare_two_files` and `differential_test`; the `pramaan://rules` resource.
- Phase 1: `list_files`, `describe_sheet` and `suggest_setup` for Excel, CSV and delimited text; allowed folders (`--root`, `PRAMAAN_MCP_ROOTS`, `CLAUDE_PROJECT_DIR`, MCP roots); the response budget; the Setup input normalisation. The bundle now includes SheetJS (Apache-2.0).
- Phase 0: repository set-up, conformance harness and a stdio skeleton that lists no tools.
- Engine: Pramaan submodule at `af37c9f` (MIT licence F34, pipe delimiter F35).
