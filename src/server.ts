/**
 * MCP wiring (SPEC §7, §7.11). The tools are registered here with the descriptions and annotations of Appendix A.3;
 * their input and output schemas are in src/schemas.ts. A tool returns a text block and the same result as structured
 * content (SPEC §8.2); a failure the agent can act on is a tool error (SPEC §7.9). The two prompts (A.4) and the
 * `pramaan://rules` resource (A.5) are registered here too. `check_setup` and `compare` run in a worker thread in the
 * built server, report progress when the client asks for it, and stop when the client cancels (SPEC §10).
 */
import { inputRequired, McpServer, type CallToolResult, type InputRequiredResult, type ServerContext } from '@modelcontextprotocol/server';
import { DEFAULT_CONFIG, type Config } from './config';
import type { ToolContext } from './context';
import { ToolError, toolErrorResult } from './errors';
import { ICON_DATA_URI } from './icon';
import { SERVER_INSTRUCTIONS } from './instructions';
import { foldersFromRoots } from './roots';
import { z } from 'zod';
import { compareTwoFilesText, COMPARE_TWO_FILES, DIFFERENTIAL_TEST, differentialTestText } from './prompts';
import { RULES_MIME_TYPE, RULES_TEXT, RULES_URI } from './rules';
import { BatchStore } from './batches';
import { RunStore } from './runs';
import type { ProgressStep } from './run-job';
import { TOOL_NAMES } from './tool-names';
import { defaultExecutor, type Executor } from './worker';
import {
  checkSetupInput,
  checkSetupOutput,
  compareBatchInput,
  compareBatchOutput,
  compareInput,
  compareOutput,
  describeSheetInput,
  describeSheetOutput,
  exportResultsInput,
  exportResultsOutput,
  getResultsInput,
  getResultsOutput,
  listFilesInput,
  listFilesOutput,
  saveSetupInput,
  saveSetupOutput,
  suggestSetupInput,
  suggestSetupOutput,
} from './schemas';
import type { ToolOutput } from './budget';
import { TOOL_DESCRIPTIONS } from './tool-text';
import { checkSetup } from './tools/check-setup';
import { compare } from './tools/compare';
import { compareBatch, type BatchResult } from './tools/compare-batch';
import { describeSheet } from './tools/describe-sheet';
import { exportResults } from './tools/export-results';
import { getResults } from './tools/get-results';
import { listFiles } from './tools/list-files';
import { saveSetup } from './tools/save-setup';
import { suggestSetup } from './tools/suggest-setup';
import { withParquet } from './parquet-cache';
import { VERSION } from './version';

export const SERVER_INFO = {
  name: 'pramaan-mcp',
  title: 'Pramaan',
  version: VERSION,
  websiteUrl: 'https://github.com/pskaushik91/pramaan-mcp',
  icons: [{ src: ICON_DATA_URI, mimeType: 'image/svg+xml', sizes: ['any'] }],
};

const ANNOTATIONS = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;
/** The tools that write a file (SPEC §7.7, §7.8): they create files, never delete or overwrite one (a setup file excepted), so they are not destructive. */
const WRITE_ANNOTATIONS = {
  export_results: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  save_setup: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
} as const;
const CAPABILITIES_KEY = 'io.modelcontextprotocol/clientCapabilities';

export interface ServerOptions {
  config?: Config;
  /** The folder `~` stands for (tests use a folder of their own). */
  homeFolder?: string;
  /** Where runs execute. Defaults to a worker thread in the built bundle and to this thread otherwise. */
  executor?: Executor;
}

/** What a handler may use besides its arguments: the executor, the run store, progress and cancellation of the call. */
interface Call {
  executor: Executor;
  store: RunStore;
  batches: BatchStore<BatchResult>;
  progress?: (step: ProgressStep, message: string) => void;
  /** Progress of a batch: the pairs done and the pairs in all (SPEC §10). */
  batchProgress?: (done: number, total: number) => void;
  signal: AbortSignal;
}

type Handler<A> = (args: A, context: ToolContext, tools: ReadonlySet<string>, call: Call) => ToolOutput | Promise<ToolOutput>;

/** One server per connection: the stdio entry builds one for the revision the client opens with. */
export function createServer(options: ServerOptions = {}): McpServer {
  const config = options.config ?? DEFAULT_CONFIG;
  const server = new McpServer({ ...SERVER_INFO }, { capabilities: { tools: {}, prompts: {}, resources: {} }, instructions: SERVER_INSTRUCTIONS });
  const tools = new Set<string>(TOOL_NAMES);
  const store = new RunStore(config.maxRuns);
  const batches = new BatchStore<BatchResult>();
  const executor: Executor = options.executor ?? defaultExecutor;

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

  /** Progress notifications for this call, when the client sent a progress token (3 steps, SPEC §10). */
  function progressFor(ctx: ServerContext): Call['progress'] | undefined {
    const token = (ctx.mcpReq._meta as { progressToken?: string | number } | undefined)?.progressToken;
    if (token === undefined) return undefined;
    return (step, message) => {
      void ctx.mcpReq.notify({ method: 'notifications/progress', params: { progressToken: token, progress: step, total: 3, message } }).catch(() => undefined);
    };
  }

  /** Progress notifications of a batch: after each pair, the pairs done out of the pairs in all (SPEC §10). */
  function batchProgressFor(ctx: ServerContext): Call['batchProgress'] | undefined {
    const token = (ctx.mcpReq._meta as { progressToken?: string | number } | undefined)?.progressToken;
    if (token === undefined) return undefined;
    return (done, total) => {
      void ctx.mcpReq.notify({ method: 'notifications/progress', params: { progressToken: token, progress: done, total, message: `Compared ${done} of ${total} pairs` } }).catch(() => undefined);
    };
  }

  const READS_TABLES: ReadonlySet<string> = new Set(['describe_sheet', 'suggest_setup', 'save_setup', 'get_results']);

  function register<A>(name: keyof typeof TOOL_DESCRIPTIONS, inputSchema: never, outputSchema: never, handler: Handler<A>): void {
    server.registerTool(
      name,
      { description: TOOL_DESCRIPTIONS[name], inputSchema, outputSchema, annotations: { ...(name in WRITE_ANNOTATIONS ? WRITE_ANNOTATIONS[name as keyof typeof WRITE_ANNOTATIONS] : ANNOTATIONS) } } as never,
      (async (args: A, ctx: ServerContext): Promise<CallToolResult | InputRequiredResult> => {
        const folders = await foldersFor(ctx);
        if (!Array.isArray(folders)) return folders;
        try {
          const progress = name === 'compare_batch' ? undefined : progressFor(ctx);
          const batchProgress = name === 'compare_batch' ? batchProgressFor(ctx) : undefined;
          const call = () =>
            handler(args, { config, folders, ...(options.homeFolder !== undefined ? { homeFolder: options.homeFolder } : {}) }, tools, {
              executor,
              store,
              batches,
              ...(progress ? { progress } : {}),
              ...(batchProgress ? { batchProgress } : {}),
              signal: ctx.mcpReq.signal,
            });
          // The tools that read a table on this thread (not through the run executor) decode a Parquet file first (src/parquet-cache.ts).
          const output = await (READS_TABLES.has(name) ? withParquet(call) : call());
          return {
            content: [{ type: 'text', text: output.text }, ...(output.links ?? []).map((link) => ({ type: 'resource_link' as const, uri: link.uri, name: link.name, mimeType: link.mimeType }))],
            structuredContent: output.structured,
          };
        } catch (error) {
          if (error instanceof ToolError) return toolErrorResult(error.message);
          // A cancelled run stores nothing and the client no longer waits for an answer (SPEC §10).
          if (ctx.mcpReq.signal.aborted) return toolErrorResult('The run was cancelled.');
          throw error;
        }
      }) as never,
    );
  }

  register('list_files', listFilesInput as never, listFilesOutput as never, listFiles as Handler<never>);
  register('describe_sheet', describeSheetInput as never, describeSheetOutput as never, describeSheet as Handler<never>);
  register('suggest_setup', suggestSetupInput as never, suggestSetupOutput as never, ((a: never, c: ToolContext, t: ReadonlySet<string>) => suggestSetup(a, c, t)) as Handler<never>);
  register('check_setup', checkSetupInput as never, checkSetupOutput as never, ((a: never, c: ToolContext, t: ReadonlySet<string>, call: Call) => checkSetup(a, c, t, call.executor, call.signal)) as Handler<never>);
  register(
    'compare',
    compareInput as never,
    compareOutput as never,
    ((a: never, c: ToolContext, t: ReadonlySet<string>, call: Call) => compare(a, c, t, { executor: call.executor, store: call.store, progress: call.progress, signal: call.signal })) as Handler<never>,
  );
  register(
    'compare_batch',
    compareBatchInput as never,
    compareBatchOutput as never,
    ((a: never, c: ToolContext, t: ReadonlySet<string>, call: Call) =>
      compareBatch(a, c, t, { executor: call.executor, store: call.store, batches: call.batches, progress: call.batchProgress, signal: call.signal })) as Handler<never>,
  );
  register('get_results', getResultsInput as never, getResultsOutput as never, ((a: never, c: ToolContext, t: ReadonlySet<string>, call: Call) => getResults(a, c, t, call.store)) as Handler<never>);
  register('export_results', exportResultsInput as never, exportResultsOutput as never, ((a: never, c: ToolContext, t: ReadonlySet<string>, call: Call) => exportResults(a, c, t, call.store)) as Handler<never>);
  register('save_setup', saveSetupInput as never, saveSetupOutput as never, ((a: never, c: ToolContext, t: ReadonlySet<string>) => saveSetup(a, c, t)) as Handler<never>);

  const text = (value: string) => ({ messages: [{ role: 'user' as const, content: { type: 'text' as const, text: value } }] });
  server.registerPrompt(
    COMPARE_TWO_FILES.name,
    { title: COMPARE_TWO_FILES.title, description: COMPARE_TWO_FILES.description, argsSchema: z.object({ comparison: z.string().describe('The Comparison file'), reference: z.string().describe('The Reference file') }) as never },
    ((args: { comparison: string; reference: string }) => text(compareTwoFilesText(args.comparison, args.reference))) as never,
  );
  server.registerPrompt(
    DIFFERENTIAL_TEST.name,
    {
      title: DIFFERENTIAL_TEST.title,
      description: DIFFERENTIAL_TEST.description,
      argsSchema: z.object({
        reference: z.string().describe('The baseline: the trusted output (Reference)'),
        comparison: z.string().describe('The candidate: the output being checked (Comparison)'),
        exclude: z.string().optional().describe('Columns to leave out, comma-separated'),
      }) as never,
    },
    ((args: { reference: string; comparison: string; exclude?: string }) => text(differentialTestText(args.reference, args.comparison, args.exclude))) as never,
  );
  server.registerResource(
    'rules',
    RULES_URI,
    { title: 'How Pramaan matches keys and compares values', description: 'Pramaan\'s rules for text, numbers, dates, blanks, error values and keys, and how each reader maps its format.', mimeType: RULES_MIME_TYPE },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: RULES_MIME_TYPE, text: RULES_TEXT }] }),
  );
  return server;
}
