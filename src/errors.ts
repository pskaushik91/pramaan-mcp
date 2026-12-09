/**
 * Tool errors (SPEC §7.9): a message the agent can act on, returned as `isError: true`. Protocol errors are only for
 * requests that fail the input schema.
 */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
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
