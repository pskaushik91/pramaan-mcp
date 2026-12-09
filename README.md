# Pramaan MCP

A local [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI agents compare a Reference table with a Comparison table, row by row on a key, with the rules of [Pramaan](https://github.com/pskaushik91/Pramaan): for reconciling spreadsheets, and for functional and differential testing of program output (Excel, CSV, delimited text, JSON, JSON Lines and more).

**Status:** under construction. The specification is [SPEC.md](SPEC.md). Phases 0 to 4 (the discovery, comparison, results, export and saved-setup tools) are merged; Phase 5 (`compare_batch` and the command-line runs) is built and in review; packaging and publishing come in later phases.

File contents never leave your machine: the server runs locally and makes no network requests.

## Building

```
git clone --recurse-submodules https://github.com/pskaushik91/pramaan-mcp
cd pramaan-mcp
npm ci
npm run build && npm test
```

See [CLAUDE.md](CLAUDE.md) for how the repository is worked on.

## License

MIT. See [LICENSE](LICENSE).
