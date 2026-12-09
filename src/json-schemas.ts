/**
 * The JSON Schemas of the two file formats this server defines (SPEC §7.7, §7.8, §14.9), generated from the Zod schemas the
 * server itself reads and writes them with, so a schema cannot drift from the code. `npm run schemas` writes them to
 * `schemas/`; a test regenerates them and compares them with the files byte for byte.
 */
import { z } from 'zod';
import { resultsFileSchema } from './results-file';
import { mcpSetupFileSchema } from './setup-input';

const DRAFT = 'https://json-schema.org/draft/2020-12/schema';

/** The root definition `ref` moved to the top level; its own `$ref`s (none, unless the schema is recursive) stay as they are. */
function inlined(rest: Record<string, unknown>, ref: string, defs: Record<string, Record<string, unknown>>): Record<string, unknown> {
  const { [ref]: root, ...others } = defs;
  const { title: _title, description: _description, ...top } = root!;
  void _title;
  void _description;
  const text = JSON.stringify(top);
  const recursive = text.includes(`#/$defs/${ref}"`);
  if (recursive) return rest;
  const { $ref: _ref, $defs: _defs, ...remaining } = rest;
  void _ref;
  void _defs;
  return { ...remaining, ...top, ...(Object.keys(others).length > 0 ? { $defs: others } : {}) };
}

function generate(schema: z.ZodType, id: string, title: string, description: string): string {
  const json = z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input', reused: 'inline' }) as Record<string, unknown>;
  const { $schema: _ignored, ...rest } = json;
  void _ignored;
  // A schema that has an `id` is written as a `$ref` to its own definition; a reader expects `type` and `properties` at the top.
  const ref = typeof rest.$ref === 'string' ? /^#\/\$defs\/(.+)$/.exec(rest.$ref)?.[1] : undefined;
  const defs = rest.$defs as Record<string, Record<string, unknown>> | undefined;
  const body = ref !== undefined && defs?.[ref] !== undefined ? inlined(rest, ref, defs) : rest;
  return `${JSON.stringify({ $schema: DRAFT, $id: id, title, description, ...body }, null, 2)}\n`;
}

/** File name (in `schemas/`) → the text of the schema. */
export function fileSchemas(): Record<string, string> {
  return {
    'pramaan-mcp-results.schema.json': generate(
      resultsFileSchema,
      'https://github.com/pskaushik91/pramaan-mcp/schemas/pramaan-mcp-results.schema.json',
      'pramaan-mcp-results',
      'The JSON results file that Pramaan MCP export_results writes (format pramaan-mcp-results, version 1). Rows where All Match is TRUE are counted, not listed.',
    ),
    'pramaan-mcp-setup.schema.json': generate(
      mcpSetupFileSchema,
      'https://github.com/pskaushik91/pramaan-mcp/schemas/pramaan-mcp-setup.schema.json',
      'pramaan-mcp-setup',
      'The setup file that Pramaan MCP save_setup writes when the Pramaan web app could not run the Setup (format pramaan-mcp-setup, version 1). File names are relative to the setup file\'s folder.',
    ),
  };
}
