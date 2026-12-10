# The Pramaan pull request: a link to Pramaan MCP (ruling MR5, Phase 7 step 4)

This file is the whole change for a pull request to `pskaushik91/Pramaan`. This session can read Pramaan and cannot write to it,
so the owner opens the pull request (or gives the agent write access to Pramaan, which is then a pull request like any other).
Open it **after** `1.0.0` is on npm and in the MCP Registry, because it points users to `npx pramaan-mcp@1`.

It touches three places, because Pramaan's README says what to update after a change to what the app offers (the static text
of `index.html`, and the `<lastmod>` date of `public/sitemap.xml`). It changes nothing the app does, so it needs no Pramaan test
change and no phase; the e2e smoke test reads `index.html`'s page title only. Pramaan's own checks (`npm run typecheck`, `lint`,
`test`) are run before it is sent.

## 1. `README.md`: a section after "What the app reads and writes"

```markdown
## Use Pramaan from an AI agent

[Pramaan MCP](https://github.com/pskaushik91/pramaan-mcp) is a local Model Context Protocol server that runs this app's
comparison engine for AI agents: Claude Code, Claude Desktop, Cursor, VS Code and other MCP clients. The agent compares a
Reference with a Comparison table (Excel, CSV or JSON) on a key and gets a verdict, the mismatches and an Excel or JSON
export, with the same rules as the app. It runs on your computer and makes no network requests. Start with
`npx -y pramaan-mcp@1`; the repository's README has the set-up for each client.

The engine stays in this repository: a change to a comparison rule is made here first, and Pramaan MCP moves to the new
engine commit.
```

## 2. `index.html`: one paragraph before the `noscript` line

```html
        <p>
          AI agents can use the same comparison through
          <a href="https://github.com/pskaushik91/pramaan-mcp">Pramaan MCP</a>, a local server for Claude, Cursor, VS Code
          and other MCP clients. It reads Excel, CSV and JSON and sends nothing over the network.
        </p>
```

(The static text is replaced by the app when it starts, so the visible app is unchanged.)

## 3. `public/sitemap.xml`

`<lastmod>` moves to the date of the pull request.

## Pull request title and body

Title: `Link to Pramaan MCP (ruling MR5)`

Body: "Adds a short README section and a sentence in the page text that point to Pramaan MCP, the local MCP server that runs
this engine for AI agents (published as `pramaan-mcp` 1.0.0). No app code changes. Ruling MR5 of the Pramaan MCP
specification."

## Optional, not part of this pull request

A link inside the app (for example next to **About Pramaan**) would change the user interface, so it would need Pramaan's SPEC,
its UI tests and the owner's decision. It is not proposed here.
