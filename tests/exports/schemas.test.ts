/**
 * Export conformance and Setup input suites, the two JSON Schemas (SPEC §7.7, §7.8, §14.9). The schemas in schemas/ accept every
 * file the server writes, refuse each change of tests/expected/exports/schemas.json, and equal what the generator writes
 * from the server's own Zod schemas, byte for byte.
 */
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/server/validators/ajv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileSchemas } from '../../src/json-schemas';
import { copyScenarioFolder, setupFileOf } from '../support/scenario-folder';
import { differentialFolder, session } from '../support/session';
import { FULL_TOOLS, root } from '../support/tools';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/exports/schemas.json'), 'utf8'));
const setupCases = JSON.parse(readFileSync(path.join(root, 'tests/expected/exports/setups.json'), 'utf8')).cases;
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const resultsSchema = JSON.parse(read(expected.files.results));
const setupSchema = JSON.parse(read(expected.files.setup));
const validator = new AjvJsonSchemaValidator();
const accepts = (schema: object, value: unknown) => validator.getValidator(schema as never)(value).valid;

let work: string;
let scenarios: string;
const files: Record<string, any> = {};
beforeAll(async () => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-schemas-')));
  cpSync(differentialFolder, path.join(work, 'differential'), { recursive: true });
  scenarios = copyScenarioFolder();
  const exportOf = async (folder: string, setup: Parameters<ReturnType<typeof session>['compare']>[0]) => {
    const s = session([folder], {}, FULL_TOOLS);
    const run = await s.compare(setup);
    return JSON.parse(readFileSync((await s.exportResults({ run_id: run.structured.run_id!, format: 'json' })).structured.path, 'utf8'));
  };
  const d = path.join(work, 'differential');
  files.orders = await exportOf(d, { setup: { comparison: { file: 'candidate/orders.csv' }, reference: { file: 'baseline/orders.csv' }, keyPairs: ['order_id'], excludeColumns: ['generated_at'] } });
  files.dupes = await exportOf(d, { setup: { comparison: { file: 'candidate/dupes.csv' }, reference: { file: 'baseline/dupes.csv' }, keyPairs: ['id'] } });
  files.clean = await exportOf(d, { setup: { comparison: { file: 'candidate/clean.csv' }, reference: { file: 'baseline/clean.csv' }, keyPairs: ['id'] } });
  for (const name of ['EX-08', 'DU-06', 'RF-07']) files[name] = await exportOf(scenarios, { setup_file: setupFileOf(scenarios, name) });
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
  rmSync(scenarios, { recursive: true, force: true });
});

describe('the schema files', () => {
  it.each([
    ['results', resultsSchema],
    ['setup', setupSchema],
  ] as const)('%s: draft, title, type, format constants, no extra properties', (which, schema) => {
    const facts = expected.schemaFacts[which];
    expect(schema.$schema).toBe(facts.$schema);
    expect(schema.title).toBe(facts.title);
    expect(schema.type).toBe(facts.type);
    expect(schema.properties.format.const).toBe(facts.formatConst);
    expect(schema.properties[which === 'results' ? 'format_version' : 'formatVersion'].const).toBe(facts.formatVersionConst);
    expect(schema.additionalProperties).toBe(facts.additionalProperties);
  });

  it('equal what the generator writes from the Zod schemas, byte for byte', () => {
    const made = fileSchemas();
    expect(Object.keys(made).sort()).toEqual(['pramaan-mcp-results.schema.json', 'pramaan-mcp-setup.schema.json']);
    expect(made['pramaan-mcp-results.schema.json']).toBe(read(expected.files.results));
    expect(made['pramaan-mcp-setup.schema.json']).toBe(read(expected.files.setup));
  });
});

describe('the results schema accepts every file the server writes', () => {
  it.each(['orders', 'dupes', 'clean', 'EX-08', 'DU-06', 'RF-07'])('%s', (name) => {
    expect(accepts(resultsSchema, files[name])).toBe(true);
  });
});

/** Each change of schemas.json: a function that makes it on a copy of a valid file. */
const resultsChanges: Record<string, (f: any) => void> = {
  'R-01': (f) => delete f.format,
  'R-02': (f) => (f.format = 'pramaan-setup'),
  'R-03': (f) => (f.format_version = 2),
  'R-04': (f) => delete f.counts,
  'R-05': (f) => (f.verdict.result = 'maybe'),
  'R-06': (f) => (f.counts.all_match_true = '3'),
  'R-07': (f) => (f.rows = []),
  'R-08': (f) => delete f.differences.mismatches[0].cells[0].detail,
  'R-09': (f) => (f.differences.mismatches[0].cells[0].detail.kind = 'other'),
  'R-10': (f) => (f.differences.duplicates[0].handling.comparison = 'Merged'),
  'R-11': (f) => (f.differences.data_issues[0].side = 'Both'),
  'R-12': (f) => delete f.differences.only_in_reference,
  'R-13': (f) => (f.run_time = 'yesterday'),
};
const fileForResults = (id: string) => (id === 'R-10' ? files.dupes : id === 'R-11' ? files['EX-08'] : files.orders);

describe('the results schema refuses', () => {
  it.each(expected.resultsMustRefuse as { id: string; change: string }[])('$id: $change', ({ id }) => {
    const copy = structuredClone(fileForResults(id));
    expect(accepts(resultsSchema, copy), 'valid before the change').toBe(true);
    resultsChanges[id]!(copy);
    expect(accepts(resultsSchema, copy)).toBe(false);
  });
});

const setupCopy = () => structuredClone(setupCases['S-05'].content);
const setupChanges: Record<string, (f: any) => void> = {
  'T-01': (f) => (f.formatVersion = 2),
  'T-02': (f) => (f.format = 'pramaan-setup'),
  'T-03': (f) => delete f.keyPairs,
  'T-04': (f) => (f.keyPairs = []),
  'T-05': (f) => (f.comparison.aggregation = 'Sum'),
  'T-06': (f) => (f.threshold = -1),
  'T-07': (f) => (f.rows = []),
  'T-08': (f) => (f.comparison.filters = [{ column: 'status', condition: 'Matches', values: ['x'] }]),
  'T-09': (f) => (f.comparePairs[0].function = 'Median'),
  'T-10': (f) => (f.ignoreSign = 'no'),
};

describe('the setup schema', () => {
  it('accepts the content of every setup file case that is an MCP setup file', () => {
    for (const [id, c] of Object.entries<any>(setupCases)) {
      if (c.content?.format === 'pramaan-mcp-setup') expect(accepts(setupSchema, c.content), id).toBe(true);
    }
  });

  it.each(expected.setupMustRefuse as { id: string; change: string }[])('refuses $id: $change', ({ id }) => {
    const copy = setupCopy();
    expect(accepts(setupSchema, copy), 'valid before the change').toBe(true);
    setupChanges[id]!(copy);
    expect(accepts(setupSchema, copy)).toBe(false);
  });

  it('accepts T-11: a side with no file (a batch template)', () => {
    const copy = setupCopy();
    delete copy.comparison.file;
    expect(accepts(setupSchema, copy)).toBe(true);
  });

  it('accepts T-12: no comparePairs and no excludeColumns', () => {
    const copy = setupCases['S-09'].content ? structuredClone(setupCases['S-09'].content) : setupCopy();
    delete copy.comparePairs;
    delete copy.excludeColumns;
    expect(accepts(setupSchema, copy)).toBe(true);
  });
});
