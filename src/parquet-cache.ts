/**
 * Parquet and the synchronous file tools (docs/phase-8-report.md §5, D-P8). The Parquet decoder is asynchronous and every
 * other reader is synchronous, as is `loadTable`, which many callers use. A Parquet file is therefore decoded ahead of the
 * synchronous read: `loadTable` takes a decoded file from this small cache, and when it is not there it throws
 * `ParquetPending`; `withParquet` catches that, decodes the file into the cache and runs the function again. Code that may
 * read a Parquet file (a tool handler, a run in the worker) runs inside `withParquet`; everything else stays synchronous.
 * The cache key is the file's path, size and modification time, so a file that changed is decoded again.
 */
import { readParquet, type ParquetRead } from './readers/parquet';

export interface ParquetSource {
  path: string;
  fileName: string;
  size: number;
  mtimeMs: number;
  bytes: Uint8Array;
  tableName: string;
}

/** Thrown by a synchronous read of a Parquet file that has not been decoded yet. */
export class ParquetPending extends Error {
  constructor(readonly source: ParquetSource) {
    super('A Parquet file must be decoded before it is read.');
  }
}

const LIMIT = 8;
const cache = new Map<string, ParquetRead>();
const keyOf = (source: ParquetSource): string => `${source.path}\0${source.size}\0${source.mtimeMs}\0${source.tableName}`;

/** A decoded file, or undefined (and the file counts as recently used). */
export function cachedParquet(source: ParquetSource): ParquetRead | undefined {
  const key = keyOf(source);
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
}

/** Decodes a file into the cache. Throws a `ToolError` when it is not a Parquet file. */
export async function primeParquet(source: ParquetSource): Promise<void> {
  const read = await readParquet(source.bytes, source.tableName, source.fileName);
  cache.set(keyOf(source), read);
  while (cache.size > LIMIT) cache.delete(cache.keys().next().value as string);
}

/** Runs `fn`, decoding every Parquet file it asks for first. `fn` may run more than once, so it must not have effects before it reads. */
export async function withParquet<T>(fn: () => T): Promise<Awaited<T>> {
  for (let attempt = 0; attempt < 64; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (!(error instanceof ParquetPending)) throw error;
      await primeParquet(error.source);
    }
  }
  throw new Error('Too many Parquet files in one call.');
}

/** For tests: empties the cache. */
export function clearParquetCache(): void {
  cache.clear();
}
