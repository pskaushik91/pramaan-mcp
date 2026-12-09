# Pramaan for Claude

Pramaan compares a Reference table with a Comparison table, row by row on a key, using the tested rules of the Pramaan
web app for numbers, dates, blanks, duplicate keys and error values. Use it to reconcile spreadsheets, or to check a
program's output against a trusted baseline.

This plugin is a skeleton from Phase 0 of the build. It starts the Pramaan MCP server and lists no tools yet.

## Install

```
/plugin marketplace add pskaushik91/pramaan-mcp
/plugin install pramaan --marketplace pskaushik91/pramaan-mcp
```

## What the plugin runs and fetches

- On first start, `npx` downloads the `pramaan-mcp` package from npm. That is the only network use.
- The server then reads only the folders you allow, writes only the files of its own formats, and makes no network
  requests. File contents never leave your computer.

## Settings

`allowed_folders`: folders outside the project folder that Pramaan may read and write. Leave it empty to use the project
folder only.
