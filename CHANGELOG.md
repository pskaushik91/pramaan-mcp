# Changelog

One entry per release, engine moves included (SPEC §14.8).

## Unreleased

Nothing yet.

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
