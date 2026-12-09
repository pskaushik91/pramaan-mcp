# Security review (Phase 6, criterion 4)

Scope: how the server handles paths (SPEC §11.1), writes (§11.2), parsing and diagnostics (§6, §10, §11.3, §11.4), and the supply chain of
the published package. The expected behaviour was written first, as `tests/expected/packaging/security.json` (cases SR-P01 to SR-S04),
before the code was read for this review. A case that failed is a finding.

## Where each case is checked

| Cases | Checked by |
| --- | --- |
| SR-P01 to SR-P10 | `tests/security/review-paths.test.ts` (new) |
| SR-P11, SR-P12 | `tests/security/paths.test.ts`, `tests/discovery/list-files.test.ts`, `tests/security/config.test.ts` (Phases 1 and 5, re-run) |
| SR-W02 to SR-W06, SR-W08, SR-W09 | `tests/security/review-writes.test.ts` (new) |
| SR-W01, SR-W07 | `tests/security/writes.test.ts` (Phase 4, re-run) |
| SR-R01 to SR-R03, SR-R05, SR-R09 | `tests/security/review-parsing.test.ts` (new) |
| SR-R04 | `tests/formats/*.test.ts` |
| SR-R06 | `tests/discovery/budget.test.ts`, `tests/security/config.test.ts` |
| SR-R07 | `tests/security/review-parsing.test.ts` (a sentinel value never appears on stderr) and `tests/protocol/stdio.test.ts` |
| SR-R08 | `tests/results/*.test.ts` |
| SR-S01 to SR-S04 | `npm audit --omit=dev`, `tests/packaging/release.test.ts`, `tests/packaging/versions.test.ts`, `npm run scan:secrets` |

## Findings that were fixed

1. **Case-insensitive and aliased paths were refused (SR-P08).** On macOS and Windows the file system treats `Data/A.csv` and
   `data/a.csv` as one file, but containment was checked on the lexical name, so a file given with different letters, or through an
   alias of an allowed folder, was reported as outside the allowed folders. Not a leak (the failure was in the safe direction), but it
   made the allowed-folders rule unusable on those systems. Fix in `src/paths.ts` (`resolveAllowedPath`): when no allowed folder
   matches the name lexically, the path is resolved to its real path, and it is accepted only if that real path is inside an allowed
   folder's real path. Symbolic links that lead out are still refused. Tests: `review-paths.test.ts` (two cases are skipped on Linux,
   where the file system is case-sensitive, and run on macOS and Windows in CI).
2. **`save_setup` `file_name` with Windows device or stream names (SR-W04).** A name such as `CON.pramaan.json`, `a:b.pramaan.json`
   (an NTFS alternate data stream), or one ending in a dot or a space was accepted as a plain file name. On Windows these name devices,
   streams or a different file than the one shown. Fix in `src/tools/save-setup.ts` (`nameFromArgument`): control characters and
   `< > : " | ? *`, a trailing dot or space, and the reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM0-9`, `LPT0-9`, with or
   without an extension) are refused with the message that names the rule. Tests: `review-writes.test.ts`.
3. **Windows: `wx` creates through a dangling link (SR-W02).** Found by the Windows CI cell, not on Linux. On POSIX the exclusive flag
   refuses a link even when it leads nowhere; on Windows it created the file the link points to. Fix in `src/writes.ts`
   (`createNewFile`): the name is first looked at with `lstat`, which does not follow links, and a taken name moves on to the next
   free one. Test: `review-writes.test.ts` (SR-W02).
4. **Windows: stream names in read paths (SR-P06).** `ok.csv::$DATA` (and `ok.csv:stream`) named the same file as `ok.csv`, so the
   name the user was shown was not the name that was read. Not a containment breach (the file is inside the allowed folder), but the
   expectation was that these are refused. Fix in `src/paths.ts` (`resolveAllowedPath`): on Windows a colon after the drive is
   refused. Test: `review-paths.test.ts` (SR-P06).

## Checked and found sound

- **Containment** is decided on real paths: `..`, absolute paths, a sibling folder sharing a name prefix, links to files and folders
  that lead out, an allowed folder that is itself a link, NUL characters and very long paths all end in a tool error (SR-P01 to SR-P05,
  SR-P09). No tool can widen the allowed folders (SR-P11). Files are looked up after Unicode NFC normalisation.
- **Writes** use exclusive creation (`wx`), so an existing name or a link at that name is never written through; the next free name is
  used (SR-W01, SR-W02). An export folder that is a link out is refused (SR-W03). `save_setup` replaces only a file that is itself a
  setup file of the same format, and reads no more than the size limit to decide (SR-W05, SR-W06). Excel cells that start with `=`, `+`,
  `-` or `@` are written as text cells (SR-W08).
- **Parsing** survives hostile input: a workbook that declares the whole grid is read as the rows it has; a zip that unpacks to more
  than a string can hold, JSON nested 100,000 levels (a tool error that gives a line and column), member names such as `__proto__`
  and `constructor` (read as ordinary columns; `Object.prototype` is unchanged), a 30 MB line, 200,000 columns, an unclosed quote, a
  Setup with thousands of columns or 100,000 filters. None crashes the server, hangs, or leaks (SR-R01 to SR-R09).
- **Diagnostics** go to stderr and hold no value, header or file content; stdout holds only MCP messages (SR-R07).
- **Supply chain:** the published package has no dependencies and no install scripts, `npm audit --omit=dev` is clean, every GitHub
  Action is pinned to a commit hash, Dependabot covers npm and Actions, the release uses npm trusted publishing with provenance, and
  `npm run scan:secrets` is clean over tracked files and history.

## Risks accepted, for the owner's agreement

These are not fixed. Each is listed with why, and what would close it.

1. **Time of check to time of use on paths.** A path is resolved and then opened. Someone who can write inside an allowed folder while
   the server runs could swap a file for a link between the two. They already have write access to that folder, and the server only
   reads (or exclusively creates) there. Closing it needs `openat`-style handles Node does not offer. Accepted.
2. **Hard links.** A hard link inside an allowed folder to a file outside it is indistinguishable from an ordinary file, and is read.
   Creating one needs access to the target. Accepted.
3. **A zip made of many entries that together unpack to a lot, on the main-thread tools.** `compare` runs in a worker with a 4096 MB
   heap limit, so a bomb ends as a tool error and the server stays up (tested). The discovery tools (`describe_sheet`,
   `suggest_setup`) read in the main thread; the single-entry bomb is refused, but many entries of moderate size could use memory
   until the process is stopped. Proposed hardening if the owner wants it: sum the declared uncompressed sizes in the zip directory
   before reading and refuse above a limit. It is not done here because it changes what files are readable, which is a Phase 7 or
   later decision.
4. **Prompt injection through values.** Values from a file appear in results; the server cannot stop an agent from obeying text in a
   value. What it does: values appear only in value fields, never in headings, next steps or messages (SR-R08).
