# Pramaan MCP

A local [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI agents compare a **Reference** table with a **Comparison** table, row by row on a key, and get the same answer every time: tested code from [Pramaan](https://github.com/pskaushik91/Pramaan), not a language model that may hallucinate, decides every match and mismatch, with exact rules for numbers, dates, blanks, duplicate keys and error values. Any supported format can be compared with any other: Excel, CSV and JSON, plus XML, YAML, Parquet, fixed-width text, `.ods`, `.xlsb` and `.numbers`. Use it for reconciliation, differential testing and checks in CI: the agent gets a verdict, the mismatches, and an Excel or JSON export of every difference.

It runs on your computer, reads only the folders you allow, and makes no network requests. Saved setups run the same comparison again, `compare_batch` compares two folders file by file, and the `pramaan-mcp compare` command gives a CI job an exit code. MIT licence.

**Status:** version 1.1.1 (listing text only; 1.1.0 added XML, YAML, Parquet, fixed-width text and more workbook formats). `pramaan-mcp@1` always means the latest 1.x release. Release candidates were published earlier under the npm dist-tag `next`; they are not needed any more. How far each client was checked by hand is in [Checked by hand](#checked-by-hand).

## What you need

- An MCP client: Claude Code, Claude Desktop, Cowork, Cursor, VS Code, Windsurf, Codex CLI, Gemini CLI or any client that runs local (stdio) servers.
- **Node.js 22 or later**, except in Claude Desktop with the `.mcpb` bundle, which brings its own.
- At least one **allowed folder**: the folders Pramaan may read and write. Pramaan reads nothing until one is set. Clients that tell the server their project folder (Claude Code always does; VS Code and Cursor through `${workspaceFolder}`) make that folder allowed automatically. How each client gives the folders is in [Allowed folders in each client](#allowed-folders-in-each-client).

## Installing

**Claude Code (plugin, recommended).** This repository is also a plugin marketplace:

```text
/plugin marketplace add pskaushik91/pramaan-mcp
/plugin install pramaan@pramaan-mcp
```

The plugin adds the server, the `compare-tables` skill and the two prompts. It pins an exact version of the server, so updating the plugin updates the server. The project folder is allowed automatically; add other folders in the plugin's settings.

**Claude Code (server only):**

```bash
claude mcp add pramaan -- npx -y pramaan-mcp@1 --root ~/Recon
```

Add `--scope project` to share it with a team through the project's `.mcp.json`.

**Claude Desktop.** Download `pramaan-mcp.mcpb` from the [latest release](https://github.com/pskaushik91/pramaan-mcp/releases/latest), open it, and choose your allowed folders when asked. Or add this to `claude_desktop_config.json` (Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "pramaan": {
      "command": "npx",
      "args": ["-y", "pramaan-mcp@1", "--root", "/Users/asha/Recon"]
    }
  }
}
```

**Cursor** (`~/.cursor/mcp.json`, or `.cursor/mcp.json` in a project), **Windsurf** (`~/.codeium/windsurf/mcp_config.json`) and **Gemini CLI** (`~/.gemini/settings.json`) take the same `mcpServers` JSON as above.

**VS Code** (`.vscode/mcp.json`):

```json
{
  "servers": {
    "pramaan": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "pramaan-mcp@1", "--root", "${workspaceFolder}"]
    }
  }
}
```

**Codex CLI** (`~/.codex/config.toml`):

```toml
[mcp_servers.pramaan]
command = "npx"
args = ["-y", "pramaan-mcp@1", "--root", "/Users/asha/Recon"]
```

`@1` keeps you on version 1 and its fixes, so an update never changes how a Setup is read without you choosing it.

To see that it starts:

```bash
npx -y pramaan-mcp@1 --help
```

## Using it

Ask in plain words; the agent picks the tools. Examples:

- "Compare `trades_q3.xlsx` with `ledger.xlsx` in ~/Recon and tell me which trades don't match."
- "Which 10 trades have the largest difference in Amount?"
- "Export the results to Excel."
- "I changed the pricing code. Compare `out/after/prices.json` with `out/before/prices.json`, ignoring `generated_at`."
- "Compare every file in `out/candidate` with `out/baseline` and tell me which ones changed."
- "Save this setup so CI can run it."

The [`examples/`](examples/README.md) folder has a Reference and a Comparison in Excel, CSV and JSON with four known differences, so you can try it in a minute.

In clients that show MCP prompts as commands, the two prompts start the usual workflows. Their names depend on the client: in Claude Code they are `/mcp__pramaan__compare_two_files` and `/mcp__pramaan__differential_test`.

**The tools:** `list_files`, `describe_sheet`, `suggest_setup`, `check_setup`, `compare`, `compare_batch`, `get_results`, `export_results` and `save_setup`. The JSON Schemas of each tool's output are in [`schemas/tools/`](schemas/tools), and those of the two file formats (`pramaan-mcp-setup`, `pramaan-mcp-results`) in [`schemas/`](schemas), for validating files in CI.

**How Pramaan reads values** (from the Pramaan web app's rules): text dates are read **day first** (`03/04/2027` is 3 April 2027) and need four-digit years; only the date part of a date is compared; numbers stored as text are read as numbers; leading and trailing spaces are ignored. Ask the agent to read the `pramaan://rules` resource for the full list.

**File formats.** Every pairing of these can be compared (a table is read the same way whatever the file):

| Format | Extensions | Notes |
|---|---|---|
| Excel and other workbooks | `.xlsx`, `.xlsm`, `.xls`, `.xlsb`, `.ods`, `.numbers` | One table per sheet; use `sheet`. `.numbers` is accepted but has not been tried on a real Numbers file. |
| CSV and delimited text | `.csv`, `.tsv`, `.tab`, `.txt`, `.psv`, `.dat` | The delimiter is detected; `delimiter` overrides it. |
| JSON and JSON Lines | `.json`, `.jsonl`, `.ndjson` | Records are an array of objects; `records` is a JSON Pointer. |
| YAML | `.yaml`, `.yml` | Read with the YAML 1.2 core schema, so `NO`, `on` and dates stay text. A file of several documents gives one record per document. |
| XML | `.xml` | `records` is an element path such as `Items/Item`. Attributes are `@name`, every value is text. A DTD is never loaded and a file that declares entities is refused. |
| Parquet | `.parquet` | Typed columns; dates stay dates, decimals keep their scale, nested columns become compact JSON text. |
| Fixed-width text | any, with `format: "fixed-width"` | The side gives a `layout`: a list of `{ "header", "start", "width" }` in characters, counted from 1. |

The agent confirms the key with you when Pramaan is not sure of it. **Which side is which:** the Reference is the side you trust (the ledger, the baseline, the expected results); the Comparison is the side you are checking.

## In CI

Save a Setup with the agent, commit it, and run:

```bash
npx pramaan-mcp@1 compare --setup examples/orders.pramaan-mcp.json --export json --out reports/
```

The exit code is 0 when the outputs are the same, 1 when they differ and 2 when the Setup or a file cannot be read. To compare every file of two folders:

```bash
npx pramaan-mcp@1 compare-batch --reference out/baseline --comparison out/candidate --setup tests/template.pramaan-mcp.json
```

The template is a saved setup with no file names in it. Add `--format json` for the result as JSON.

## Settings

| Command-line option | Environment variable | Default | Meaning |
|---|---|---|---|
| `--root <folder>` (repeatable; `--root a b` takes several) | `PRAMAAN_MCP_ROOTS` (separated by `:` on macOS and Linux, `;` on Windows) | none | Allowed folders |
| `--max-result-chars <n>` | `PRAMAAN_MCP_MAX_RESULT_CHARS` | 24000 | Response budget (4,000 to 100,000) |
| `--max-file-mb <n>` | `PRAMAAN_MCP_MAX_FILE_MB` | 100 | Largest file read |
| `--max-runs <n>` | `PRAMAAN_MCP_MAX_RUNS` | 10 | Runs kept in memory |

## Privacy

Pramaan runs on your computer. `npx` downloads the package from npm when it first starts (the `.mcpb` bundle needs no download); after that the server makes no network requests. It writes only the exports and setup files you ask for, never changes your source files and never logs your data. What your agent sends to its model is the agent's business: Pramaan keeps its results short and sends file values only where they answer your question. See [PRIVACY.md](PRIVACY.md).

## Troubleshooting

| Message or symptom | What to do |
|---|---|
| "No folder is allowed yet" (Appendix B of the specification words it "No allowed folders are set.") | Add `--root <folder>`, set allowed folders in the `.mcpb` or plugin settings, or open the client in a project folder |
| "That path is outside the allowed folders." | Move the file into an allowed folder, or add its folder |
| The server does not start on Windows | Use `"command": "cmd", "args": ["/c", "npx", "-y", "pramaan-mcp@1", …]` |
| `npx` not found | Install Node.js 22 or later, or use the `.mcpb` bundle in Claude Desktop |
| "That run_id is unknown or has expired" (the run "has expired.") | Runs are kept in memory only; ask the agent to compare again |
| "The source files changed after this run." | Ask the agent to compare again |
| Dates match although their times differ | Pramaan compares dates only |
| A date such as `03/04/2027` is read as 3 April | Pramaan reads text dates day first; use ISO dates (`2027-04-03`) in generated output |

**Updating and removing.** With `npx` and `@1`, the newest 1.x version is used when the client starts the server. Plugin: update or uninstall it from `/plugin`. Claude Desktop: Settings → Extensions. Other clients: delete the `pramaan` entry from the configuration file. Pramaan keeps no files of its own, so nothing else is left behind.

Issues: <https://github.com/pskaushik91/pramaan-mcp/issues>. Security: [SECURITY.md](SECURITY.md).

## Allowed folders in each client

Pramaan reads nothing until a folder is allowed, and no tool can add one. The ways a client can give a folder are: the `--root` option in the server's arguments, `PRAMAAN_MCP_ROOTS` in its environment, the project folder the client passes (`CLAUDE_PROJECT_DIR` in Claude Code, `${workspaceFolder}` in VS Code and Cursor), and the settings of the `.mcpb` bundle or the plugin (`allowed_folders`). The MCP "roots" feature is also read when a client offers it, but the newest MCP revision deprecates it, so nothing depends on it.

| Client | How it gives Pramaan a folder |
|---|---|
| Claude Code (plugin) | The project folder, automatically (`CLAUDE_PROJECT_DIR`). Other folders: the plugin's `allowed_folders` setting, which the plugin passes to the server as `PRAMAAN_MCP_ROOTS` |
| Claude Code (server only) | The project folder, automatically (`CLAUDE_PROJECT_DIR`). Other folders: `--root` in `claude mcp add` |
| Claude Desktop (.mcpb) | The "Allowed folders" setting of the extension, a required list of folders chosen at install |
| Claude Desktop (JSON) | `--root` in the server's `args` |
| Cowork | Through the plugin's `allowed_folders` setting, and the folder Cowork passes if it passes one. Whether Cowork loads the plugin with that setting empty is not yet checked by hand (see below); if it does not, use `--root` |
| Cursor | `${workspaceFolder}` in `args`, or `--root` |
| VS Code | `${workspaceFolder}` in `args`, or `--root` |
| Windsurf | `--root` in `args` |
| Codex CLI | `--root` in `args` |
| Gemini CLI | `--root` in `args` |

## Checked by hand

Each client's set-up is checked against that client's current documentation, and then by hand from the published release candidate, on a machine that never saw this repository (the record is [docs/manual-test-checklist.md](docs/manual-test-checklist.md)). A client marked "not checked by hand" follows its documentation but has not been tried with Pramaan.

| Client | Status |
|---|---|
| Claude Code (server) | checked by hand |
| Claude Code (plugin) | not checked by hand |
| Cowork | not checked by hand |
| Claude Desktop (.mcpb) | checked by hand |
| Claude Desktop (JSON) | not checked by hand |
| Cursor | not checked by hand |
| VS Code | not checked by hand |

Claude Code (server) was checked by hand on macOS only (2026-12-10, `1.0.0-rc.2`, on a machine that also had this repository), not on Windows. Claude Desktop (.mcpb) was checked by hand on macOS for the main comparison (W2 of the record) only. The plugin and VS Code were tried in part (see the record) and stay "not checked by hand".

Windsurf, Codex CLI and Gemini CLI use the same stdio configuration and are not on the list of clients tested by hand.

## Listings

Pramaan MCP is published on npm (`pramaan-mcp`), in the [official MCP Registry](https://registry.modelcontextprotocol.io/v0/servers/io.github.pskaushik91%2Fpramaan-mcp/versions) and as a [GitHub release](https://github.com/pskaushik91/pramaan-mcp/releases/latest) with the `.mcpb` bundle. It is also listed here:

- [Glama](https://glama.ai/mcp/servers/pskaushik91/pramaan-mcp): browse the server's tools and its quality score, and try it in Glama's MCP Inspector.
- [Pramaan](https://github.com/pskaushik91/Pramaan), the web app whose engine this server runs, links here from its README and its page text ([pull request](https://github.com/pskaushik91/pramaan/pull/21)).

The status of every listing, with its date and version, is kept in [docs/listings.md](docs/listings.md).

## Building from source

```bash
git clone --recurse-submodules https://github.com/pskaushik91/pramaan-mcp
```

Then, in the folder:

```bash
npm ci
```

```bash
npm run build && npm test
```

See [CLAUDE.md](CLAUDE.md) and [CONTRIBUTING.md](CONTRIBUTING.md) for how the repository is worked on, and [SPEC.md](SPEC.md) for the specification. Screenshots of a comparison and of a differential test are to be added in `docs/screenshots/`.

## License

MIT. See [LICENSE](LICENSE). The libraries bundled into the package are listed, with their licences, in [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES).
