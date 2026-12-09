# Changelog

One entry per release, engine moves included (SPEC §14.8).

## Unreleased

- Phase 3: JSON and JSON Lines readers (own strict parser: numbers kept as written, repeated members, line and column errors), the `records` option, record finding within two levels, flattening to path-named columns, native locations (`record N (/pointer/i)`, `line N`) in exceptions and data issues, and the JSON and JSON Lines parts of `list_files`, `describe_sheet` and `suggest_setup`.
- Phase 2: `check_setup`, `compare` and `get_results` with mismatch details, the verdict, column drift, the time-of-day warning, a run store, a worker thread, progress and cancellation; the prompts `compare_two_files` and `differential_test`; the `pramaan://rules` resource.
- Phase 1: `list_files`, `describe_sheet` and `suggest_setup` for Excel, CSV and delimited text; allowed folders (`--root`, `PRAMAAN_MCP_ROOTS`, `CLAUDE_PROJECT_DIR`, MCP roots); the response budget; the Setup input normalisation. The bundle now includes SheetJS (Apache-2.0).
- Phase 0: repository set-up, conformance harness and a stdio skeleton that lists no tools.
- Engine: Pramaan submodule at `af37c9f` (MIT licence F34, pipe delimiter F35).
