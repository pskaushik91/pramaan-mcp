# Manual test checklist (Phase 6, criterion 5)

SPEC §18.4 Phase 6, criterion 5: the workflows of Sections 7.10 and 9 on `examples/`, from the **published** release
candidate, on a machine that never saw this repository. Nothing below has been checked yet: a release candidate has to be
published first (the owner publishes `1.0.0-rc.1` from their own npm login, SPEC §14.1), and the clients are on the owner's
computers. When a row is done, write the date, the version, the machine and what you saw, and change the README's
"Checked by hand" table to match (a test compares the two).

**Status: not done.** No client has been checked by hand.

## Before you start

1. Publish `1.0.0-rc.1` (SPEC §14.1): `npm login`, then from a clean checkout of the release commit `npm publish --tag next`. Then, on npmjs.com, link the package to this repository's release workflow (trusted publishing) and create the GitHub environment `release` with yourself as a required reviewer.
2. On the test machine, install only the client, Node 22 or later (not for the `.mcpb`), and download the `examples/` folder (or clone the repository into a separate folder that is **not** used by the client as a project).
3. In the commands of the README, use `pramaan-mcp@next` for `pramaan-mcp@1` until 1.0.0 exists. (`plugin/.mcp.json` already pins `1.0.0-rc.1`.)

## The workflow to run in each client

On `examples/` (the key is `order_id`; the known differences are in `examples/README.md`):

| # | Step | Expected |
|---|---|---|
| W1 | "List the files in the examples folder." (`list_files`) | The nine files; the Excel files show the sheet `Orders` |
| W2 | "Compare `orders-comparison.csv` with `orders-reference.csv`." (`suggest_setup`, `compare`) | Key `order_id`; verdict `different`: 1 key Only in Comparison (1009), 1 Only in Reference (1006), 2 FALSE results (1002 amount, 1005 status) |
| W3 | "Which order has the largest difference in amount?" (`get_results`) | 1002 (845 against 854) |
| W4 | "Export the results to Excel." (`export_results`) | A new `.xlsx` beside the Comparison file; the same message again writes `_2` |
| W5 | The same with `orders-comparison.xlsx` and `orders-reference.json` | The same result as W2 |
| W6 | "Save this setup." (`save_setup`) | A setup file is written; running it with `npx pramaan-mcp@next compare --setup <file>` exits 1 |
| W7 | Differential test (Section 9): "I changed my code. Compare `orders-comparison.json` with `orders-reference.json`, ignoring `customer`." (`/mcp__pramaan__differential_test` in Claude Code) | Reference is the baseline; the verdict is reported first; `customer` is left out |
| W8 | Folders (Section 9.4): put the two CSV files in `baseline/` and `candidate/` as `orders.csv`, then "Compare the two folders." (`compare_batch`) | One pair, `different` |
| W9 | Ask for a file outside the allowed folders | A tool error that says it is outside; no tool can add a folder |
| W10 | Start the client with no allowed folder | The error that says how to set one, in this client |

## Clients and machines

| Client | macOS | Windows | How the folder was given | Notes |
|---|---|---|---|---|
| Claude Code, server only (`claude mcp add pramaan -- npx -y pramaan-mcp@next --root <folder>`) | not done | not done | | |
| Claude Code, plugin from this repository's marketplace (`/plugin marketplace add pskaushik91/pramaan-mcp`, `/plugin install pramaan@pramaan-mcp`) | not done | not done | project folder; and the `allowed_folders` setting | Check the skill is listed, and that W1 to W10 work |
| Cowork, plugin | not done | not done | | **Also decide the open question of SPEC §14.4:** does Cowork load the server when `allowed_folders` is empty? If not, remove the option from `plugin/.claude-plugin/plugin.json` and `plugin/.mcp.json` and say so in the README |
| Claude Desktop, `.mcpb` (download from the GitHub release, open it) | not done | not done | the "Allowed folders" setting | Check that two chosen folders both work (`--root a b`) |
| Claude Desktop, JSON (`claude_desktop_config.json`) | not done | not done | `--root` | |
| Cursor (`mcp.json`) | not done | not done | `${workspaceFolder}` | |
| VS Code (`.vscode/mcp.json`) | not done | not done | `${workspaceFolder}` | |

## What was not part of the Phase 6 build

- The first run of the release workflow (criterion 3): push a tag `v1.0.0-rc.2` after `1.0.0-rc.1`, approve the run in the `release` environment, and check on npm that `pramaan-mcp@1.0.0-rc.2` is under the dist-tag `next` with a provenance statement, that nothing went to the MCP Registry (a pre-release), and that the GitHub release has the `.mcpb`, its checksum and the changelog entry.
- Screenshots (`docs/screenshots/`).

## Record

(Nothing recorded yet.)
