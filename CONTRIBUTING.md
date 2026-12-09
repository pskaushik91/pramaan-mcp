# Contributing

Thank you for helping. Pramaan MCP is a small server with a long specification, so a few rules keep it consistent.

## Comparison rules change in Pramaan first

This repository adds **no comparison logic**. What counts as a match, what a duplicate is, how values are read and every
status come from the engine of the [Pramaan](https://github.com/pskaushik91/Pramaan) web app, which is included as the
pinned submodule `vendor/pramaan`. **Nothing under `vendor/` is edited here.** A change to how values are compared is made
in Pramaan first (an issue or pull request there); this repository then moves the submodule forward, runs the whole test
suite and records the move in `CHANGELOG.md` (CLAUDE.md, "Pramaan is a pinned submodule").

## Setting up

```bash
git clone --recurse-submodules https://github.com/pskaushik91/pramaan-mcp
cd pramaan-mcp
npm ci
npm ci --prefix tools/validators   # the packaging validators (mcpb, claude plugin validate)
npm run typecheck && npm run lint && npm run build && npm test
```

Node 22 or 24. The tests run under `TZ=Asia/Kolkata` and `TZ=UTC`; CI runs them on macOS, Windows and Linux.

## How a change is made

- [SPEC.md](SPEC.md) is the authoritative document. Read the sections that your change touches, and say in the pull
  request when the specification is unclear.
- **Expectations first.** Write the expected results a test checks by reasoning from the specifications, in their own
  commit before the code, and never change an expectation to make a test pass: one that looks wrong is raised in the pull
  request.
- Use Pramaan's terms exactly: Reference and Comparison (never left and right, old and new), Key Pair, Compare Pair,
  Setup, data issue. Messages the specification quotes are used word for word.
- Nothing but MCP messages on stdout; diagnostics on stderr, with no values. No network in `src/`.

## Reporting problems

Use the issue templates. Report a vulnerability privately (see [SECURITY.md](SECURITY.md)).
