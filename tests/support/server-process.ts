/** Starts the built server (`dist/cli.js`) over stdio, and the two ways a client opens a connection. */
import path from 'node:path';
import { StdioClient } from './stdio-client';

export const root = path.resolve(import.meta.dirname, '../..');
export const builtServer = path.join(root, 'dist', 'cli.js');

export function startBuiltServer(args: string[] = [], env: NodeJS.ProcessEnv = {}): StdioClient {
  return StdioClient.start(process.execPath, [builtServer, ...args], { env: { ...process.env, ...env } });
}

/** The 2025-era opening: `initialize`, then `notifications/initialized`. */
export async function openLegacy(client: StdioClient, protocolVersion: string, capabilities: Record<string, unknown> = {}) {
  const reply = await client.request('initialize', {
    protocolVersion,
    capabilities,
    clientInfo: { name: 'pramaan-mcp-tests', version: '0.0.0' },
  });
  client.notify('notifications/initialized');
  return reply;
}

/** The 2026-07-28 envelope that every request carries. */
export function modernMeta(capabilities: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientInfo': { name: 'pramaan-mcp-tests', version: '0.0.0' },
    'io.modelcontextprotocol/clientCapabilities': capabilities,
  };
}
