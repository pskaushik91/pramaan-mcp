/**
 * Phase 1: the discovery tools through the built server over stdio, under the oldest and the newest supported
 * revisions (SPEC §7, §7.11, §13 Protocol) and the Appendix A test (gate G6): descriptions word for word from SPEC.md,
 * parameters, annotations, total under 15,000 tokens. Expected values: tests/expected/appendix-a.json.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/server/validators/ajv';
import { describe, expect, it } from 'vitest';
import { modernMeta, openLegacy, root, startBuiltServer } from '../support/server-process';
import type { StdioClient } from '../support/stdio-client';

const appendix = JSON.parse(readFileSync(path.join(root, 'tests/expected/appendix-a.json'), 'utf8'));
const protocol = JSON.parse(readFileSync(path.join(root, 'tests/expected/protocol.json'), 'utf8'));
const spec = readFileSync(path.join(root, 'SPEC.md'), 'utf8');
const NAMES = (appendix.tools as { name: string }[]).map((t) => t.name);

/** The description of a tool as SPEC.md gives it: the blockquote under its heading in A.3. */
function specDescription(name: string): string {
  const start = spec.indexOf(`#### \`${name}\``);
  if (start < 0) throw new Error(`SPEC.md has no heading for ${name}`);
  const block: string[] = [];
  for (const line of spec.slice(start).split('\n').slice(1)) {
    if (line.startsWith('> ')) block.push(line.slice(2));
    else if (block.length > 0) break;
  }
  return block.join(' ');
}

interface Tool {
  name: string;
  description: string;
  inputSchema: any;
  outputSchema: any;
  annotations: Record<string, unknown>;
}

type Opener = (client: StdioClient) => Promise<Record<string, unknown>>;
const legacy = (revision: string): Opener => async (client) => {
  await openLegacy(client, revision);
  return {};
};
const modern: Opener = async () => ({ _meta: modernMeta() });
const eras: [string, Opener][] = [...(protocol.legacyRevisions as string[]).map((r): [string, Opener] => [r, legacy(r)]), [protocol.modernRevision, modern]];

function resolve(schema: any, defs: any): any {
  if (schema?.$ref) return resolve(defs[schema.$ref.replace('#/$defs/', '')], defs);
  return schema;
}

/** The shape Appendix A is written in, from a property of a JSON Schema. */
function shapeOf(schema: any, defs: any): any {
  const s = resolve(schema, defs);
  const shape: any = { type: s.type };
  if (s.enum) shape.enum = s.enum;
  if (s.type === 'array') {
    const items = resolve(s.items, defs);
    if (items?.type === 'object') shape.itemProperties = Object.fromEntries(Object.entries(items.properties).map(([k, v]) => [k, shapeOf(v, defs)]));
    else if (items) shape.items = items.type;
  }
  if (s.type === 'object') shape.properties = Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, shapeOf(v, defs)]));
  return shape;
}

/** Whether `actual` carries everything `expected` states (Appendix A states types, enums and property names; arrays of `values` carry no item type there). */
function covers(actual: any, expected: any, where: string): void {
  expect(actual.type, `${where} type`).toBe(expected.type);
  if (expected.enum) expect(actual.enum, `${where} enum`).toEqual(expected.enum);
  if (expected.items) expect(actual.items, `${where} items`).toBe(expected.items);
  if (expected.properties) {
    expect(Object.keys(actual.properties).sort(), `${where} properties`).toEqual(Object.keys(expected.properties).sort());
    for (const [key, value] of Object.entries(expected.properties)) covers(actual.properties[key], value, `${where}.${key}`);
  }
  if (expected.itemProperties) {
    expect(Object.keys(actual.itemProperties).sort(), `${where} item properties`).toEqual(Object.keys(expected.itemProperties).sort());
    for (const [key, value] of Object.entries(expected.itemProperties)) covers(actual.itemProperties[key], value, `${where}[].${key}`);
  }
}

describe.each(eras)('tools/list under %s', (_name, open) => {
  async function list(): Promise<{ tools: Tool[]; raw: string }> {
    const client = startBuiltServer();
    const params = await open(client);
    const reply = await client.request('tools/list', params);
    expect(reply.error).toBeUndefined();
    await client.closeStdin();
    return { tools: reply.result!.tools as Tool[], raw: JSON.stringify(reply.result!.tools) };
  }

  it('lists the three tools in the order of Appendix A.3', async () => {
    expect((await list()).tools.map((t) => t.name)).toEqual(NAMES);
  });

  it('gives each description word for word as SPEC.md Appendix A.3 has it', async () => {
    for (const tool of (await list()).tools) expect(tool.description).toBe(specDescription(tool.name));
  });

  it('gives each tool the annotations of Appendix A.3 and no others', async () => {
    const { tools } = await list();
    for (const e of appendix.tools) expect(tools.find((t) => t.name === e.name)!.annotations).toEqual(e.annotations);
  });

  it('has the parameters, types, enums and required fields of Appendix A.2 and A.3', async () => {
    const { tools } = await list();
    for (const e of appendix.tools) {
      const schema = tools.find((t) => t.name === e.name)!.inputSchema;
      expect(schema.type).toBe('object');
      expect(Object.keys(schema.properties).sort(), `${e.name} parameters`).toEqual(Object.keys(e.params).sort());
      expect([...(schema.required ?? [])].sort(), `${e.name} required`).toEqual([...e.required].sort());
      for (const [key, expectedShape] of Object.entries(e.params)) covers(shapeOf(schema.properties[key], schema.$defs), expectedShape, `${e.name}.${key}`);
    }
  });

  it('has an output schema for every tool', async () => {
    for (const tool of (await list()).tools) expect(tool.outputSchema?.type).toBe('object');
  });

  it(`keeps every description and schema under ${appendix.tokenLimit} tokens`, async () => {
    const { raw } = await list();
    const tokens = Math.ceil(raw.length / appendix.charactersPerToken);
    expect(tokens).toBeLessThan(appendix.tokenLimit);
  });
});

describe.each(eras)('calling the tools under %s', (_name, open) => {
  const validate = (schema: unknown, data: unknown): void => {
    const check = new AjvJsonSchemaValidator().getValidator(schema as never);
    const result = check(data);
    expect(result.valid, result.valid ? '' : String(result.errorMessage)).toBe(true);
  };

  async function session(args: string[] = ['--root', root], env: NodeJS.ProcessEnv = {}) {
    const client = startBuiltServer(args, env);
    const meta = await open(client);
    const tools = ((await client.request('tools/list', meta)).result!.tools as Tool[]) ?? [];
    const call = async (name: string, argumentsObject: Record<string, unknown>) => {
      const reply = await client.request('tools/call', { name, arguments: argumentsObject, ...meta });
      expect(reply.error, JSON.stringify(reply.error)).toBeUndefined();
      return reply.result as { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: any };
    };
    return { client, tools, call };
  }

  it('returns text and structured content that validates against each output schema', async () => {
    const { client, tools, call } = await session();
    const calls: [string, Record<string, unknown>][] = [
      ['list_files', { folder: 'vendor/pramaan/test-data' }],
      ['describe_sheet', { file: 'vendor/pramaan/test-data/Comparison.csv' }],
      ['suggest_setup', { comparison: { file: 'vendor/pramaan/test-data/Comparison.csv' }, reference: { file: 'vendor/pramaan/test-data/Reference.csv' } }],
    ];
    for (const [name, args] of calls) {
      const result = await call(name, args);
      expect(result.isError, name).toBeFalsy();
      expect(result.content[0]!.type).toBe('text');
      expect(result.content[0]!.text.length).toBeGreaterThan(0);
      validate(tools.find((t) => t.name === name)!.outputSchema, result.structuredContent);
    }
    await client.closeStdin();
  });

  it('writes only MCP messages to stdout', async () => {
    const { client, call } = await session();
    await call('list_files', {});
    await client.closeStdin();
    for (const line of client.stdoutLines) expect(() => JSON.parse(line)).not.toThrow();
    expect(client.stderr.join('')).not.toContain('Comparison.csv');
  });

  it('turns a refusal into a tool error with a message the agent can act on', async () => {
    const { client, call } = await session();
    const result = await call('describe_sheet', { file: '/definitely/not/allowed.csv' });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain('outside the allowed folders');
    await client.closeStdin();
  });

  it('refuses a call that breaks the input schema as an invalid-params error or a tool error, never a crash', async () => {
    const { client } = await session();
    const meta = await open(client).catch(() => ({}));
    const reply = await client.request('tools/call', { name: 'describe_sheet', arguments: { file: 3 }, ...meta });
    expect(reply.error !== undefined || reply.result?.isError === true).toBe(true);
    expect((await client.request('tools/list', meta)).error).toBeUndefined();
    await client.closeStdin();
  });
});

describe.each(eras)('allowed folders under %s', (_name, open) => {
  const callList = async (args: string[], env: NodeJS.ProcessEnv) => {
    const client = startBuiltServer(args, { PRAMAAN_MCP_ROOTS: '', CLAUDE_PROJECT_DIR: '', ...env });
    const meta = await open(client);
    const reply = await client.request('tools/call', { name: 'describe_sheet', arguments: { file: 'vendor/pramaan/test-data/Comparison.csv' }, ...meta });
    await client.closeStdin();
    return reply.result as { isError?: boolean; content: { text: string }[] };
  };

  it('refuses every file tool when no folder is set, with the message that says how to set one', async () => {
    const result = await callList([], {});
    expect(result.isError).toBe(true);
    for (const needle of ['--root', 'PRAMAAN_MCP_ROOTS', '.mcpb']) expect(result.content[0]!.text).toContain(needle);
  });
  it('allows the folder of --root', async () => expect((await callList(['--root', root], {})).isError).toBeFalsy());
  it('allows the folders of PRAMAAN_MCP_ROOTS', async () => expect((await callList([], { PRAMAAN_MCP_ROOTS: [root, path.join(root, 'tests')].join(path.delimiter) })).isError).toBeFalsy());
  it('allows the folder of CLAUDE_PROJECT_DIR', async () => expect((await callList([], { CLAUDE_PROJECT_DIR: root })).isError).toBeFalsy());
  it('refuses a path outside the folder it allows', async () => {
    const result = await callList(['--root', path.join(root, 'tests')], {});
    expect(result.isError).toBe(true);
  });
});
