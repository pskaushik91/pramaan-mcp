# Listings (Phase 7)

Where Pramaan MCP is listed and what became of each request (SPEC §14.5, §18.4 Phase 7 criterion 4). One row for each place; a
row changes only when something happened, and says the date and the version it concerned. A test
(`tests/packaging/listings.test.ts`) checks the shape of this file against `tests/expected/packaging/listings.json`, so a
status is never vague and a live listing always has its URL. The listing text itself is in [listing.md](listing.md).

Statuses: `not started`, `submitted`, `in review`, `live`, `held`, `refused`, `not wanted`. A `held`, `refused` or `not wanted`
row says why.

## Status

| Directory | Status | Date | Version | Link or note |
|---|---|---|---|---|
| npm | live | 2026-12-10 | 1.0.0 | https://www.npmjs.com/package/pramaan-mcp (dist-tag `latest`, with provenance; `verify-release.mjs`: npm checks pass) |
| Official MCP Registry | live | 2026-12-10 | 1.0.0 | https://registry.modelcontextprotocol.io/v0/servers/io.github.pskaushik91%2Fpramaan-mcp/versions (active, latest) |
| GitHub release (.mcpb) | live | 2026-12-10 | 1.0.0 | https://github.com/pskaushik91/pramaan-mcp/releases/tag/v1.0.0 (the first attempt got an HTTP 500 from GitHub and left an empty draft, deleted; a re-run of that job created the release) |
| Claude plugin marketplace (this repository) | live | 2026-12-10 | 1.0.0 | https://github.com/pskaushik91/pramaan-mcp (the pin names 1.0.0; installing it by hand against 1.0.0 is still to do) |
| GitHub MCP Registry (and VS Code's server list) | submitted | 2026-12-10 | 1.0.0 | Email to partnerships@github.com sent by the owner, and a comment in https://github.com/github/github-mcp-server/discussions/1257#discussioncomment-20283273 ; look again in two weeks (2026-12-24), then record `held` if nothing came |
| Glama | live | 2026-12-10 | 1.0.0 | https://glama.ai/mcp/servers/pskaushik91/pramaan-mcp (owner already the verified author; Glama build and release 0.1.0 made from `pramaan-mcp@1.0.0`; tool grades in: average tool quality 3.8 of 5 over nine tools, every tool rated A, discovery 83%) |
| PulseMCP | held | 2026-12-10 | 1.0.0 | Not listed yet; its banner says new submissions are paused. It pulls from the official registry, so look again later (2026-12-24) |
| mcp.so | submitted | 2026-12-10 | 1.0.0 | Free route found: its submit form is paid-only (US$69, nothing paid), but the site's source repo takes free submissions as GitHub issues. Issue https://github.com/chatmcp/mcpso/issues/9414 ("Submit MCP Server: Pramaan", text from `docs/listing.md`), posted by the owner's account; the queue is long (about 4,450 open) so there is no date promised. Look again 2026-12-24 |
| Smithery | not wanted | 2026-12-10 | 1.0.0 | Smithery stopped taking publishes: its accounts, API keys and CLI ended on 2026-10-31 and it is now a curated directory (part of Arcade); a search finds no Pramaan |
| Cursor Directory | not wanted | 2026-12-10 | 1.0.0 | cursor.directory now redirects to Grok Build Directory, which needs a GitHub sign-in and an account; the owner chose to skip it. Cursor users install from npm |
| awesome-mcp-servers | submitted | 2026-12-10 | 1.0.0 | Pull request https://github.com/punkpeye/awesome-mcp-servers/pull/22461 (one line under Data Science Tools); the Check Glama Link bot passed, now waits for a maintainer |
| Docker MCP Catalog | not started | - | - | Optional; left for after the other listings (2026-12-10) |
| Link from Pramaan's site and README | live | 2026-12-10 | 1.0.0 | Merged: https://github.com/pskaushik91/pramaan/pull/21 (text in `docs/pramaan-link.md`) |

## How each is done

Read from each directory's own page on 2026-12-10, which is when these steps were written; rules change often (SPEC §14.5), so
read the directory's page again before sending anything. "Owner" means a step that needs the owner's sign-in or yes
(SPEC §14.7): the agent never types a password, token or code, and the owner confirms each submission before it is sent.

### npm

- **What it needs:** the tag `v1.0.0` on the merged release commit, and the owner's approval of the `release` environment's jobs.
- **Who does it:** the release workflow (trusted publishing, with provenance), after the owner approves; the tag is pushed from the owner's Mac (the cloud sandbox cannot push tags).
- **The text submitted:** none; the package's `description` and README are the page.
- **Check:** `node scripts/verify-release.mjs 1.0.0` (the `npm-*` checks).

### Official MCP Registry

- **What it needs:** the npm package `pramaan-mcp@1.0.0` (the registry checks `mcpName`), and `server.json` at 1.0.0.
- **Who does it:** the same workflow run (`mcp-publisher login github-oidc`, then `publish`), after the owner's approval.
- **The text submitted:** `server.json` (title Pramaan; description is the one line of [listing.md](listing.md)).
- **Check:** `node scripts/verify-release.mjs 1.0.0` (the `registry-entry` check): active, latest, version 1.0.0.

### GitHub release (.mcpb)

- **What it needs:** the registry job to have passed.
- **Who does it:** the same workflow run; the owner approves.
- **The text submitted:** the `CHANGELOG.md` entry of 1.0.0 as notes; the `.mcpb` and its SHA-256 as assets.
- **Check:** `node scripts/verify-release.mjs 1.0.0` (the `github-release` check), then open the `.mcpb` in Claude Desktop (Phase 7 criterion 2, by hand).

### Claude plugin marketplace (this repository)

- **What it needs:** the release pull request, which moves the pin in `plugin/.mcp.json` to `pramaan-mcp@1.0.0` (after `1.0.0` exists on npm, or a plugin install fails).
- **Who does it:** the agent, in the release pull request; the owner merges.
- **The text submitted:** none (the plugin and marketplace files).
- **Check:** `/plugin marketplace add pskaushik91/pramaan-mcp` and `/plugin install pramaan@pramaan-mcp` in Claude Code, by hand.

### GitHub MCP Registry (and VS Code's server list)

- **What it needs:** the official MCP Registry entry at 1.0.0. github.com/mcp is curated by hand; once a server is onboarded, new versions sync from the registry. VS Code's server list is fed from it, so there is no separate step.
- **Who does it:** the owner decided on 2026-12-10 to ask both ways, the email and the post in the discussion, after the registry entry exists, with the texts shown to them first. The owner sends the email from an address of their own; the discussion post is made from their account or, when they say so, mine. GitHub's blog post of 2025 says to email partnerships@github.com; a GitHub maintainer on 2026-05-19 called onboarding "still a manual curation process", and other maintainers post their requests in the discussion at <https://github.com/github/github-mcp-server/discussions/1257>. The agent drafts the text; the owner chooses the channel and sends it.
- **The text submitted:**

  > Please include `io.github.pskaushik91/pramaan-mcp` in the GitHub MCP Registry. It is published in the official MCP Registry at version 1.0.0 (npm package `pramaan-mcp`, with provenance). Pramaan is a local stdio server that compares a Reference table with a Comparison table on a key, for Excel, CSV and JSON files. Repository: https://github.com/pskaushik91/pramaan-mcp (MIT).

- **Expected wait:** none is published. Record `submitted` with the date; look again in two weeks, then record `held` if nothing came.

### Glama

- **What it needs:** a public repository with a licence and README (all there), `glama.json` naming the maintainer (there), and the `Dockerfile` that installs the released package (there; its version argument names 1.0.0 after the release pull request).
- **Who does it:** Glama finds public repositories itself, so the listing may exist already at <https://glama.ai/mcp/servers>. The owner signs in with GitHub and claims it. In the claimed listing's admin page the build step is `npm install -g pramaan-mcp@1.0.0` and the start command is `pramaan-mcp --root /tmp` (Glama runs a local stdio server and reads its tools; the server reads nothing until a folder is allowed, and `/tmp` is only for introspection).
- **The text submitted:** none beyond the repository files; the admin page's fields use the one line and short description of [listing.md](listing.md).
- **Afterwards (criterion 5):** open the listing's score page, read each tool's score, and improve any tool description scored low in a patch release (description changes are not result changes, SPEC §14.8).

### PulseMCP

- **What it needs:** the official MCP Registry entry.
- **Who does it:** nobody; PulseMCP pulls from the registry.
- **The text submitted:** none.
- **Check:** search <https://www.pulsemcp.com> for "Pramaan" a few days after the registry entry; record `live` with the URL, or `held`.

### mcp.so

- **What it needs:** the GitHub link and the listing text.
- **Who does it:** the owner confirms the submission. The submit page at mcp.so/submit offers only a paid listing (US$69, immediate, no review); the free route is a GitHub issue titled `Submit MCP Server: <name> (<owner>/<repo>)` on `chatmcp/mcpso`, which the agent posts from the owner's signed-in GitHub in the built-in browser after the owner has seen the text.
- **The text submitted:** an issue with Name, In Short (the one line), Description (the short description of [listing.md](listing.md)), Repo, Package, MCP Registry name, License, Install (`npx -y pramaan-mcp@1 --root <folder>`), Transport, Tools (the nine), Tags and Clients.
- **Check:** search <https://mcp.so/servers> for Pramaan on 2026-12-24; record `live` with the URL, or leave `submitted`.

### Smithery

- **What it needs:** the `.mcpb` bundle of the release (Smithery publishes local stdio servers as an `.mcpb`, per its publishing page read on 2026-12-10; the other path, a public HTTPS URL, would need a hosted server, which SPEC §17 puts out of scope).
- **Who does it:** the owner signs in to Smithery and publishes: in the dashboard at smithery.ai/new, or `smithery mcp publish ./pramaan-mcp.mcpb -n pskaushik91/pramaan-mcp` after `smithery login`.
- **The text submitted:** the bundle's manifest and the short description of [listing.md](listing.md).

### Cursor Directory

- **What it needs:** the listing text, icon and repository link.
- **Who does it:** the owner. cursor.directory closes its pages to automated readers, so the agent cannot read its current form; the owner opens its Submit page and sends the fields of [listing.md](listing.md).
- **The text submitted:** name, one line, short description, categories (data, testing, productivity), the install snippet for Cursor from the README, and the repository link.

### awesome-mcp-servers

- **What it needs:** the Glama listing first: the repository's CONTRIBUTING.md (read on 2026-12-10) says a pull request must backlink to the server's Glama listing, by a badge in the server's README, and that this is checked before merging.
- **Who does it:** the agent prepares both in one go: the README badge (in the release or a later patch pull request), and a pull request from a fork of `punkpeye/awesome-mcp-servers` after the owner agrees. The owner can ask for it to be opened from their account.
- **The text submitted:** one line, in the section **Data Science Tools**, in alphabetical order:

  ```text
  - [pskaushik91/pramaan-mcp](https://github.com/pskaushik91/pramaan-mcp) [![pskaushik91/pramaan-mcp MCP server](https://glama.ai/mcp/servers/pskaushik91/pramaan-mcp/badges/score.svg)](https://glama.ai/mcp/servers/pskaushik91/pramaan-mcp) 📇 🏠 🍎 🪟 🐧 - Compare a Reference table with a Comparison table on a key (Excel, CSV, JSON): verdict, mismatches and Excel or JSON exports, with the tested rules of Pramaan.
  ```

  (The Glama URL is a guess from the pattern other entries use; it is replaced by the real one after the listing exists.)

### Docker MCP Catalog

- **What it needs:** a pull request to `docker/mcp-registry` with a `server.yaml` folder (local servers are built from a Dockerfile in the source repository; ours installs from npm, so the file may need to move to the repository root or be rewritten). Docker reviews every pull request and the licence must be permissive (MIT is).
- **Who does it:** only if the owner wants it (SPEC §14.5). Not part of the 1.0.0 listings (decided 2026-12-10); look again after the other listings are live.
- **The text submitted:** a `server.yaml` generated with Docker's wizard, from the same text.

### Link from Pramaan's site and README

- **What it needs:** the repository of Pramaan (`pskaushik91/Pramaan`) and a pull request to it. This session can read it and cannot write to it.
- **Who does it:** the owner opens the pull request from the text and patch of [pramaan-link.md](pramaan-link.md), or gives the agent write access to Pramaan.
- **The text submitted:** see [pramaan-link.md](pramaan-link.md).
