# Listing content

Written once (SPEC §14.9) and reused by every listing: the npm page, the MCP Registry, the `.mcpb` bundle, the plugin
marketplace and the community directories of Phase 7. A test (`tests/packaging/listing.test.ts`) checks that the files
that carry this text agree with it.

## Name

Pramaan

## One line

Compare Excel, CSV and JSON tables on a key: verdicts, mismatches and Excel exports.

(84 characters. The MCP Registry's `server.json` schema allows 100 for `description` and `title`.)

## Short description

Pramaan is a local MCP server that compares a Reference table with a Comparison table, row by row on a key, with the
tested rules of the Pramaan web app. It reads Excel, CSV and JSON, gives your agent a verdict with the mismatches, and
exports every difference to Excel or JSON. It runs on your computer and makes no network requests.

## Long description

The opening of the [README](../README.md): "A local Model Context Protocol server that lets AI agents compare a Reference
table with a Comparison table, row by row on a key, with the tested rules of Pramaan for numbers, dates, blanks,
duplicate keys and error values. Use it to reconcile Excel, CSV and JSON files, and to check a program's output against a
trusted baseline (differential testing): the agent gets a verdict, the mismatches, and an Excel or JSON export of every
difference."

## Keywords

mcp, mcp-server, excel, csv, json, compare, diff, reconciliation, differential-testing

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
