/** Calls `check_setup`, `compare` and `get_results` in process, with one run store, as a connected client would. */
import path from 'node:path';
import type { ToolOutput } from '../../src/budget';
import type { Config } from '../../src/config';
import { ToolError } from '../../src/errors';
import { BatchStore } from '../../src/batches';
import { RunStore } from '../../src/runs';
import type { ProgressStep } from '../../src/run-job';
import { checkSetup } from '../../src/tools/check-setup';
import { compare, type CompareArgs } from '../../src/tools/compare';
import { compareBatch, type BatchResult, type CompareBatchArgs } from '../../src/tools/compare-batch';
import { exportResults, type ExportResultsArgs } from '../../src/tools/export-results';
import { getResults, type GetResultsArgs } from '../../src/tools/get-results';
import { saveSetup, type SaveSetupArgs } from '../../src/tools/save-setup';
import type { SetupInput } from '../../src/setup-input';
import { inlineExecutor } from '../../src/worker';
import { ALL_TOOLS, context, root } from './tools';
import type { CheckSetupOutput, CompareBatchOutput, CompareOutput, ExportResultsOutput, GetResultsOutput, SaveSetupOutput } from '../../src/schemas';

export const differentialFolder = path.join(root, 'tests/data/differential');

export interface Result<T> {
  text: string;
  structured: T;
  output: ToolOutput;
}

export function session(folders: string[] = [differentialFolder], config: Partial<Config> = {}, tools: ReadonlySet<string> = ALL_TOOLS) {
  const store = new RunStore(config.maxRuns ?? 10);
  const batches = new BatchStore<BatchResult>();
  const ctx = context(folders, config);
  const wrap = <T>(output: ToolOutput): Result<T> => ({ text: output.text, structured: output.structured as unknown as T, output });
  return {
    store,
    batches,
    context: ctx,
    async check(args: SetupInput) {
      return wrap<CheckSetupOutput>(await checkSetup(args, ctx, tools, inlineExecutor));
    },
    async compare(args: CompareArgs, hooks: { progress?: (step: ProgressStep, message: string) => void; signal?: AbortSignal } = {}) {
      return wrap<CompareOutput>(await compare(args, ctx, tools, { executor: inlineExecutor, store, progress: hooks.progress, signal: hooks.signal }));
    },
    async compareBatch(args: CompareBatchArgs, hooks: { progress?: (done: number, total: number) => void; signal?: AbortSignal; unpaged?: boolean } = {}) {
      return wrap<CompareBatchOutput>(await compareBatch(args, ctx, tools, { executor: inlineExecutor, store, batches, progress: hooks.progress, signal: hooks.signal, unpaged: hooks.unpaged }));
    },
    results(args: GetResultsArgs) {
      return wrap<GetResultsOutput>(getResults(args, ctx, tools, store));
    },
    async exportResults(args: ExportResultsArgs) {
      return wrap<ExportResultsOutput>(await exportResults(args, ctx, tools, store));
    },
    saveSetup(args: SaveSetupArgs) {
      return wrap<SaveSetupOutput>(saveSetup(args, ctx, tools));
    },
  };
}

/** The message of the tool error a call ends with. */
export async function toolErrorOf(call: () => unknown): Promise<string> {
  try {
    await call();
  } catch (error) {
    if (error instanceof ToolError) return error.message;
    throw error;
  }
  throw new Error('expected a tool error');
}
