# Phase 1 manual check (criterion 6)

What was run, and what it shows. Read with `docs/phase-1-report.md` §2, criterion 6.

**1. Claude Code connects to the built server and sees the three tools.** `claude -p` (Claude Code 2.1.340) was started with
`--strict-mcp-config --mcp-config` naming `node dist/cli.js --root /tmp/manual/data`, and with every built-in tool
disallowed. Its `system/init` message listed the server as `connected` and the tools `mcp__pramaan__list_files`,
`mcp__pramaan__describe_sheet` and `mcp__pramaan__suggest_setup`. The model turn then failed with "Claude Code isn't signed
in inside this container", so **an agent did not drive the tools in this run**.

**2. The same conversation, with this session's author acting as the agent over stdio.** The folder held two copies of
Pramaan's `Comparison.csv` and `Reference.csv` renamed `trades-new.csv` and `trades-old.csv` (names the agent cannot
guess). Two calls, using only Phase 1 tools, in the order the server's instructions give (`list_files`, then
`suggest_setup`). The results, verbatim:

### tools/call list_files {}

```
Files: showing 2 of 2.

Folder: /tmp/manual/data
| File | Format | Size (bytes) | Modified | Tables |
|---|---|---|---|---|
| trades-new.csv | csv | 1,258 | 2026-12-09T11:26:25.359Z | trades-new |
| trades-old.csv | csv | 1,259 | 2026-12-09T11:26:25.361Z | trades-old |

Next: Use describe_sheet to see a file's columns, and suggest_setup with the two files to compare to get a Setup.
```

### tools/call suggest_setup {"comparison":{"file":"trades-new.csv"},"reference":{"file":"trades-old.csv"}}

```
Confidence: medium
- The key is unique on both sides and has no blank values.
- 90.5% of the keys are found on both sides (high).
- Some columns have different names but look alike. They are not used in the proposed Setup until the user confirms the pairs listed in possible_pairs.

Proposed key:
Key columns (Comparison ↔ Reference): Trade ID
- Rows: trades-new 20, trades-old 20
- Repeated keys: trades-new 0, trades-old 0
- Rows with a blank key part: trades-new 0, trades-old 0
- Keys found on both sides: 19; only in trades-new: 1; only in trades-old: 1; coverage 90.5%

Compare Pairs (5): Book; Trade Date; Counterparty; Rate; Currency

Headers found on only one side: trades-new: 1, trades-old: 1
| trades-new | trades-old |
|---|---|
| Notional | Notional Amt |

Possible pairs (need the user's confirmation): 1
| Comparison | Reference | Why they look alike |
|---|---|---|
| Notional | Notional Amt | one name contains the other |

Search: 6 key candidates scored.

The proposed Setup, as JSON for compare, is in structuredContent.setup:
{"comparison":{"file":"/tmp/manual/data/trades-new.csv"},"reference":{"file":"/tmp/manual/data/trades-old.csv"},"keyPairs":[{"comparison":"Trade ID","reference":"Trade ID"}],"comparePairs":[{"comparison":"Book","reference":"Book"},{"comparison":"Trade Date","reference":"Trade Date"},{"comparison":"Counterparty","reference":"Counterparty"},{"comparison":"Rate","reference":"Rate"},{"comparison":"Currency","reference":"Currency"}]}

Next: Confirm the key, and any possible pairs, with the user before comparing; the reasons say what is uncertain.
```

**What an agent can explain from this** (the explanation the check requires): the two files are `trades-new.csv` and
`trades-old.csv` in the allowed folder; Trade ID identifies a trade, because it is unique on both sides with no blanks and
19 of the 21 distinct IDs are on both sides (90.5%); confidence is medium, not high, because Notional (new) and Notional
Amt (old) look like the same column but their names differ, so the user should confirm that pair before comparing; the
Setup leaves Notional out until then.

**3. The agent run, in the owner's signed-in Claude Code (2026-12-09, Claude Code 2.1.274, macOS).** The same `claude -p`
command as in 1, with `--strict-mcp-config`, only the three Pramaan tools allowed and the built-in tools disallowed. It
exited 0 with no permission denials. The agent's calls, in order: `ToolSearch` (Claude Code's own loader for the tool
schemas), `list_files`, `suggest_setup`, `suggest_setup` again with `excludeColumns` for the two Notional columns,
`describe_sheet` on each file for the Trade ID column. It called no other tool and **wrote no script**.

Its explanation was right on the points the criterion asks for: the two files found; Trade ID alone identifies a trade (unique
on both sides, no blanks, 19 of the IDs on both sides); Pramaan's overall confidence is medium because `Notional` (new) and
`Notional Amt` (old) look like the same column but are named differently, so notional is not compared until the user
confirms the pair. Two deviations: it said the key was "high" and the overall rating medium (a defensible split of the
reasons), and it named `T1005` as the ID only in the new file, which is wrong (`T1011` is only in the new file and `T1021`
only in the old) and which no tool result supports. `suggest_setup` says that one key is on one side only, not which; the
agent filled the gap. Whether the result should list example keys found on one side only is a question for Phase 2's
`check_setup`, which SPEC §7.4 already gives example keys.

Raw output: `/tmp/pramaan-check/run.jsonl` on the owner's Mac (49 lines; not committed, as it holds paths).

**Criterion 6 as originally written (kept for anyone who wants to repeat it)**, run this once in a signed-in Claude Code (the owner's machine), with the repository
built (`npm run build`):

```
claude mcp add pramaan -- node /path/to/pramaan-mcp/dist/cli.js --root /path/to/a/folder/with/two/files
```

then ask: "I have two trade exports in that folder, an old one and a new one. Find them, and tell me which columns
identify a trade and how confident you are, and why." The agent should call `list_files`, then `suggest_setup`, and explain
the result as above, without writing a script.
