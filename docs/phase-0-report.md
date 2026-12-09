# Phase 0 report: repositories, licence and conformance harness

Status: ready for the owner's review (SPEC §18.1 step 5). Phase 1 does not start until the owner accepts this report.
Branch `claude/project-thread-ciwa7j`, pull request #1. Pramaan submodule at `af37c9f`.

## 1. What was built

- **Repository set-up.** `package.json` (name `pramaan-mcp`, `bin`, `engines.node >=22`, MIT), a Node-only `tsconfig.json`
  (no DOM lib), `CLAUDE.md`, `CHANGELOG.md`, README build notes, `.gitattributes`, and a skeleton `plugin/` folder with
  `.claude-plugin/marketplace.json` at the root.
- **ESLint rules.** Only the modules of SPEC §2.2 may be imported from `vendor/pramaan` (one regular expression, so a
  path under an allowed folder is not allowed by accident). No `fetch`, `WebSocket`, `XMLHttpRequest`, `http`, `https`,
  `http2`, `net`, `tls`, `dgram` or `dns` in `src/`, including dynamic `import()` and `require()`; computed dynamic
  imports are refused so the rules cannot be bypassed.
- **CI matrix** (`.github/workflows/ci.yml`): macOS, Windows, Linux × Node 22 and 24; each cell runs typecheck, lint,
  `check:engine-deps`, build, `npm test` (which runs every suite under `TZ=Asia/Kolkata` and then `TZ=UTC`),
  `npm run test:no-network` and `npm run scan:secrets`. Line-ending conversion is switched off before checkout because
  Pramaan's test data holds CR, LF and CRLF files.
- **`check:engine-deps`**: SheetJS, ExcelJS and Zod versions in `package-lock.json` must equal those in
  `vendor/pramaan/package-lock.json`, including nested copies; SheetJS must resolve to `cdn.sheetjs.com`.
- **Secret scan** (`scripts/secret-scan.mjs`): patterns for cloud, GitHub, npm and API keys, private keys, tokens,
  passwords and sensitive file names, over tracked files and every commit of all branches. Findings never print the secret.
- **Bundled stdio skeleton.** `dist/cli.js` (esbuild, one file, every library bundled, `THIRD_PARTY_LICENSES` written
  from the bundled packages). `npm pack` strips `devDependencies` from the published `package.json` (`scripts/pack-manifest.mjs`
  runs in `prepack`/`postpack`), so the tarball has no dependencies and no `xlsx` anywhere.
- **Engine conformance and Step-by-step path suites** (`tests/conformance/`), through the server's own path in `src/run.ts`:
  the engine's `startRun` + `finishRun`, and Pramaan's reader (`loadSide`) followed by `validateSetup`, `prepare`,
  `duplicateCounts` and `finishRun`. Pramaan's own projections and failure checks are reused (`resultsShape`,
  `expectedResultsShape`, `summaryShape`, `expectFailures`), and the expectations are Pramaan's `test-data/expected/`.
- **No-network run**: the conformance suite with `http`, `https`, `http2`, `net`, `tls`, `dgram`, `dns` and `fetch`
  replaced by functions that throw; a guard test proves the replacement is in place.
- **`src/paths.ts`**: file names found after Unicode NFC normalisation (needed by scenario UI-25 on Linux; see §4).

## 2. Acceptance criteria and evidence

| # | Criterion | Evidence |
|---|---|---|
| 1 | G1 to G5 and G8 | G1: `npm run typecheck` and `npm run lint` clean on all six CI cells. G2: see §3. G3: `tests/conformance/engine.test.ts` (181 tests) and `coverage.test.ts`. G4: `check:engine-deps` passes on all cells; `tests/packaging/npx.test.ts` "has no xlsx dependency of any kind". G5: `npm run test:no-network`, 528 tests per time zone. G8: this report. |
| 2 | Starts over stdio with `npx` from a local `npm pack` tarball, answers the protocol under the oldest and newest supported revisions, lists zero tools, exits cleanly when stdin closes | `tests/packaging/npx.test.ts` "npx from the tarball" (`npx --yes --package <tgz> pramaan-mcp`: initialize 2025-11-25, `tools/list` empty, exit code 0 on stdin close). `tests/protocol/stdio.test.ts`: `initialize` for 2024-11-05, 2025-03-26, 2025-06-18 and 2025-11-25, and `server/discover` for 2026-07-28; each lists zero tools and exits 0 when stdin closes. |
| 3 | All Pramaan scenarios identical through `startRun` and the step-by-step path | `tests/conformance/step-by-step.test.ts`: 170 runs, each with an "identical results" test and a "meets Pramaan's expectation" test (340 tests), all passing. |
| 4 | An import outside the allowed modules fails lint, and a test proves it | `tests/lint/rules.test.ts` (60 tests): 25 import cases in `tests/expected/lint.json` for `src/` and `tests/`, four import forms (dynamic, re-export, named re-export, type-only), 16 forbidden and 6 allowed module specifiers for the network rule, eight network code forms, and one check that `tests/` is not restricted. |
| 5 | Secret scan of `pramaan-mcp` is clean | `npm run scan:secrets`: "clean (tracked files and the whole git history)" on all six cells; `tests/tooling/secret-scan.test.ts` proves it finds ten kinds of planted secret, a secret removed in a later commit, and sensitive file names. |
| 6 | Report records SDK, revisions, and where instructions go in 2026-07-28 | §5 below. |
| 7 | With the owner: the portal's **Validate** on a skeleton `plugin/` folder | Done 2026-12-09 in the built-in browser, signed in as the owner, on branch `claude/project-thread-ciwa7j` at `1d12052`, path `plugin`, via Submit new > Plugin bundle > Source > Validate (nothing was submitted; I did not press Next). Result: **1 blocking, 1 will be refused, 2 warnings, 2 notes; 6 of 7 checks passed.** The blocker is that the directory takes local MCP servers only from Verified organizations. **Owner ruling (2026-12-09): the owner will not verify an organization (personal account), so Anthropic's directory listing is out of scope.** The submodule was not mentioned in any finding. Details and the plan in §6, item 1. |

## 3. Test counts

Local, `TZ=UTC` (the same total under `TZ=Asia/Kolkata`):

| Suite | Tests |
|---|---|
| Engine conformance (`conformance/engine.test.ts`) | 181 (170 runs, 6 validation assertions, 3 duplicate pop-up assertions, 2 count checks) |
| Step-by-step path (`conformance/step-by-step.test.ts`) | 340 |
| Scenario coverage (`conformance/coverage.test.ts`) | 4 |
| File names (`conformance/file-names.test.ts`) | 2 |
| Protocol (`protocol/stdio.test.ts`) | 10 |
| Packaging (`packaging/npx.test.ts`, `packaging/build.test.ts`) | 5 |
| Lint rules (`lint/rules.test.ts`) | 60 |
| `check:engine-deps` (`tooling/check-engine-deps.test.ts`) | 9 |
| Secret scan (`tooling/secret-scan.test.ts`) | 27 |
| CI and scripts (`tooling/ci-and-scripts.test.ts`) | 15 |
| **Total `npm test`** | **653** |
| `npm run test:no-network` (conformance + guard) | 528 |

CI, pull request #1 (every cell runs `npm test` twice, under `TZ=Asia/Kolkata` and `TZ=UTC`, then `test:no-network` twice):

| CI system | Node 22 | Node 24 |
|---|---|---|
| Linux (ubuntu-latest) | 653 + 653, 528 + 528 passed | 653 + 653, 528 + 528 passed |
| macOS (macos-latest) | 653 + 653, 528 + 528 passed | 653 + 653, 528 + 528 passed |
| Windows (windows-latest) | 653 + 653, 528 + 528 passed | 653 + 653, 528 + 528 passed |

## 4. Deviations from SPEC.md and why

1. **Which scenarios the conformance suites cover (G3).** Pramaan's `test-data/expected/` holds 174 scenario files with
   170 runs. 158 scenarios have at least one run (112 `full`, 11 `summary`, 6 `blocked`, 41 `sameResultsAs`); all
   170 runs pass through the server's path, plus the six validation assertions and three duplicate pop-up assertions. The
   other 16 scenarios (LB-01 to LB-06, RF-14, UI-01, UI-03, UI-08, UI-10, UI-14, UI-15, UI-20, UI-23, UI-24) have no run;
   their assertions are of kinds that only the web app's screens, folder layer and export can check (`behaviour`,
   `liveKeyCheck`, `folderListing`, `message`, `sideLabels`, `filterLines`, `exportFileName`, `exportSheets`,
   `sourceFilesUnchanged`) or sheet and header listing (`workbookSheets`, `headers`), which this server will do in
   Phase 1 (`describe_sheet`). `tests/conformance/coverage.test.ts` pins these numbers and the assertion kinds. I read
   "all Pramaan scenarios must pass (174)" this way; if you meant otherwise, say so.
2. **Pramaan's `expectRun` is not called directly.** It runs Pramaan's own `runFull`, which would bypass the server's
   path. `tests/support/conformance.ts` has the same comparison with the run injected, built from Pramaan's exported
   projections and checks.
3. **Test expectations amended during the build** (commit `8d1da08`, kept separate; no comparison result changed, so G7
   holds; raised here as SPEC §18.1 requires):
   - the `npx` test ran the tarball by bare path, which `npx` treated as a command; it now uses `--package <tgz> pramaan-mcp`;
   - the protocol test expected `-32602` for a request without the envelope straight after `server/discover`; the SDK
     reads such a request as 2025-era until a connection has opened with the envelope. The test now first opens with the
     envelope, and a case for an unsupported revision (`-32022`) was added;
   - the lint expectations named `no-restricted-imports` for dynamic `import()`, which ESLint's rule does not see; the
     rule id is now `no-restricted-syntax` (same outcome: rejected), and computed dynamic imports are rejected as well.
4. **A build race found by CI, and fixed** (commits `dd3445a` and `3baa9b9`). `ubuntu-latest, Node 22` failed twice in the
   protocol test "lists zero tools": `npm pack` in the packaging suite runs the build (`prepack`) while the protocol suite,
   in another test worker, starts the server from the same `dist/cli.js`; the server read a half-written file and died with
   `SyntaxError: Unexpected end of input`. The first failure showed only a missing reply, so the test client now reports
   the process state on a timeout; the second failure showed the cause. `scripts/build.mjs` now writes only when the output
   changed and renames a finished temporary file into place; `tests/packaging/build.test.ts` failed before the fix. All
   six cells passed on the fixed commit (an earlier green run of the same code was luck of timing, not proof).
5. **`devDependencies` and the published manifest.** The repository's `package.json` lists the bundled libraries as
   `devDependencies` (needed to build). The `prepack` hook removes them while `npm pack` and `npm publish` run, so the
   published `package.json` has no dependencies and no `xlsx` (SPEC §14.1); `postpack` restores the file. The hook
   changes the file for a moment, so an interrupted pack is repaired by the next one.
6. **Server instructions** are the text of Appendix A.1 already, although it names tools that do not exist until later
   phases; a test compares them with `SPEC.md`.
7. **The SDK announces `tools.listChanged: true`** with zero tools. Harmless; Phase 1 decides whether to keep it.
8. **Tests may import Pramaan's test helpers** (`tests/engine/*`, `tests/export/read-export.ts`,
   `scripts/test-data/*`), as SPEC §13 requires; `src/` may import only the §2.2 list.

## 5. Decisions made

- **SDK: `@modelcontextprotocol/server` 2.5.0** (the split v2 package, Apache-2.0), not `@modelcontextprotocol/sdk` 1.32.2
  (MIT). v1's latest protocol revision is 2025-11-25; v2 implements 2026-07-28 and serves both eras from one factory
  (`serveStdio` pins a 2025-era or a 2026-era server to each connection by the opening message). v2 depends on Zod
  `^4.2.0`, which dedupes with Pramaan's pinned 4.6.5; the licence text ships in `THIRD_PARTY_LICENSES`. For Phase 1's
  protocol tests there is a matching `@modelcontextprotocol/client` 2.5.0.
- **Protocol revisions supported:** 2026-07-28 (via `server/discover` and the per-request `_meta` envelope) and, through
  `initialize`, 2025-11-25, 2025-06-18, 2025-03-26 and 2024-11-05 (all four tested). The SDK also lists 2024-10-07; not
  tested and not promised.
- **Where server instructions go.** Revisions up to 2025-11-25: `instructions` in the `initialize` result. **2026-07-28:
  `instructions` in the `server/discover` result** (the revision has no `initialize`). Server identity moves to each
  result's `_meta["io.modelcontextprotocol/serverInfo"]` (confirmed on `tools/list`, which carries it), and
  `server/discover` also lists `supportedVersions` and `capabilities`. Both are tested against Appendix A.1.
- **Envelope.** Every 2026-07-28 request must carry `io.modelcontextprotocol/protocolVersion` and
  `io.modelcontextprotocol/clientCapabilities` in `_meta`; a missing field is `-32602`, an unsupported revision is
  `-32022` with `supported` and `requested` in `data`. All results carry `resultType: "complete"`.
- **Tooling:** esbuild 0.28 for the bundle (no extra build framework), Vitest 5, TypeScript 6.0 and ESLint 10 (the
  versions Pramaan uses), `cross-env` for `TZ`.
- **Phase 0 reads the 2026-07-28 changelog** (modelcontextprotocol.io/specification/2026-07-28/changelog). Changes that
  matter to SPEC.md, none blocking: `ping` and `logging/setLevel` are removed; `tools/list` and `server/discover`
  results carry `ttlMs` and `cacheScope`, and tools should come in a deterministic order; `structuredContent` may be any
  JSON value; elicitation and sampling become the multi round-trip pattern (the server uses neither, MR3); roots,
  sampling and logging are deprecated, as SPEC §7.11 already says. Suggested SPEC edits, which I have not made: name
  `@modelcontextprotocol/server` 2.5.0 in §14.1 and state the instructions location in §7.11; add deterministic tool
  order to §7 or Appendix A.

## 6. Open questions and risks for the owner

1. **Portal Validate: the plugin cannot go in Anthropic's directory while it runs a local server, so the owner ruled the listing out of scope.** Findings, in the portal's words
   and order:
   - **Blocking: "Local MCP servers accepted only from Verified organizations"** (`.mcp.json`, `mcpServers.pramaan`). The
     directory takes MCP servers that run on the user's computer only from Verified organizations, and the owner's
     organization is not one. The portal's fix is to remove every local server, or use a server at a public URL.
     That would remove the plugin's whole purpose (SPEC §14.4: a local stdio server run with `npx`).
   - **Will be refused: "Runs a pinned npx or uvx package"**, which the portal ties to the blocking finding ("act on that
     one, then validate again"). **Warning: "No lockfile for a pinned npx or uvx launch".** So the "expected hold for the
     pinned `npx` package" in SPEC §14.4 is, today, a refusal that follows from the first finding; whether a Verified
     organization would turn it into a hold is not shown.
   - **Warning: no icon** (`.claude-plugin/icon.png`, a square PNG of 512 to 2048 px, under 2 MB; it may become the listing
     icon only the first time the plugin is saved or submitted). Phase 6 makes it from the Pramaan favicon.
   - **Note: the `env` name `PRAMAAN_MCP_ROOTS` is outside the directory's list.** The portal wants a user's option passed
     as `CLAUDE_PLUGIN_OPTION_<NAME>: "${user_config.<name>}"` and read under that name by the server. For our option that
     is `CLAUDE_PLUGIN_OPTION_ALLOWED_FOLDERS`; the server would need to read it as a fourth source of allowed folders in
     Phase 1 (SPEC §11.1, §12, §14.4).
   - **Note: a local server does not run on claude.ai** (Claude Code and Cowork only), as SPEC §14.4 already says.
   - **The `vendor/pramaan` submodule:** no finding mentions it. The check was run on the `plugin` folder of a branch, so
     this says the submodule did not trouble that check, not that a whole-repository check was run.
   **Ruling and plan.** The owner will not verify an organization, so Anthropic's directory listing is **out of scope**, not
   blocked. Channels: npm, the official MCP Registry, the `.mcpb` bundle for Claude Desktop, and this repository as its own
   plugin marketplace (`/plugin marketplace add pskaushik91/pramaan-mcp`, which does not need the directory). `plugin/` and
   `.claude-plugin/marketplace.json` stay as built. The directory-only rules (no unpinned launcher, the `release` branch, the
   `CLAUDE_PLUGIN_OPTION_*` environment name, the icon, the 256 KiB file limit) are no longer binding; I keep the exact
   version pin in `.mcp.json` and `PRAMAAN_MCP_ROOTS` as built, because both still work and nothing in Phase 1 has to read
   `CLAUDE_PLUGIN_OPTION_ALLOWED_FOLDERS`. Whether Cowork and Claude Code load a marketplace plugin with a local server and an
   empty folder setting is still checked in Phase 6.
   **Proposed changes to `SPEC.md`, not made** (the owner is asked first): §14.4 (the plugin is for the repository's own
   marketplace; drop the directory rules paragraph and the `release` branch and publishing-setting paragraph); §14.5 (remove
   the Anthropic directory row); §14.7 (drop the paid Claude plan and the Validate step from the accounts and money lines);
   §14.8 step 6 (no `release` branch); ruling MD3; Appendix B.2 (the plugin installs from the marketplace only); Phase 0
   criterion 7 (record the outcome above); Phase 6 criterion 4 (the portal's Validate) and Phase 7 item 2 (the directory
   submission) removed; §14.9 "directory reviewers" reworded to "people trying the server".

2. **`npm audit`** reports a high-severity Zod advisory (GHSA-mrhx-c7xc-m3w5, memory exhaustion validating oversized
   collections; fixed in 4.6.6) and, through ExcelJS 4.4.0, advisories in `unzipper` (zip slip, high), `glob` and `uuid`.
   `check:engine-deps` requires this repository to stay on Pramaan's pinned versions (Zod 4.6.5, ExcelJS 4.4.0), so the
   fix is a Pramaan change followed by moving the submodule. ExcelJS only writes exports here (Phase 4), not reads, but
   Pramaan's lock will need the bump either way. I have not touched Pramaan.
3. **npm name** `pramaan-mcp` is still free (checked 2026-12-09, as SPEC §14.1 asks before Phase 0 ends).
4. **Node version Claude Desktop bundles** is checked at packaging time (Phase 6), not now.
5. **Environment change:** to install SheetJS from `cdn.sheetjs.com` in this cloud session, I added that one host to
   the network allowlist of your Default cloud environment (you approved the prompt).
