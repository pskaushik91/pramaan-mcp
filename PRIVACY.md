# Privacy

Pramaan MCP is a local program. This is what it does with your data, in plain words.

- **It runs on your computer** and compares files there. Your files and their values are not sent to the author of
  Pramaan or to anyone else by the server.
- **It makes no network requests.** The server contains no code that connects to a network, and its tests run with the
  network functions removed.
- **Downloading it.** When you start it with `npx`, `npx` downloads the `pramaan-mcp` package from npm the first time
  (and when a newer version is needed). That is npm's download, and it sends no file data. The `.mcpb` bundle for Claude
  Desktop needs no download.
- **It reads only the folders you allow**, and writes only the files you ask for: an Excel export, a JSON results file
  or a saved setup, each as a new file. It never changes, renames or deletes your source files.
- **It keeps nothing.** Results are held in memory while the server runs and are gone when it stops. It writes no log of
  your data: what it writes to its diagnostic output holds counts, timings and error codes, never values, headers or file
  contents.
- **There is no telemetry**, no account and no tracking.
- **What your AI client does with results.** When an agent uses Pramaan, the agent receives the results (kept short) and
  sends them to its model. That is the client's business and is covered by the client's own privacy policy. Pramaan
  keeps results short and sends file values only where they answer the question.
- **Children.** Pramaan is a tool for working with tables of data. It is not aimed at children, and it collects no
  personal information from anyone.

Questions: open an issue at <https://github.com/pskaushik91/pramaan-mcp/issues>.
