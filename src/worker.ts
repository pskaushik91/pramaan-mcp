/**
 * Where a run executes (SPEC §10). In the built server the engine and the readers run in a Node worker thread, so the
 * server keeps answering protocol messages (cancellation, progress) during a long run, and a cancelled run is stopped
 * by ending the thread. The worker is the same bundle (`dist/cli.js`) started with `workerData`. Tests that call the
 * tools in process run the same job inline.
 *
 * Nothing the worker writes reaches stdout: its streams are captured and dropped, so only MCP messages go there
 * (SPEC §11.3).
 */
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, workerData, Worker } from 'node:worker_threads';
import { ToolError } from './errors';
import { withParquet } from './parquet-cache';
import { runJob, type JobInput, type JobResult, type ProgressStep } from './run-job';

declare const __PRAMAAN_MCP_BUNDLED__: boolean | undefined;
/** True in the built `dist/cli.js`, which can start itself as a worker. */
export const BUNDLED: boolean = typeof __PRAMAAN_MCP_BUNDLED__ === 'boolean' && __PRAMAAN_MCP_BUNDLED__;

export interface ExecuteOptions {
  progress?: (step: ProgressStep, message: string) => void;
  signal?: AbortSignal;
}

export type Executor = (job: JobInput, options?: ExecuteOptions) => Promise<JobResult>;

/** Runs the job in this thread, checking for cancellation between its steps. */
export const inlineExecutor: Executor = async (job, options = {}) => {
  const checkpoint = () => options.signal?.throwIfAborted();
  checkpoint();
  // A Parquet file is decoded before the (synchronous) run reads it; the run starts again after each one.
  return withParquet(() => runJob(job, { ...(options.progress ? { progress: options.progress } : {}), checkpoint }));
};

type WorkerMessage =
  | { type: 'progress'; step: ProgressStep; message: string }
  | { type: 'done'; result: JobResult }
  | { type: 'tool-error'; message: string; code: ToolError['code'] }
  | { type: 'crash'; name: string };

const WORKER_KEY = 'pramaanRunJob';

/** Runs the job in a worker thread started from this bundle. Ending the signal ends the thread. */
export const workerExecutor: Executor = (job, options = {}) =>
  new Promise<JobResult>((resolve, reject) => {
    const { signal } = options;
    if (signal?.aborted) return reject(signal.reason ?? new DOMException('Cancelled', 'AbortError'));
    const worker = new Worker(fileURLToPath(import.meta.url), {
      workerData: { [WORKER_KEY]: job },
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 4096 },
    });
    worker.stdout.resume();
    worker.stderr.resume();
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      action();
    };
    const onAbort = () => {
      finish(() => {
        void worker.terminate();
        reject(signal?.reason ?? new DOMException('Cancelled', 'AbortError'));
      });
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.on('message', (message: WorkerMessage) => {
      if (message.type === 'progress') options.progress?.(message.step, message.message);
      else if (message.type === 'done') finish(() => resolve(message.result));
      else if (message.type === 'tool-error') finish(() => reject(new ToolError(message.message, message.code)));
      else finish(() => reject(new Error(`run worker failed: ${message.name}`)));
    });
    worker.on('error', (error: Error & { code?: string }) => {
      finish(() =>
        reject(
          error.code === 'ERR_WORKER_OUT_OF_MEMORY'
            ? new ToolError('The comparison ran out of memory. Use smaller files, or leave out columns, and try again.')
            : new Error(`run worker failed: ${error.name}`),
        ),
      );
    });
    worker.on('exit', (code) => finish(() => reject(new Error(`run worker exited with code ${code}`))));
  });

/** Where runs execute by default: a worker thread in the built bundle, this thread otherwise (`PRAMAAN_MCP_NO_WORKER=1` forces this thread). */
export const defaultExecutor: Executor = BUNDLED && process.env.PRAMAAN_MCP_NO_WORKER !== '1' ? workerExecutor : inlineExecutor;

/** True in a worker thread that was started to run a job. */
export const isRunWorker: boolean = !isMainThread && typeof workerData === 'object' && workerData !== null && WORKER_KEY in workerData;

/** The body of a run worker: runs the job and posts its progress and result to the thread that started it. */
export async function runWorkerMain(): Promise<void> {
  const port = parentPort!;
  const post = (message: WorkerMessage) => port.postMessage(message);
  try {
    const job = (workerData as Record<string, JobInput>)[WORKER_KEY]!;
    const result = await withParquet(() => runJob(job, { progress: (step, message) => post({ type: 'progress', step, message }) }));
    post({ type: 'done', result });
  } catch (error) {
    if (error instanceof ToolError) post({ type: 'tool-error', message: error.message, code: error.code });
    else post({ type: 'crash', name: error instanceof Error ? error.name : 'Error' });
  }
}
