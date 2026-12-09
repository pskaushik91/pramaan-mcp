/**
 * MCP wiring (SPEC §7, §7.11). The three discovery tools of Phase 1 are registered here with the descriptions and
 * annotations of Appendix A.3; their input and output schemas are in src/schemas.ts. A tool returns a text block and
 * the same result as structured content (SPEC §8.2); a failure the agent can act on is a tool error (SPEC §7.9).
 */
import { inputRequired, McpServer, type CallToolResult, type InputRequiredResult, type ServerContext } from '@modelcontextprotocol/server';
import { DEFAULT_CONFIG, type Config } from './config';
import type { ToolContext } from './context';
import { ToolError, toolErrorResult } from './errors';
import { SERVER_INSTRUCTIONS } from './instructions';
import { foldersFromRoots } from './roots';
import { describeSheetInput, describeSheetOutput, listFilesInput, listFilesOutput, suggestSetupInput, suggestSetupOutput } from './schemas';
import type { ToolOutput } from './budget';
import { TOOL_DESCRIPTIONS } from './tool-text';
import { describeSheet } from './tools/describe-sheet';
import { listFiles } from './tools/list-files';
import { suggestSetup } from './tools/suggest-setup';
import { VERSION } from './version';

export const SERVER_INFO = {
  name: 'pramaan-mcp',
  title: 'Pramaan',
  version: VERSION,
  websiteUrl: 'https://github.com/pskaushik91/pramaan-mcp',
} as const;

const ANNOTATIONS = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;
const CAPABILITIES_KEY = 'io.modelcontextprotocol/clientCapabilities';

export interface ServerOptions {
  config?: Config;
  /** The folder `~` stands for (tests use a folder of their own). */
  homeFolder?: string;
}

type Handler<A> = (args: A, context: ToolContext, tools: ReadonlySet<string>) => ToolOutput;

/** One server per connection: the stdio entry builds one for the revision the client opens with. */
export function createServer(options: ServerOptions = {}): McpServer {
  const config = options.config ?? DEFAULT_CONFIG;
  const server = new McpServer({ ...SERVER_INFO }, { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS });
  const tools = new Set(['list_files', 'describe_sheet', 'suggest_setup']);

  // Folders the client offered as MCP roots; read once (SPEC §11.1).
  let offered: string[] | null = null;

  /** The allowed folders for this call, or the request for the client's roots (2026-07-28). */
  async function foldersFor(ctx: ServerContext): Promise<string[] | InputRequiredResult> {
    if (offered === null) {
      const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
      const modern = envelope !== undefined && Object.keys(envelope).length > 0;
      if (modern) {
        const capabilities = envelope[CAPABILITIES_KEY] as { roots?: unknown } | undefined;
        if (capabilities?.roots !== undefined) {
          const answer = ctx.mcpReq.inputResponses?.['roots'];
          if (answer === undefined) return inputRequired({ inputRequests: { roots: inputRequired.listRoots() } });
          offered = foldersFromRoots(answer);
        } else {
          offered = [];
        }
      } else if (server.server.getClientCapabilities()?.roots !== undefined) {
        try {
          offered = foldersFromRoots(await server.server.listRoots());
        } catch {
          offered = [];
        }
      } else {
        offered = [];
      }
    }
    const seen = new Set<string>();
    return [...config.roots, ...offered].filter((folder) => !seen.has(folder) && seen.add(folder));
  }

  function register<A>(name: keyof typeof TOOL_DESCRIPTIONS, inputSchema: never, outputSchema: never, handler: Handler<A>): void {
    server.registerTool(
      name,
      { description: TOOL_DESCRIPTIONS[name], inputSchema, outputSchema, annotations: { ...ANNOTATIONS } } as never,
      (async (args: A, ctx: ServerContext): Promise<CallToolResult | InputRequiredResult> => {
        const folders = await foldersFor(ctx);
        if (!Array.isArray(folders)) return folders;
        try {
          const output = handler(args, { config, folders, ...(options.homeFolder !== undefined ? { homeFolder: options.homeFolder } : {}) }, tools);
          return { content: [{ type: 'text', text: output.text }], structuredContent: output.structured };
        } catch (error) {
          if (error instanceof ToolError) return toolErrorResult(error.message);
          throw error;
        }
      }) as never,
    );
  }

  register('list_files', listFilesInput as never, listFilesOutput as never, listFiles as Handler<never>);
  register('describe_sheet', describeSheetInput as never, describeSheetOutput as never, describeSheet as Handler<never>);
  register('suggest_setup', suggestSetupInput as never, suggestSetupOutput as never, ((a: never, c: ToolContext, t: ReadonlySet<string>) => suggestSetup(a, c, t)) as Handler<never>);
  return server;
}
