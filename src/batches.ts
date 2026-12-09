/**
 * The results of recent `compare_batch` calls, kept in memory so that a page of a batch can be fetched with `cursor`
 * without running the pairs again (SPEC §9.4, §8.3). Like the run store they do not survive a restart.
 */
import { randomBytes } from 'node:crypto';
import { ToolError } from './errors';

/** How many batches are kept; the oldest goes first. */
export const MAX_BATCHES = 5;

export const UNKNOWN_BATCH_MESSAGE =
  'That batch is no longer in memory: the server keeps only the last few batches and loses them when it restarts. Call compare_batch again without cursor.';

export class BatchStore<T> {
  private batches = new Map<string, T>();

  add(batch: T): string {
    const id = `batch_${randomBytes(5).toString('hex')}`;
    this.batches.set(id, batch);
    while (this.batches.size > MAX_BATCHES) this.batches.delete(this.batches.keys().next().value as string);
    return id;
  }

  get(id: string): T {
    const batch = this.batches.get(id);
    if (batch === undefined) throw new ToolError(UNKNOWN_BATCH_MESSAGE);
    return batch;
  }

  get size(): number {
    return this.batches.size;
  }
}
