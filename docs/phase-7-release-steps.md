# Phase 7: the steps to 1.0.0, in order

Each step says who does it. A step marked **owner** needs the owner's sign-in, approval or yes (SPEC §14.7); the agent never
types a password, token or code. Record the outcome of each listing in [listings.md](listings.md) with the date and version.

## 0. Gate: the release candidate is good enough (MD2)

`1.0.0` follows "when the owner is satisfied" (SPEC §14.8). The owner decides, from the client checks of
[manual-test-checklist.md](manual-test-checklist.md) (Phase 6, criterion 5) and the open questions of the Phase 6 report. Nothing
below starts before that yes. In particular, the Cowork question of SPEC §14.4 (does Cowork load the plugin with an empty
`allowed_folders`?) changes `plugin/` files, so it is answered before the release pull request.

## 1. The release pull request (agent)

Like `Release 1.0.0-rc.2 (#13)`: raise the version to `1.0.0` in `package.json`, `package-lock.json`, `server.json` (two places),
`mcpb/manifest.json`, `plugin/.claude-plugin/plugin.json`, the pin in `plugin/.mcp.json` and the `Dockerfile` argument; add
`## 1.0.0` to `CHANGELOG.md` (what the release candidates held, no code change since `rc.2` unless the client checks found
one); remove the release-candidate wording of the README (the **Status** line, the `pramaan-mcp@next` advice) and of
`docs/manual-test-checklist.md`; move `tests/expected/packaging/manifests.json`'s version pattern to `^1\.0\.0$` and the
README test's release-candidate expectations to the released wording (these are the changes Phase 6's notes announce; they are
listed in the pull request). `node scripts/check-version.mjs v1.0.0` passes; CI is green on all six cells.

## 2. Merge, tag, approve (owner)

1. Merge the release pull request.
2. Fast-forward the Mac folder and push the tag from it: `git checkout main && git merge --ff-only origin/main && git tag v1.0.0 && git push origin v1.0.0` (the cloud sandbox cannot push tags).
3. In GitHub, **Actions → Release → the run**: approve the `release` environment for each of the three publishing jobs (npm, registry, release).
4. `node scripts/verify-release.mjs 1.0.0` (set `GITHUB_TOKEN` if GitHub's rate limit answers 403). All seven checks must pass: this is the evidence of criterion 3 (npm provenance, registry entry at 1.0.0) and part of criterion 2.

## 3. By-hand checks of criterion 2 (owner, on clean machines)

Record each in [manual-test-checklist.md](manual-test-checklist.md) with date and machine; the README's "Checked by hand" table follows.

- `npx -y pramaan-mcp@1 --help` on clean macOS, Windows and Linux machines (Node 22 or later).
- The `.mcpb` from the GitHub release installs in Claude Desktop, with two allowed folders.
- `/plugin marketplace add pskaushik91/pramaan-mcp` and `/plugin install pramaan@pramaan-mcp` in Claude Code.

## 4. Listings (docs/listings.md says how)

In this order, because each needs the one before:

1. **GitHub MCP Registry / VS Code** (owner sends the request; the agent drafts it).
2. **Glama** (owner claims the listing; the agent checks the score page and improves any low-scored tool description in a patch release, criterion 5).
3. **PulseMCP** (check only), **mcp.so**, **Smithery**, **Cursor Directory** (owner confirms each submission), **awesome-mcp-servers** (after Glama), **Docker MCP Catalog** (only if the owner wants it).
4. **Pramaan's link** ([pramaan-link.md](pramaan-link.md)): a pull request to Pramaan; criterion 6 is its merge.
5. **After listing:** turn on GitHub private vulnerability reporting (**owner**, repository **Settings → Advanced Security**; the sandbox cannot reach that settings page), and add each live listing's URL to the README under `## Listings`.
