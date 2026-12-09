/**
 * The response budget and paging (SPEC §8.1 to §8.3). Every tool result, text and structured content together, stays
 * within the budget. Fixed parts are never cut; lists are cut from the end, whole items at a time, and a cut list
 * carries `total`, `returned` and `next_cursor`. Cursors are opaque strings that hold their position and what they
 * belong to, and are checked when used.
 */
import { ToolError } from './errors';

/** A file a tool wrote, offered to clients that can open one as a `resource_link` content block (SPEC §7.7). */
export interface ResourceLinkOut {
  uri: string;
  name: string;
  mimeType: string;
}

export interface ToolOutput {
  text: string;
  structured: Record<string, unknown>;
  links?: ResourceLinkOut[];
}

/** The characters a result takes: its text and its structured content together (SPEC §8.1). */
export function sizeOf(output: ToolOutput): number {
  return output.text.length + JSON.stringify(output.structured).length;
}

export interface Page<T> {
  items: T[];
  output: ToolOutput;
  /** True when the budget, not the page cap, cut the list (SPEC §8.1). */
  budgetLimited: boolean;
}

/**
 * Builds a result holding as many of `items` (at most `cap`) as fit in `budget`, at least one. `build` makes the whole
 * result for the items it is given, and is told whether the list was cut by the budget (which adds a few words). The
 * size grows with the number of items, so the largest fitting count is found by halving. A page is measured as if it
 * were cut, so that the final result, which says so, still fits.
 */
export function fitPage<T>(items: readonly T[], cap: number, budget: number, build: (page: T[], budgetLimited: boolean) => ToolOutput): Page<T> {
  const limit = Math.min(cap, items.length);
  const fits = (count: number) => sizeOf(build(items.slice(0, count) as T[], true)) <= budget;
  let count = limit;
  if (!fits(count)) {
    let low = Math.min(1, limit);
    let high = limit;
    // Invariant: `low` items are the least that may be returned; `high` items do not fit.
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (fits(middle)) low = middle;
      else high = middle;
    }
    count = low;
  }
  const page = items.slice(0, count) as T[];
  const budgetLimited = count < limit;
  return { items: page, output: build(page, budgetLimited), budgetLimited };
}

const CURSOR_PREFIX = 'pm1.';

/** An opaque cursor holding `payload`. */
export function encodeCursor(payload: Record<string, unknown>): string {
  return CURSOR_PREFIX + Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

/** The payload of a cursor, or a `ToolError` when the text is not a cursor this server made. */
export function decodeCursor(cursor: string): Record<string, unknown> {
  const bad = () =>
    new ToolError('That cursor is not valid. Use the next_cursor of a result of the same tool and the same arguments, or leave cursor out to start again.');
  if (!cursor.startsWith(CURSOR_PREFIX)) throw bad();
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor.slice(CURSOR_PREFIX.length), 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw bad();
    return parsed as Record<string, unknown>;
  } catch {
    throw bad();
  }
}

/**
 * The position in a cursor for `tool` and `scope` (what the call is about), or a `ToolError` when it belongs to another
 * call. `stamp` says what the call read (for a file, its size and time): a cursor made before the file changed is refused.
 */
export function cursorPosition(cursor: string | undefined, tool: string, scope: string, stamp = ''): number {
  if (cursor === undefined || cursor === '') return 0;
  const payload = decodeCursor(cursor);
  if (payload.tool !== tool || payload.scope !== scope) {
    throw new ToolError('That cursor does not belong to this call: it came from another tool or other arguments. Leave cursor out to start again.');
  }
  if ((payload.stamp ?? '') !== stamp) {
    throw new ToolError('The file changed since that cursor was made, so it no longer applies. Leave cursor out to start again.');
  }
  const position = payload.position;
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) {
    throw new ToolError('That cursor is not valid. Leave cursor out to start again.');
  }
  return position;
}

export function makeCursor(tool: string, scope: string, position: number, stamp = ''): string {
  return encodeCursor({ tool, scope, stamp, position });
}
