/**
 * The YAML reader (SPEC §6.7): a YAML file is read with the YAML 1.2 core schema, so `NO`, `yes`, `on` and dates stay
 * text, and then mapped as JSON is (SPEC §6.4): records, flattening, `null` and missing members, arrays as compact JSON
 * text, and a repeated key keeping its last value. A file of several documents gives one record per document.
 *
 * Decisions this module makes where SPEC leaves room are listed in docs/phase-8-report.md §5 (D-Y1 and following):
 * a number is a number only when its text as written is a JSON number (so `0x1F`, `0o17`, `+5`, `007` and `.inf` stay
 * text as written); the merge key `<<` is an ordinary member name; aliases are expanded within a budget.
 */
import { isAlias, isMap, isScalar, isSeq, parseAllDocuments, type Document, type Node } from 'yaml';
import { ToolError } from '../errors';
import { type RowLocations } from '../locations';
import { positionOf, type JsonNode } from './json-parse';
import { YAML_FLAVOR, buildTable, decode, findRecords, type JsonRead, type ObjectNode } from './json';
import { MAX_DEPTH } from './json-parse';

const JSON_NUMBER = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;

/** The most values that the aliases of a file may expand to: 100,000, or 50 times the file's size when that is more (D-Y3). */
export const aliasBudget = (bytes: number): number => Math.max(100_000, 50 * bytes);

class AliasBomb extends Error {}
class DeepNesting extends Error {}
class UnresolvedAlias extends Error {
  constructor(
    readonly name: string,
    readonly offset: number,
  ) {
    super(name);
  }
}

/** A YAML node as the JSON tree of SPEC §6.4. */
function convert(node: Node | null | undefined, doc: Document, state: { count: number; limit: number }, depth: number): JsonNode {
  if (++state.count > state.limit) throw new AliasBomb();
  if (depth > MAX_DEPTH) throw new DeepNesting();
  if (node === null || node === undefined) return { t: 'null' };
  if (isAlias(node)) {
    const target = node.resolve(doc);
    if (target === undefined) throw new UnresolvedAlias(node.source, node.range?.[0] ?? 0);
    return convert(target, doc, state, depth + 1);
  }
  if (isScalar(node)) {
    const value: unknown = node.value;
    if (value === null || value === undefined) return { t: 'null' };
    if (typeof value === 'boolean') return { t: 'bool', v: value };
    if (typeof value === 'number') {
      const source = node.source ?? String(value);
      return JSON_NUMBER.test(source) ? { t: 'num', text: source } : { t: 'str', v: source };
    }
    return { t: 'str', v: typeof value === 'string' ? value : String(value) };
  }
  if (isSeq(node)) return { t: 'arr', items: node.items.map((item) => convert(item as Node | null, doc, state, depth + 1)) };
  if (isMap(node)) {
    const members = new Map<string, JsonNode>();
    const duplicates: string[] = [];
    for (const pair of node.items) {
      const key = pair.key as Node | null;
      const name = isScalar(key) ? (key.value === null || key.value === undefined ? 'null' : typeof key.value === 'string' ? key.value : (key.source ?? String(key.value))) : JSON.stringify(convert(key, doc, state, depth + 1));
      if (members.has(name) && !duplicates.includes(name)) duplicates.push(name);
      members.set(name, convert(pair.value as Node | null, doc, state, depth + 1));
    }
    return { t: 'obj', members, duplicates };
  }
  return { t: 'null' };
}

const stripPosition = (message: string): string => (message.split('\n')[0] ?? message).replace(/ at line \d+, column \d+:?$/, '').replace(/[.:]+$/, '');

/** Reads a YAML file (SPEC §6.7). Throws a `ToolError` that says what is wrong and, for a syntax error, where. */
export function readYaml(bytes: Uint8Array, tableName: string, fileName: string, options: { records?: string | undefined } = {}): JsonRead {
  const text = decode(bytes, fileName, 'YAML');
  let docs: Document[];
  try {
    docs = parseAllDocuments(text, { schema: 'core', version: '1.2', uniqueKeys: false, merge: false }) as Document[];
  } catch (error) {
    if (error instanceof RangeError) throw new ToolError(`${fileName}: nested more than ${MAX_DEPTH} levels deep.`);
    throw error;
  }
  for (const doc of docs) {
    const first = doc.errors[0];
    if (first) {
      const at = first.linePos?.[0];
      const where = at ? `line ${at.line}, column ${at.col}` : 'an unknown position';
      throw new ToolError(`${fileName} is not valid YAML at ${where}: ${stripPosition(first.message)}.`);
    }
  }

  const state = { count: 0, limit: aliasBudget(bytes.length) };
  const convertAll = (): { number: number; node: JsonNode }[] => {
    try {
      return docs.map((doc, i) => ({ number: i + 1, node: convert(doc.contents as Node | null, doc, state, 0) }));
    } catch (error) {
      if (error instanceof AliasBomb) throw new ToolError(`${fileName}: its aliases expand to more than ${state.limit} values, which is refused as an alias expansion attack.`);
      if (error instanceof DeepNesting) throw new ToolError(`${fileName}: nested more than ${MAX_DEPTH} levels deep.`);
      if (error instanceof UnresolvedAlias) {
        const { line, column } = positionOf(text, error.offset);
        throw new ToolError(`${fileName} is not valid YAML at line ${line}, column ${column}: the alias *${error.name} has no anchor.`);
      }
      throw error;
    }
  };
  const documents = convertAll();
  const present = documents.filter((d) => d.node.t !== 'null');

  if (present.length > 1) {
    if (options.records !== undefined && options.records !== '') {
      throw new ToolError(`${fileName} holds several documents, which are read as one record each, so the records option does not apply.`);
    }
    const records: ObjectNode[] = [];
    for (const [i, d] of present.entries()) {
      if (d.node.t !== 'obj') throw new ToolError(`${fileName}: record ${i + 1} (document ${d.number}) is not a YAML mapping.`);
      records.push(d.node);
    }
    const locations: RowLocations = { kind: 'documents', numbers: present.map((d) => d.number) };
    return { ...buildTable(tableName, records), locations, recordsFrom: { pointer: '', how: 'documents', records: records.length } };
  }

  const root: JsonNode = present[0]?.node ?? { t: 'null' };
  const found = findRecords(root, fileName, options.records, YAML_FLAVOR);
  const records: ObjectNode[] = [];
  found.items.forEach((item, i) => {
    if (item.t !== 'obj') throw new ToolError(`${fileName}: record ${i + 1} (${found.pointer}/${i}) is not a YAML mapping.`);
    records.push(item);
  });
  return {
    ...buildTable(tableName, records),
    locations: { kind: 'records', pointer: found.single ? null : found.pointer },
    recordsFrom: { pointer: found.pointer, how: found.how, records: records.length },
  };
}

