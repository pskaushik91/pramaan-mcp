/**
 * Tool errors (SPEC §7.9): a message the agent can act on, returned as `isError: true`. Protocol errors are only for
 * requests that fail the input schema.
 */
export class ToolError extends Error {
  /** What kind of problem it is, for the code that may turn it into a validation failure of Pramaan's (SPEC §4.8). */
  readonly code: 'file_not_found' | 'unreadable' | 'sheet_missing' | undefined;
  constructor(message: string, code?: 'file_not_found' | 'unreadable' | 'sheet_missing') {
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}

export interface ToolErrorResult {
  [key: string]: unknown;
  isError: true;
  content: { type: 'text'; text: string }[];
}

export function toolErrorResult(message: string): ToolErrorResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}
