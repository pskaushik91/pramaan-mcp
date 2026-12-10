# Phase 6 report: Packaging and release candidates

Status: merged (PR #7) and released as `1.0.0-rc.2`. **Update 2026-12-10:** `1.0.0-rc.1` was published by the owner from their npm login; `1.0.0-rc.2` was
published by the release workflow with provenance, after the owner's approval in the `release` environment, and has a GitHub pre-release with the `.mcpb`.
Criterion 3 is met. Criterion 5 is only partly met: Claude Code (server) was checked by hand on macOS, the plugin in part; no other client and no Windows
machine. Nothing was listed in the MCP Registry (a pre-release is not, by design). Pramaan submodule unchanged at `af37c9f`; nothing under `vendor/` is edited.
The expectations were committed first and alone (`03efe51`).

## 1. What was built

- **npm package.** Version `1.0.0-rc.1`, one bundled `dist/cli.js`, no dependencies, no install scripts, `mcpName`
  `io.github.pskaushik91/pramaan-mcp`, the one-line description of §14.9. The `--root` option now takes several folders (`--root a b`), because
  Claude Desktop expands a directory list into separate arguments (`src/config.ts`). The server's identity carries the Pramaan icon (`src/icon.ts`).
- **`server.json`** (registry schema 2025-12-11), **`mcpb/manifest.json`** (manifest 0.3; `allowed_folders` is a required directory list) and
  `scripts/make-mcpb.mjs`, **the plugin** (`plugin/`: `plugin.json`, `.mcp.json` pinned to `pramaan-mcp@1.0.0-rc.1`, `allowed_folders` user option with an empty
  default, the `compare-tables` skill, icon, README) and the **marketplace file** (unchanged).
- **Release workflow** (`.github/workflows/release.yml`): four jobs in the order of §14.8 (checks, npm publish with trusted publishing and provenance,
  MCP Registry publish, GitHub release with the `.mcpb` and its checksum), each behind the owner's approval; pre-releases go to the dist-tag `next`;
  `scripts/check-version.mjs` fails the run when any version carrier differs. Also `ci.yml` (typecheck, lint, tests in both time zones, no-network,
  engine-deps, secret scan, audit, on Linux, macOS and Windows with Node 22 and 24), `dependency-review.yml` and `dependabot.yml`. Every action is pinned to a
  commit hash.
- **README** (Appendix B plus the table "Allowed folders in each client" and "Checked by hand"), `docs/listing.md` (the text every listing reuses),
  `docs/manual-test-checklist.md`, `PRIVACY.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, issue and pull request templates, `glama.json`,
  `Dockerfile`, `.dockerignore`.
- **`examples/`** (data and Setup files for the workflows of §7.10 and §9, made by `scripts/make-examples.mjs`) and **`schemas/tools/*.output.schema.json`**
  (the output schema of every tool, `npm run schemas`).
- **Validators** (`mcpb`, `claude`, `ajv`, `yaml`) live in `tools/validators` with their own lock, so `check:engine-deps` and the published package are
  unaffected.
- **Security review** (`docs/security-review.md`): four findings fixed (§3), four risks recorded for your agreement.

## 2. Acceptance criteria and evidence

| # | Criterion | Evidence | Met |
| --- | --- | --- | --- |
| 1 | Common gates | §4 | Yes locally; CI cells below |
| 2 | Packaging suite | `tests/packaging/` (285 tests): the tarball has no `xlsx`, holds only the files of §14.1 and starts with `npx` from the tarball (`npx.test.ts`); `mcpb validate` and `mcpb pack` pass and the bundle starts (`mcpb.test.ts`); `server.json` passes the registry schema (`server-json.test.ts`); `claude plugin validate plugin` and `claude plugin validate .` pass (`plugin.test.ts`); the version-sync test passes (`versions.test.ts`) | Yes |
| 3 | The workflow publishes an `rc` under `next` with provenance after your approval | `1.0.0-rc.2`: [workflow run](https://github.com/pskaushik91/pramaan-mcp/actions/runs/48479828356), four jobs passed, each publishing job approved by the owner in the `release` environment; npm shows it under `next` with a signed provenance statement (SLSA v1); the registry job published nothing (pre-release); the GitHub pre-release holds `pramaan-mcp.mcpb` and its checksum. `1.0.0-rc.1` came first, by hand, because npm cannot link a package that does not exist yet | **Yes** |
| 4 | Security review; findings fixed or recorded | `docs/security-review.md`; `tests/security/review-{paths,writes,parsing}.test.ts` | Yes, with four risks for your agreement |
| 5 | Manual checks from the published `rc` on macOS and Windows | `docs/manual-test-checklist.md`, Record. Claude Code (server), macOS, `rc.2`: W1 to W9 pass (W1's expected file count corrected from nine to seven; W4's `_2` appears only inside one minute; W8 passes only when the folder names are given), W10 cannot be done in Claude Code. The machine had the repository on it, so it is not the clean machine asked for. Plugin: skill listed, W1, W2, W9 and the `allowed_folders` setting pass; W3 to W8 not run. Claude Desktop (`.mcpb`, macOS): installed from the release asset (checksum verified), the main comparison W2 gave the expected result; the other steps not run. VS Code (macOS): the server starts from the README's configuration and lists 9 tools and 2 prompts; the workflow was not run (Chat not signed in, and the assistant can only click in IDEs). Not checked: Cowork (including the empty-`allowed_folders` question of §14.4), Claude Desktop JSON (the assistant cannot drive the app it runs in), Cursor (not installed on the Mac), and every client on Windows | **Partly** |
| 6 | Every README command runs as written | `tests/packaging/readme.test.ts` runs each command in a clean folder with the tarball in place of the registry version (the README names `@1`, which exists only after 1.0.0) | Yes, with that substitution |

## 3. Security review findings

1. **Case-insensitive and aliased paths were refused** on macOS and Windows (safe direction, but the allowed-folders rule was unusable there). Fixed in
   `src/paths.ts`: containment is decided on real paths.
2. **`save_setup` `file_name`** accepted Windows device names (`CON`), stream names (`a:b`) and names ending in a dot or space. Fixed in
   `src/tools/save-setup.ts`.
3. **Windows, found by the CI cell:** a new file was created through a dangling link (`wx` follows it on Windows), fixed with an `lstat` check in
   `src/writes.ts`; and `ok.csv::$DATA` named the same file as `ok.csv`, now refused in `src/paths.ts`.
4. Accepted risks (details in the document): time of check to time of use; hard links; many-entry zip bombs on the discovery tools (which read in the main
   thread; `compare` runs in a worker with a heap limit and is tested); prompt injection through values.

## 4. Gates (G1 to G8), local Linux run

| Gate | Result |
| --- | --- |
| G1 `npm run typecheck`, `npm run lint` | clean |
| G2 `npm test`, both time zones | 64 files, 2613 passed, 9 skipped, 0 failed, in each of `Asia/Kolkata` and `UTC` |
| G3 conformance scenario count | unchanged (`tests/expected/conformance.json`; submodule not moved) |
| G4 `npm run check:engine-deps` | xlsx 0.20.3, exceljs 4.4.0, zod 4.6.5 match Pramaan |
| G5 `npm run test:no-network` | 40 files, 1967 passed, 3 skipped, in each time zone |
| G6 `npm audit --omit=dev` | 0 vulnerabilities |
| G7 expectations unchanged to pass | none edited; three that look wrong are listed in §5 |
| G8 `npm run scan:secrets` | clean, tracked files and all history |

Tests per suite (`TZ=UTC`; the `Asia/Kolkata` run is identical): conformance 697, differential 131, discovery 127, exports 390, formats 263, lint 73,
packaging 285, protocol 235 (6 skipped), results 153, security 205 (3 skipped), tooling 54. The skips are the same kind as before (a test that needs a
platform or a non-root user; the two new case-sensitivity and network-share cases run on macOS and Windows).

CI on GitHub at `12142fb` (all six cells green, Node 22 and 24, both time zones in each): `npm test` has 64 files and 2622 tests in every cell, and passes 2614
(8 skipped) on Linux and macOS and 2610 (12 skipped) on Windows, where the tests that need POSIX permissions or case-sensitive names are skipped. `npm run
test:no-network` has 40 files and 1970 tests: 1968 passed on Linux and macOS, 1964 on Windows. The Windows cell's first run failed two of the new
review tests (§3 items 3 and 4, both real findings, now fixed); the rerun is green. The "Dependency review" check fails only because the repository's
Dependency graph setting is off; that is a setting, not a code problem.

## 5. Deviations and expectations that look wrong

Not edited, as the rules say; each needs your word.

1. **SR-W04** says a `file_name` with another extension is a tool error. The tool appends the ending to a plain name (`my-setup` becomes
   `my-setup.pramaan.json`), as Phase 4 decided. I kept Phase 4's behaviour and tested that the rule is applied to paths, devices and bad characters.
2. **SR-P10** expects a Windows `file://host/share` root to be ignored. The Phase 1 decision (a root the client offers is the user's own) allows a UNC share
   on Windows; the test checks that behaviour on Windows. Tell me if you want the expectation to win.
3. **B.7 wording** in the Appendix against the real messages: the README quotes the messages the server gives, and `readme.test.ts` checks them.

## 6. Decisions I made (delegated)

- D1 Validators in `tools/validators` with their own lock, so the engine dependency check stays strict.
- D2 One release job per publish step, each with an owner approval, rather than one approval for the run.
- D3 The README keeps `@1` (right from 1.0.0); tests substitute the tarball. The plugin pin and the Dockerfile argument name the exact rc.
- D4 `--root` accepts several folders after one option (needed for `.mcpb`).
- D5 Security fixes limited to the findings listed in §3; the zip pre-scan hardening is proposed, not built (it changes which files are readable).
- D6 Pre-releases use dist-tag `next`; `latest` only moves at 1.0.0.

## 7. Open questions for you

1. Do you agree to the four accepted risks in `docs/security-review.md`, and do you want the zip pre-scan in a later phase?
2. Criterion 5 still needs the other clients and Windows. The GUI clients (Claude Desktop with the `.mcpb`, Cursor, VS Code, Cowork) can be driven on your Mac if you want me to try them; Windows needs a Windows machine, which I do not have. Do you want Phase 6 accepted with those marked "not checked by hand" in the README (which the specification allows), or held for them?
3. Observation from the Claude Code check: `list_files` shows no sub-folders, so asking an agent to "compare the two folders" (W8) needs the folder names. Worth a change before 1.0.0? It would be a Phase 7 or later decision.
4. `latest` on npm still points at `1.0.0-rc.1` (no provenance), because the first publish set it. I left it; it moves to `1.0.0` in Phase 7.
5. Screenshots for the README need real clients, so they wait for the checks in item 2.
