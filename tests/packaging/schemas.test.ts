/**
 * schemas/ (SPEC §14.9): the JSON Schemas of each tool's output, beside those of the two file formats. Each tool schema is the
 * `outputSchema` the built server lists in `tools/list`, so they cannot drift from the server: the files equal what a fresh server
 * lists, byte for byte, and what the tools return validates against them.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { session } from '../support/session';
import { FULL_TOOLS } from '../support/tools';
import { expected, readJson, root } from '../support/packaging';
// @ts-expect-error a script with no declarations
import { listTools, toolOutputSchemas } from '../../scripts/tool-schemas.mjs';

const spec = expected('files').toolOutputSchemas;
const folder = path.join(root, spec.folder);
const schemaOf = (tool: string) => readJson(`${spec.folder}/${tool}.output.schema.json`);
const ajv = new Ajv2020({ strict: false });

describe('schemas/tools', () => {
  it('has one file for each of the nine tools, and nothing else', () => {
    expect(readdirSync(folder).sort()).toEqual((spec.tools as string[]).map((t) => `${t}.output.schema.json`).sort());
  });
  it('equals what the built server lists as each tool\'s outputSchema, byte for byte', async () => {
    const fresh = (await toolOutputSchemas()) as Record<string, string>;
    expect(Object.keys(fresh).sort()).toEqual(readdirSync(folder).sort());
    for (const [name, text] of Object.entries(fresh)) expect(readFileSync(path.join(folder, name), 'utf8'), name).toBe(text);
  });
  it('lists the same nine tools, in the order of Appendix A.3, each with an output schema', async () => {
    const tools = (await listTools()) as { name: string; outputSchema?: object }[];
    expect(tools.map((t) => t.name)).toEqual(spec.tools);
    for (const tool of tools) expect(tool.outputSchema, tool.name).toBeDefined();
  });
  it.each(spec.tools as string[])('%s: a valid JSON Schema (2020-12) with an $id and a title', (tool) => {
    const schema = schemaOf(tool);
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(schema.$id).toBe(`https://github.com/pskaushik91/pramaan-mcp/schemas/tools/${tool}.output.schema.json`);
    expect(schema.title).toBe(`${tool} output`);
    expect(schema.type).toBe('object');
    expect(() => ajv.compile(schema)).not.toThrow();
  });
});

describe('what every tool returns validates against its schema', () => {
  const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-tool-schemas-')));
  const examples = path.join(work, 'examples');
  const s = session([work], {}, FULL_TOOLS);
  const valid = (tool: string, value: unknown) => {
    const validate = new Ajv2020({ strict: false }).compile(schemaOf(tool));
    expect(validate(value), `${tool}: ${JSON.stringify(validate.errors?.slice(0, 3))}`).toBe(true);
  };
  beforeAll(() => {
    cpSync(path.join(root, 'examples'), examples, { recursive: true });
    mkdirSync(path.join(work, 'baseline'));
    mkdirSync(path.join(work, 'candidate'));
    cpSync(path.join(examples, 'orders-reference.csv'), path.join(work, 'baseline/orders.csv'));
    cpSync(path.join(examples, 'orders-comparison.csv'), path.join(work, 'candidate/orders.csv'));
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));
  const setup = { comparison: { file: 'examples/orders-comparison.xlsx' }, reference: { file: 'examples/orders-reference.json' }, keyPairs: ['order_id'] };

  it('list_files, describe_sheet, suggest_setup and check_setup', async () => {
    const { listFiles } = await import('../../src/tools/list-files');
    const { describeSheet } = await import('../../src/tools/describe-sheet');
    const { suggestSetup } = await import('../../src/tools/suggest-setup');
    valid('list_files', (await listFiles({ folder: examples } as never, s.context, FULL_TOOLS)).structured);
    valid('describe_sheet', (await describeSheet({ file: 'examples/orders-reference.csv' } as never, s.context, FULL_TOOLS)).structured);
    valid('suggest_setup', (await suggestSetup({ comparison: { file: 'examples/orders-comparison.csv' }, reference: { file: 'examples/orders-reference.csv' } } as never, s.context, FULL_TOOLS)).structured);
    valid('check_setup', (await s.check({ setup } as never)).structured);
  });
  it('compare, get_results, export_results and save_setup', async () => {
    const run = await s.compare({ setup });
    valid('compare', run.structured);
    valid('get_results', s.results({ run_id: run.structured.run_id!, section: 'grid', view: 'all_match_false' } as never).structured);
    valid('export_results', (await s.exportResults({ run_id: run.structured.run_id!, format: 'json' })).structured);
    valid('save_setup', s.saveSetup({ setup } as never).structured);
  });
  it('compare_batch', async () => {
    const batch = await s.compareBatch({ comparison_folder: 'candidate', reference_folder: 'baseline', setup: { keyPairs: ['order_id'], comparison: {}, reference: {} } } as never);
    valid('compare_batch', batch.structured);
  });
  it('a clean run validates too', async () => {
    const run = await s.compare({ setup: { comparison: { file: 'examples/orders-reference.csv' }, reference: { file: 'examples/orders-reference.csv' }, keyPairs: ['order_id'] } });
    expect(run.structured.verdict!.result).toBe('same');
    valid('compare', run.structured);
  });
  it('a result that is not an object, or has the wrong type of member, is refused (the schema says something)', () => {
    const validate = new Ajv2020({ strict: false }).compile(schemaOf('compare'));
    expect(validate('text')).toBe(false);
    expect(validate({ verdict: 5 })).toBe(false);
  });
});

describe('schemas/ holds the two file-format schemas as well', () => {
  it('lists them beside tools/', () => {
    expect(readdirSync(path.join(root, 'schemas')).sort()).toEqual(['pramaan-mcp-results.schema.json', 'pramaan-mcp-setup.schema.json', 'tools']);
  });
});
