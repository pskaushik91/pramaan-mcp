/**
 * The `pramaan-mcp` command: serves MCP over stdio. Nothing but MCP messages goes to stdout; diagnostics go to
 * stderr and never include values, headers or file contents (SPEC §11.3).
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { ConfigError, parseConfig } from './config';
import { createServer } from './server';

let config;
try {
  config = parseConfig(process.argv.slice(2), process.env);
} catch (error) {
  if (error instanceof ConfigError) {
    process.stderr.write(`pramaan-mcp: ${error.message}\n`);
    process.exit(2);
  }
  throw error;
}

serveStdio(() => createServer({ config }), {
  onerror: (error) => {
    process.stderr.write(`pramaan-mcp: ${error.name}\n`);
  },
});
