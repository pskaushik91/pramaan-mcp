# Phase 7 report: publishing

Status: **the preparation is built and tested; the release itself has not started.** Version `1.0.0` follows only when you are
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
| 1 | Common gates met on the `v1.0.0` commit | Gates on this branch below (section 3). The `v1.0.0` commit does not exist yet: the release workflow's `verify` job runs build, typecheck, lint, engine deps, the whole suite, no-network, secret scan and `npm audit` on the tag | **Open: after the tag** |
| 2 | `npx -y pramaan-mcp@1` starts on clean macOS, Windows and Linux; the `.mcpb` installs in Claude Desktop; the plugin installs from the marketplace | Steps in `docs/phase-7-release-steps.md`, section 3. `@1` exists only from 1.0.0. I can check Linux from the sandbox after the release; macOS and Windows machines and Claude Desktop are yours (only a Mac is linked here, no Windows) | **Open: after the tag** |
| 3 | Registry entry `io.github.pskaushik91/pramaan-mcp` at 1.0.0; npm page shows provenance | `scripts/verify-release.mjs 1.0.0` (`registry-entry`, `npm-provenance`), tested in `verify-release.test.ts`; shown working on `1.0.0-rc.2` for provenance | **Open: after the tag** |
| 4 | Each listing is live or its status is recorded with date and version | `docs/listings.md`, shape tested in `listings.test.ts` (all 13 rows `not started` today, each with its steps) | **Open: tracker built, no listing made** |
| 5 | Glama's score page checked; low-scored descriptions improved in a patch release | Steps in `listings.md` (Glama), after the claim | **Open: after Glama** |
| 6 | The Pramaan link is merged | Text in `docs/pramaan-link.md`; this session cannot write to Pramaan | **Open: needs you, or write access** |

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

## 7. Open questions for you

1. **Are the release candidates good enough for 1.0.0?** The Phase 6 client checks are the evidence. Until you say yes I will not open the release pull request. When you do, the steps are in `docs/phase-7-release-steps.md`.
2. **Pramaan's pull request**: do you open it from `docs/pramaan-link.md`, or give me write access to `pskaushik91/Pramaan`?
3. **Which community directories do you want?** Defaults: Glama, PulseMCP (automatic), mcp.so, Smithery, Cursor Directory, awesome-mcp-servers; Docker MCP Catalog only if you say so.
4. **GitHub MCP Registry request**: email partnerships@github.com, a post in discussion 1257, or both? The text is in `docs/listings.md`.
5. **Screenshots** (SPEC §14.9, still the Phase 6 open item): two real ones are needed for the directory forms (an agent comparing two files, a differential test with its verdict).
