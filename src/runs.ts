/**
 * The run store (SPEC §8.6): finished runs kept in memory, up to `--max-runs` runs (default 10) or 500 MB, whichever is
 * reached first; the least recently used run goes first. Runs do not survive a restart. With each run the server records
 * each source file's size and modified time, so `get_results` can warn when a file changed after the run.
 */
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { ToolError } from './errors';
import type { StoredRunData } from './run-job';

export const MAX_RUN_BYTES = 500 * 1024 * 1024;

export interface StoredRun extends StoredRunData {
  id: string;
  /** When `compare` ran, in ms since the epoch. */
  ranAt: number;
}

export const SOURCE_CHANGED_WARNING = 'The source files changed after this run. Run compare again to see the current data.';

export const UNKNOWN_RUN_MESSAGE =
  'That run_id is unknown or has expired: runs are kept in memory, only the most recent ones, and are lost when the server restarts. Run compare again with the same Setup to get a new run_id.';

/** What `get_results` and `export_results` say about a run of `compare_batch` that no longer fits in the run store (SPEC §9.4). */
export const BATCH_RUN_DROPPED_MESSAGE =
  'That run came from compare_batch and was dropped, because the run store keeps only the most recent runs (the --max-runs option sets how many). Run that pair again: compare with the same Setup and the two files, or compare_batch with include set to the file name.';

/** How many batch run ids are remembered, so that a dropped run can be told from an unknown one. */
const REMEMBERED_BATCH_RUNS = 10_000;

export class RunStore {
  private runs = new Map<string, StoredRun>();
  private batchRuns = new Set<string>();

  constructor(
    private readonly maxRuns: number,
    private readonly maxBytes: number = MAX_RUN_BYTES,
  ) {}

  /** Stores a finished run and returns it with its id, dropping the least recently used runs that no longer fit. */
  add(data: StoredRunData, ranAt = Date.now()): StoredRun {
    const id = `run_${randomBytes(5).toString('hex')}`;
    const run: StoredRun = { ...data, id, ranAt };
    this.runs.set(id, run);
    this.trim();
    return run;
  }

  /** Stores a run that another store made (the runs of a batch, which are kept in a store of their own until the batch is done). */
  adopt(run: StoredRun): void {
    this.runs.set(run.id, run);
    this.trim();
  }

  /** The runs held, oldest first. */
  list(): StoredRun[] {
    return [...this.runs.values()];
  }

  /** True when the run is held (it does not count as a use). */
  has(id: string): boolean {
    return this.runs.has(id);
  }

  /** Remembers that these runs belong to a batch, so a dropped one is reported as such (SPEC §9.4). */
  rememberBatch(ids: readonly string[]): void {
    for (const id of ids) this.batchRuns.add(id);
    while (this.batchRuns.size > REMEMBERED_BATCH_RUNS) this.batchRuns.delete(this.batchRuns.values().next().value as string);
  }

  private total(): number {
    let sum = 0;
    for (const run of this.runs.values()) sum += run.estimatedBytes;
    return sum;
  }

  /** The newest run is always kept, even when it alone is over the size limit. */
  private trim(): void {
    while (this.runs.size > 1 && (this.runs.size > this.maxRuns || this.total() > this.maxBytes)) {
      this.runs.delete(this.runs.keys().next().value as string);
    }
  }

  /** The run, marked as most recently used. Throws a `ToolError` for an unknown or expired id. */
  get(id: string): StoredRun {
    const run = this.runs.get(id);
    if (run === undefined) throw new ToolError(this.batchRuns.has(id) ? BATCH_RUN_DROPPED_MESSAGE : UNKNOWN_RUN_MESSAGE);
    this.runs.delete(id);
    this.runs.set(id, run);
    return run;
  }

  get size(): number {
    return this.runs.size;
  }
}

/** True when either source file's size or modified time differs from what the run recorded (SPEC §8.6). */
export function sourcesChanged(run: StoredRun): boolean {
  return (['comparison', 'reference'] as const).some((side) => {
    const source = run.sources[side];
    try {
      const stat = statSync(source.path);
      return stat.size !== source.size || Math.round(stat.mtimeMs) !== Math.round(source.mtimeMs);
    } catch {
      return true;
    }
  });
}
