# Manual test checklist (Phase 6, criterion 5)

SPEC §18.4 Phase 6, criterion 5: the workflows of Sections 7.10 and 9 on `examples/`, from the **published** release
candidate, on a machine that never saw this repository. Nothing below has been checked yet: a release candidate has to be
published first (the owner publishes `1.0.0-rc.1` from their own npm login, SPEC §14.1), and the clients are on the owner's
computers. When a row is done, write the date, the version, the machine and what you saw, and change the README's
"Checked by hand" table to match (a test compares the two).

**Status: partly done.** Claude Code (server) was checked by hand on macOS on 2026-12-10 with `1.0.0-rc.2`; Claude Desktop (`.mcpb`) only for W2; the plugin and VS Code only in part. No other client and no Windows machine has been checked. See the Record at the end.

## Before you start

1. Publish `1.0.0-rc.1` (SPEC §14.1): `npm login`, then from a clean checkout of the release commit `npm publish --tag next`. Then, on npmjs.com, link the package to this repository's release workflow (trusted publishing) and create the GitHub environment `release` with yourself as a required reviewer.
2. On the test machine, install only the client, Node 22 or later (not for the `.mcpb`), and download the `examples/` folder (or clone the repository into a separate folder that is **not** used by the client as a project).
3. In the commands of the README, use `pramaan-mcp@next` for `pramaan-mcp@1` until 1.0.0 exists. (`plugin/.mcp.json` already pins `1.0.0-rc.1`.)

## The workflow to run in each client

On `examples/` (the key is `order_id`; the known differences are in `examples/README.md`):

| # | Step | Expected |
|---|---|---|
| W1 | "List the files in the examples folder." (`list_files`) | The seven files (six data files and one setup file; `README.md` is not listed); the Excel files show the sheet `Orders` |
| W2 | "Compare `orders-comparison.csv` with `orders-reference.csv`." (`suggest_setup`, `compare`) | Key `order_id`; verdict `different`: 1 key Only in Comparison (1009), 1 Only in Reference (1006), 2 FALSE results (1002 amount, 1005 status) |
| W3 | "Which order has the largest difference in amount?" (`get_results`) | 1002 (845 against 854) |
| W4 | "Export the results to Excel." (`export_results`) | A new `.xlsx` beside the Comparison file; the same message again writes `_2` |
| W5 | The same with `orders-comparison.xlsx` and `orders-reference.json` | The same result as W2 |
| W6 | "Save this setup." (`save_setup`) | A setup file is written; running it with `npx pramaan-mcp@next compare --setup <file>` exits 1 |
| W7 | Differential test (Section 9): "I changed my code. Compare `orders-comparison.json` with `orders-reference.json`, ignoring `customer`." (`/mcp__pramaan__differential_test` in Claude Code) | Reference is the baseline; the verdict is reported first; `customer` is left out |
| W8 | Folders (Section 9.4): put the two CSV files in `baseline/` and `candidate/` as `orders.csv`, then "Compare the two folders." (`compare_batch`) | One pair, `different` |
| W9 | Ask for a file outside the allowed folders | A tool error that says it is outside; no tool can add a folder |
| W10 | Start the client with no allowed folder | The error that says how to set one, in this client. **Not possible in Claude Code**, which always allows the project folder; checked there by the tests (`tests/security/config.test.ts`) only. Use another client for it |

## Clients and machines

| Client | macOS | Windows | How the folder was given | Notes |
|---|---|---|---|---|
| Claude Code, server only (`claude mcp add pramaan -- npx -y pramaan-mcp@next --root <folder>`) | done 2026-12-10 (W1 to W10, W10 not possible) | not done | `--root`, and the project folder | See the Record | |
| Claude Code, plugin from this repository's marketplace (`/plugin marketplace add pskaushik91/pramaan-mcp`, `/plugin install pramaan@pramaan-mcp`) | W1, W2, W9 and the `allowed_folders` setting done 2026-12-10; W3 to W8 not done | not done | project folder; and the `allowed_folders` setting | Check the skill is listed, and that W1 to W10 work |
| Cowork, plugin | not done | not done | | **Also decide the open question of SPEC §14.4:** does Cowork load the server when `allowed_folders` is empty? If not, remove the option from `plugin/.claude-plugin/plugin.json` and `plugin/.mcp.json` and say so in the README |
| Claude Desktop, `.mcpb` (download from the GitHub release, open it) | W2 done 2026-12-10 (the other steps not run) | not done | the "Allowed folders" setting | Check that two chosen folders both work (`--root a b`) |
| Claude Desktop, JSON (`claude_desktop_config.json`) | not done | not done | `--root` | |
| Cursor (`mcp.json`) | not done | not done | `${workspaceFolder}` | |
| VS Code (`.vscode/mcp.json`) | started and listed tools 2026-12-10 (W1 to W10 not run) | not done | `${workspaceFolder}` | |

## What was not part of the Phase 6 build

- Done on 2026-12-10 (criterion 3): the first run of the release workflow, tag `v1.0.0-rc.2` after `1.0.0-rc.1`, approve the run in the `release` environment, and check on npm that `pramaan-mcp@1.0.0-rc.2` is under the dist-tag `next` with a provenance statement, that nothing went to the MCP Registry (a pre-release), and that the GitHub release has the `.mcpb`, its checksum and the changelog entry.
- Screenshots (`docs/screenshots/`).

## Record

- Claude Code (server), 2026-12-10, `pramaan-mcp@1.0.0-rc.2` (npm, dist-tag `next`), macOS 26.7.3, Node 24.14.0, Claude Code 2.1.274, folder `examples/` given with `--root` (the project folder is also allowed). Run with non-interactive `claude -p`, one prompt per step. **The machine had the repository on it**, so this is not the clean machine criterion 5 asks for. W1: 7 files listed, sheet `Orders` (the expectation said nine; corrected above). W2 pass (1009 only in Comparison, 1006 only in Reference, 2 FALSE results). W3 pass (1002, 845 against 854). W4 pass with a note: the export name carries the minute, so `_2` appears only for a second export within the same minute; asked in the same minute it wrote `_2`. W5, W6 (setup file written; `compare --setup` exits 1), W7 pass. W8 pass only when the folder names were given: `list_files` shows no sub-folders, so the agent asked which folders to compare. W9 pass (message says the path is outside the allowed folders). W10 not possible in Claude Code (see above).
- Claude Code (plugin), 2026-12-10, `rc.2`, same machine: the `compare-tables` skill is listed (not invoked by the checks); W1, W2 and W9 pass with the project folder, and with the `allowed_folders` setting naming `examples/`. W3 to W8 and W10 not run.
- VS Code, 2026-12-10, `pramaan-mcp@next` = `1.0.0-rc.2`, macOS, same machine (it had the repository). A workspace with `.vscode/mcp.json` as the README shows it (`${workspaceFolder}` as the root). "Start" in the editor: the server runs and VS Code shows "9 tools, 2 prompts". W1 to W10 were **not run**: Chat was not signed in (no Copilot account), and the assistant could only click, not type. Cursor: the app is not installed on this Mac (it is in the Trash); a `.cursor/mcp.json` was prepared and not tested. The README's Cursor example has no `${workspaceFolder}` form (it shows a fixed example folder), although the allowed-folders table names `${workspaceFolder}` for Cursor.
- Not checkable by the assistant: Claude Desktop (`.mcpb` and JSON) and Cowork. The Claude desktop app is the app the session runs in, and quitting it ends the session. The owner runs them: for `.mcpb`, download `pramaan-mcp.mcpb` from the `v1.0.0-rc.2` release page (the README's "latest release" link does not show pre-releases), open it, choose the folder, and run W1, W2, W9; for JSON, add the README's `mcpServers` block to `~/Library/Application Support/Claude/claude_desktop_config.json` (it has none now), restart the app, and run the same. One at a time, so there are not two servers named `pramaan`.
- Claude Desktop (.mcpb), 2026-12-10, `pramaan-mcp.mcpb` from the `v1.0.0-rc.2` release (SHA-256 `b05078168dcb77c5429b6aa3c012b42408660baf8b47cbcba4b711528ece30b7`, equal to the release's `.sha256` file), macOS, same machine (it had the repository). The owner opened the bundle, set "Allowed folders" to `~/pramaan-rc2-check/examples` and switched the extension on (the app's saved settings first held an earlier folder and the extension was off, so the folder dialog was not what a first install shows), then asked in a new chat: "Compare orders-comparison.csv with orders-reference.csv." The answer used Pramaan and reported: matched on `order_id`, `orders-reference.csv` as the baseline, 8 rows each, 7 in both; 1002 amount 845 against 854 (+9); 1005 status cancelled against canceled; 1006 missing from the Comparison; 1009 extra in the Comparison; no duplicate keys or data issues. That is W2 as expected (a screenshot was supplied by the owner). W1 and W3 to W10 were not run, and a second folder (`--root a b`) was not tried.
