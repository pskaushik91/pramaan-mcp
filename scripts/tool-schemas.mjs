// The JSON Schema of each tool's output (SPEC §14.9): the `outputSchema` the built server itself lists in `tools/list`, with an
// `$id` and a title added, so a schema cannot drift from the server. Used by scripts/make-schemas.ts (`npm run schemas`) and by the
// Packaging suite, which compares the files in schemas/tools/ with what a fresh server lists.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://github.com/pskaushik91/pramaan-mcp/schemas/tools/';

/** Asks the built server (dist/cli.js) for its tool list over stdio, as an MCP client does. */
export function listTools(cli = path.join(root, 'dist', 'cli.js')) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_PROJECT_DIR: '', PRAMAAN_MCP_ROOTS: '' } });
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      for (const line of buffer.split('\n').slice(0, -1)) {
        const message = JSON.parse(line);
        if (message.id === 2) {
          child.stdin.end();
          if (message.error) reject(new Error(`tools/list failed: ${JSON.stringify(message.error)}`));
          else resolve(message.result.tools);
        }
      }
      buffer = buffer.slice(buffer.lastIndexOf('\n') + 1);
    });
    child.once('error', reject);
    const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'pramaan-mcp-schemas', version: '0' } } });
    send({ method: 'notifications/initialized' });
    send({ id: 2, method: 'tools/list', params: {} });
  });
}

/** File name (in `schemas/tools/`) → the text of the schema, for every tool, in the order of the tool list. */
export async function toolOutputSchemas(cli) {
  const result = {};
  for (const tool of await listTools(cli)) {
    if (tool.outputSchema === undefined) throw new Error(`${tool.name} lists no outputSchema`);
    const { $schema, ...schema } = tool.outputSchema;
    result[`${tool.name}.output.schema.json`] = `${JSON.stringify(
      { $schema: $schema ?? 'https://json-schema.org/draft/2020-12/schema', $id: `${BASE}${tool.name}.output.schema.json`, title: `${tool.name} output`, ...schema },
      null,
      2,
    )}\n`;
  }
  return result;
}
