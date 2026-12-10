# Phase 7 report: publishing

Status (2026-12-10, evening): **Phase 7 is closed out by the owner's decision** (see "Closing out" at the end). **1.0.0 is released** (tag `v1.0.0` on `284d33e`; npm, the MCP Registry and the GitHub release are live; see the table below). The listings are in progress. The text of sections 1 to 6 below was written before the release and is kept as written; the criteria table and `docs/listings.md` are current.

Status when this report was first written: **the preparation is built and tested; the release itself has not started.** Version `1.0.0` follows only when you are
satisfied with the release candidates (SPEC §14.8, decision MD2), and the client checks of Phase 6 (criterion 5) are still being
run by hand. Every step that publishes, signs in or submits is yours or needs your yes (SPEC §14.7), so most of this phase's
criteria are open by design. This report says exactly which, and what each waits for. It is updated as steps complete.

## 1. What was built

Written first and committed alone (`tests/expected/packaging/verify-release.json`, `listings.json`), then built:

- **`scripts/verify-release.mjs <version>`**: reads from outside what a release must have produced, and prints one `PASS` or
  `FAIL` line per check. Seven checks: `npm-version`, `npm-dist-tag` (`latest` for a release, `next` for a pre-release),
  `npm-no-dependencies` (no dependencies and no install script), `npm-bin-and-name` (`bin` and `mcpName`), `npm-provenance`
  (the SLSA statement names this repository, `.github/workflows/release.yml` and the ref `refs/tags/v<version>`, and its digest
  is the package's integrity), `registry-entry` (active and latest at the version for a release; absent for a pre-release) and
  `github-release` (not a draft, pre-release exactly when the version has a hyphen, the `.mcpb` and its checksum, notes).
  It only makes GET requests. It lives in `scripts/`, so the server's no-network rule is untouched.
- **`docs/listings.md`**: the one record of every listing (13 rows) with status, date, version and link or reason, and for each
  directory what it needs, who does it and the text to submit, read from the directory's own page on 2026-12-10.
- **`docs/pramaan-link.md`**: the whole change for the Pramaan pull request (ruling MR5): a README section, a paragraph of the
  page text, the sitemap date.
- **`docs/phase-7-release-steps.md`**: the order from the gate ("owner satisfied") to the last listing, with who does each step.
- Tests: `tests/packaging/verify-release.test.ts` (19 tests, against local fixture servers for npm, the registry and GitHub) and
  `tests/packaging/listings.test.ts` (11 tests). `CLAUDE.md` names the new script and the phase's state.

I also ran the script against the real services for `1.0.0-rc.2`: six checks pass (npm version, `next` tag, no dependencies,
`bin` and `mcpName`, provenance from the workflow at `refs/tags/v1.0.0-rc.2` with a matching digest, no registry entry for a
pre-release). The seventh, the GitHub release, could not be read from this sandbox (GitHub answers an unauthenticated request
with 403); the release does exist, with the `.mcpb`, its checksum and the pre-release flag, as read through `gh`.

## 2. Acceptance criteria

| # | Criterion | Evidence | Status |
|---|---|---|---|
| 1 | Common gates met on the `v1.0.0` commit | The release workflow's `verify` job (build, typecheck, lint, engine deps, the whole suite under both time zones, no-network, secret scan, `npm audit`, Packaging) passed on `v1.0.0`; the six CI cells passed on the release pull request (#16) | **Met** |
| 2 | `npx -y pramaan-mcp@1` starts on clean macOS, Windows and Linux; the `.mcpb` installs in Claude Desktop; the plugin installs from the marketplace | Linux: `npx -y pramaan-mcp@1 --version` printed 1.0.0 and the server answered `initialize` from an empty folder, from the sandbox (2026-12-10). macOS and Windows machines, the 1.0.0 `.mcpb` in Claude Desktop and the plugin install are the owner's by-hand checks (`docs/phase-7-release-steps.md`, section 3); only a Mac is linked and it also holds this repository | **Open: Linux met; macOS, Windows, `.mcpb`, plugin to do by hand** |
| 3 | Registry entry `io.github.pskaushik91/pramaan-mcp` at 1.0.0; npm page shows provenance | `scripts/verify-release.mjs 1.0.0` passed 7 of 7 on the owner's Mac and 6 of 7 here (GitHub rate-limits the release check from the sandbox; the release was confirmed through the API): registry entry active and latest at 1.0.0; provenance from `release.yml` at `refs/tags/v1.0.0`, digest equal to the package's | **Met** |
| 4 | Each listing is live or its status is recorded with date and version | `docs/listings.md` (shape tested in `listings.test.ts`): npm, MCP Registry, GitHub release and the plugin marketplace live; GitHub MCP Registry and Pramaan's link submitted; Glama live; PulseMCP held (submissions paused); mcp.so, Smithery and Cursor Directory not wanted (paid only, closed, and renamed with an account needed); awesome-mcp-servers submitted (pull request 22461, waits for a maintainer); Docker deferred | **Met** (every directory has a recorded status; GitHub MCP Registry, awesome-mcp-servers and PulseMCP still wait on others, see Closing out) |
| 5 | Glama's score page checked; low-scored descriptions improved in a patch release | Glama grades read 2026-12-10: average tool quality 3.8 of 5 over nine tools, every tool rated A, none low, discovery 83% (admin page `/admin/tdqs`). No description needed a patch release | **Met** |
| 6 | The Pramaan link is merged | Pull request https://github.com/pskaushik91/pramaan/pull/21 | **Met** (merged 2026-12-10) |

## 3. Gates on this branch

| Gate | Result |
|---|---|
| G1 `npm run typecheck`, `npm run lint` | clean |
| G2 every suite, `TZ=Asia/Kolkata` then `TZ=UTC`, Linux, Node 24 | 66 files, 2643 tests passed, 9 skipped, in each time zone. Other systems: see section 4 |
| G3 engine conformance | unchanged: the submodule did not move; the conformance suite is part of the run above |
| G4 `check:engine-deps` | passes (xlsx 0.20.3, exceljs 4.4.0, zod 4.6.5); no `xlsx` in the package (Packaging suite) |
| G5 `npm run test:no-network` | 40 files, 1967 tests passed, 3 skipped, in each time zone |
| G6 Budget and paging, Appendix A | no tool changed; both suites pass in the run above |
| G7 no expected result changed | none changed. Two expectation files were added first. No existing expectation was edited |
| G8 this report | yes |

## 4. Test counts on each CI system

All six cells and the dependency review passed on commit `8fbeadd`. Each cell runs the whole suite under `TZ=Asia/Kolkata` and `TZ=UTC` (66 files each), then the no-network run under both (40 files each); the counts are the same in both time zones.

| System | Whole suite (tests passed, skipped) | No-network run (tests passed, skipped) |
|---|---|---|
| Ubuntu, Node 22 and 24 | 2644, 8 | 1968, 2 |
| macOS, Node 22 and 24 | 2644, 8 | 1968, 2 |
| Windows, Node 22 and 24 | 2640, 12 | 1964, 6 |

The skipped tests are the platform-specific ones of earlier phases (symlink and permission cases); Phase 7 adds 30 tests (19 + 11) that run on every system.

## 5. Deviations from the specification

- **D1. The phase is split in two parts.** The specification's Phase 7 is almost all steps that need your login, your approval or
  an event that has not happened (a tag, a registry entry). This pull request holds what could be built and tested before: the
  release check, the tracker, the texts. The release pull request (version `1.0.0`) is a second pull request, made when you say
  the release candidates are good. It is not made now because merging it moves `main`'s plugin pin to a version that is not on npm
  until the tag is released, and because it must follow the Phase 6 client checks, which edit the README and the manual checklist
  and could conflict.
- **D2. The step "GitHub MCP Registry" has no form.** SPEC §14.5 says "request inclusion as GitHub's instructions say at the
  time". At the time (read 2026-12-10), GitHub's post says to email partnerships@github.com, a maintainer wrote in May 2026 that
  onboarding "is still a manual curation process", and requests are also posted in a public discussion. I did not pick one
  channel; the tracker says so and the owner sends the request.
- **D3. Smithery.** My reading of its publishing page is that a local server is published as an `.mcpb` bundle, which fits us; the
  other route (a public HTTPS URL) would need a hosted server, which SPEC §17 excludes. I plan the `.mcpb` route.

## 6. Decisions made (small ones you delegated)

- **E1.** `verify-release.mjs` treats a pre-release as "no registry entry expected", so the same script checks a release candidate.
- **E2.** The script reads the registry through `/v0/servers/<name>/versions`, because the search endpoint ignores a `version=all` parameter (checked against the live registry).
- **E3.** The `awesome-mcp-servers` line goes under **Data Science Tools**, with the icons 📇 🏠 🍎 🪟 🐧; it needs a Glama badge backlink first (its CONTRIBUTING.md).
- **E4.** Docker MCP Catalog is recorded as optional, to be `not wanted` unless you say yes.

## 7. Decisions and open questions

Answered by the owner on 2026-12-10 (the first four of my questions):

1. **1.0.0**: the owner left the call to me. My judgement is yes, and the release pull request is [#16](https://github.com/pskaushik91/pramaan-mcp/pull/16). Reasons: Phase 6 is accepted; the server and the `.mcpb` were checked by hand against rc.2 on the owner's Mac (Claude Code fully, Claude Desktop for the main comparison); the README says plainly which clients were not checked by hand (Cowork, Cursor, Claude Desktop JSON, VS Code beyond starting, the plugin beyond W1, W2 and W9, and Windows); and a defect found there is a patch release, which `@1` users receive without choosing it. What I could not know is whether Cowork loads the plugin with an empty `allowed_folders` (SPEC §14.4); if it does not, the fix is a patch to the plugin.
2. **Pramaan's pull request**: write access granted (the session now has `pskaushik91/Pramaan`). The change is ready in `docs/pramaan-link.md`; I open the pull request after `1.0.0` is on npm, because its text says `npx pramaan-mcp@1`.
3. **Directories**: the owner left the choice to me, asking that Pramaan be easy to find. Chosen: the official MCP Registry and the GitHub MCP Registry (which feeds VS Code's server list), Glama, PulseMCP, mcp.so, Smithery, Cursor Directory and awesome-mcp-servers. Docker MCP Catalog is left for later: it needs a rewritten Dockerfile and `server.yaml` and a review by Docker, for an audience that is mostly people running containers; revisit after the others.
4. **GitHub MCP Registry request**: both ways (the email and the discussion post), after the registry entry exists. Both are public or outward-facing, so the texts are shown to the owner before they are sent.

Still open:

5. **Screenshots** (SPEC §14.9, a Phase 6 item): two real ones are needed for the directory forms (an agent comparing two files; a differential test with its verdict). The Claude Desktop screenshot of the W2 comparison that the owner supplied could be one.
6. **Who signs in to what**: Glama (claim), Smithery (publish the `.mcpb`), Cursor Directory and mcp.so (submit) need the owner's GitHub sign-in; the tracker says for each what I fill in and what the owner confirms.


## 8. Closing out (2026-12-10)

The owner closed Phase 7 on 2026-12-10 with these items left open, none of which blocks the release:

- **Waiting on others:** GitHub MCP Registry (email and discussion comment sent; look again 2026-12-24, record `held` if nothing came), awesome-mcp-servers (pull request https://github.com/punkpeye/awesome-mcp-servers/pull/22461, waits for a maintainer), PulseMCP (submissions paused; it pulls from the registry).
- **mcp.so:** recorded `not wanted` because the form only offers a paid listing; the owner wants to look at it again in its own thread.
- **By hand (owner), criterion 2:** `npx -y pramaan-mcp@1` on clean macOS and Windows, the 1.0.0 `.mcpb` in Claude Desktop, the plugin install. The README's "Checked by hand" table changes only with a dated entry in `docs/manual-test-checklist.md`.
- **Repository setting (owner):** turn on private vulnerability reporting (Settings, Advanced Security).
- **Glama tool ratings (criterion 5 met):** average 3.8 of 5, all tools A; improving the descriptions (missing parameter text for `suggest_setup`, the cursor of `list_files` and `describe_sheet`, naming the alternative tool, saying what happens on paging, limits and failures) needs a spec change (Appendix A.3), a patch release 1.0.1 and a new Glama release (its build pins 1.0.0). The feedback is saved in the project files and the work is in its own thread.
- **Docker MCP Catalog:** deferred.
