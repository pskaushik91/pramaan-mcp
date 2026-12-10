# Listing content

Written once (SPEC §14.9) and reused by every listing: the npm page, the MCP Registry, the `.mcpb` bundle, the plugin
marketplace and the community directories of Phase 7. A test (`tests/packaging/listing.test.ts`) checks that the files
that carry this text agree with it.

## Name

Pramaan

## One line

Deterministic compare of Excel, CSV, JSON, XML, YAML, Parquet tables: reconciliation, tests and CI.

(99 characters, from 1.1.1; the 1.0 line was "Compare Excel, CSV and JSON tables on a key: verdicts, mismatches and Excel exports." The MCP Registry's `server.json` schema allows 100 for `description` and `title`.)

## Short description

Pramaan is a local MCP server for deterministic table comparison: tested code, not a language model that may
hallucinate, decides every match and mismatch. Compare any format with any other (Excel, CSV, JSON, XML, YAML,
Parquet, fixed-width text, .ods, .xlsb, .numbers) for reconciliation, differential testing and CI checks, with Excel
and JSON exports. Local only, no network requests, MIT licence.

## Long description

The opening of the [README](../README.md):

> A local [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI agents compare a **Reference** table with a **Comparison** table, row by row on a key, and get the same answer every time: tested code from [Pramaan](https://github.com/pskaushik91/Pramaan), not a language model that may hallucinate, decides every match and mismatch, with exact rules for numbers, dates, blanks, duplicate keys and error values. Any supported format can be compared with any other: Excel, CSV and JSON, plus XML, YAML, Parquet, fixed-width text, `.ods`, `.xlsb` and `.numbers`. Use it for reconciliation, differential testing and checks in CI: the agent gets a verdict, the mismatches, and an Excel or JSON export of every difference.

## Keywords

mcp, mcp-server, model-context-protocol, excel, csv, json, xml, yaml, parquet, spreadsheet, compare, diff, data-diff, reconciliation, data-validation, differential-testing, regression-testing, deterministic, ci

## GitHub About and topics

About: "Deterministic table comparison for AI agents: Excel, CSV, JSON, XML, YAML, Parquet, fixed-width and more, in any
pairing. Reconciliation, differential testing, CI checks. Local MCP server, MIT."

Topics (20 at most): mcp, mcp-server, model-context-protocol, excel, csv, json, xml, yaml, parquet, spreadsheet,
data-comparison, diff, reconciliation, data-validation, differential-testing, regression-testing, deterministic,
claude, ai-agents, typescript

## Categories (where a directory asks)

data, testing, productivity

## Icon

The Pramaan favicon: [`assets/icon.svg`](../assets/icon.svg) (a copy of `vendor/pramaan/public/favicon.svg`) and
[`assets/icon-512.png`](../assets/icon-512.png) (512 × 512, rendered from the SVG).

## Screenshots

SPEC §14.9 asks for two screenshots or a short recording: an agent comparing two files, and a differential test with
its verdict. They must show a real session, so they are made by the owner from the published release candidate (the
`examples/` folder gives the data) and saved in `docs/screenshots/`. None is made or faked here.

## Links

- Repository and homepage: <https://github.com/pskaushik91/pramaan-mcp>
- npm: `pramaan-mcp`
- MCP Registry name: `io.github.pskaushik91/pramaan-mcp`
- Issues: <https://github.com/pskaushik91/pramaan-mcp/issues>
- Privacy: [PRIVACY.md](../PRIVACY.md). Security: [SECURITY.md](../SECURITY.md).
