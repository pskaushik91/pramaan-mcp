`server.schema.json` is the MCP Registry's published `server.json` schema, fetched on 2026-12-09 from
<https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json> (the version named in `server.json`'s `$schema`).
The Packaging suite validates `server.json` against this copy, so the test needs no network. Fetch it again when `server.json`
moves to a newer schema.
