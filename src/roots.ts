/**
 * MCP roots (SPEC §11.1): folders the client offers, read once when the client offers them. The 2026-07-28 revision
 * deprecates roots and has no server→client requests, so there the roots are asked for inside a tool call
 * (`inputRequired`); on earlier revisions the server asks with `roots/list`.
 */
import { fileURLToPath } from 'node:url';

/** The folders of a `roots/list` result: `file:` URIs only, anything else is ignored. */
export function foldersFromRoots(result: unknown): string[] {
  const roots = (result as { roots?: unknown } | null | undefined)?.roots;
  if (!Array.isArray(roots)) return [];
  const folders: string[] = [];
  for (const root of roots) {
    const uri = (root as { uri?: unknown } | null)?.uri;
    if (typeof uri !== 'string' || !uri.startsWith('file:')) continue;
    try {
      folders.push(fileURLToPath(uri));
    } catch {
      // not a usable file URI on this system
    }
  }
  return folders;
}
