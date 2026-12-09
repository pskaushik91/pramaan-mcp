/**
 * MCP wiring (SPEC §7, §7.11). Phase 0 is the skeleton: the server answers the protocol, carries its identity and
 * the instructions of Appendix A.1, and lists zero tools. The tools arrive from Phase 1.
 */
import { McpServer } from '@modelcontextprotocol/server';
import { SERVER_INSTRUCTIONS } from './instructions';
import { VERSION } from './version';

export const SERVER_INFO = {
  name: 'pramaan-mcp',
  title: 'Pramaan',
  version: VERSION,
  websiteUrl: 'https://github.com/pskaushik91/pramaan-mcp',
} as const;

/** One server per connection: the stdio entry builds one for the revision the client opens with. */
export function createServer(): McpServer {
  return new McpServer({ ...SERVER_INFO }, { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS });
}
