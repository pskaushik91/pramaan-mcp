# Pramaan for Claude

Pramaan compares a Reference table with a Comparison table, row by row on a key, using the tested rules of the Pramaan
web app for numbers, dates, blanks, duplicate keys and error values. Use it to reconcile spreadsheets, or to check a
program's output against a trusted baseline (differential testing).

The plugin adds the Pramaan MCP server (nine tools, two prompts and a rules resource) and the `compare-tables` skill,
which tells Claude when to use Pramaan, which side is the Reference and which the Comparison, and how to read the verdict
to you. It runs in Claude Code and in Cowork, where local servers run on your computer. Claude.ai chat does not run
local servers: in Claude Desktop, install the `.mcpb` bundle from the
[latest release](https://github.com/pskaushik91/pramaan-mcp/releases/latest) instead.

## Install

From this repository, which is also a plugin marketplace:

```text
/plugin marketplace add pskaushik91/pramaan-mcp
/plugin install pramaan@pramaan-mcp
```

The plugin pins an exact version of the server, so updating the plugin is what updates the server.

## What the plugin runs and fetches

- On first start, `npx` downloads the `pramaan-mcp` package from npm. That is the only network use, and the plugin
  folder holds no code of the server itself.
- The server then reads only your allowed folders, writes only the files of its own formats (an Excel export, a JSON
  results file, a saved setup), never changes or overwrites your files, and makes no network requests. File contents
  never leave your computer. It has no telemetry.

## Allowed folders

Pramaan reads nothing until a folder is allowed.

- **Claude Code** gives the server the folder it is working in, so that project folder is allowed automatically.
- To allow folders outside it, set `allowed_folders` in the plugin's settings: folders separated by `:` on macOS and
  Linux, or `;` on Windows. Leave it empty to use the project folder only.
- **Cowork**: the setting has an empty default. See the main README for whether your Cowork version loads the server
  with it empty; if it does not, use `claude mcp add pramaan -- npx -y pramaan-mcp@1 --root <folder>` in Claude Code.

Source, issues and the full guide: <https://github.com/pskaushik91/pramaan-mcp>.
