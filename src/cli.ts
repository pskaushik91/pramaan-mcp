/**
 * The `pramaan-mcp` command: serves MCP over stdio. Nothing but MCP messages goes to stdout; diagnostics go to
 * stderr and never include values, headers or file contents (SPEC §11.3).
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server';

serveStdio(() => createServer(), {
  onerror: (error) => {
    process.stderr.write(`pramaan-mcp: ${error.name}\n`);
  },
});
