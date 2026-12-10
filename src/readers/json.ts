/**
 * The JSON and JSON Lines readers (SPEC §6.4, §6.5): a JSON file, or one JSON object per line, becomes the engine's
 * `Sheet`: a header row and one data row per record. Members become columns (nested objects flattened with dots, arrays
 * kept as compact JSON text); values keep their original text (SPEC §6.1 rule 1) and are never guessed: a JSON number is
 * a number with its display text as written, unless a 64-bit float cannot hold it exactly, which then stays text, as
 * written, so a 19-digit ID compares exactly. Nothing here compares values: the engine does.
 *
 * Decisions this module makes where SPEC leaves room are listed in docs/phase-3-report.md §5 (D1 to D12).
 */
import { BLANK, type Sheet, type Value } from '../../vendor/pramaan/src/engine/index';
import { ToolError } from '../errors';
import { lineLocations, type RowLocations } from '../locations';
import {
  JsonParser,
  JsonSyntaxError,
  bytePosition,
  firstInvalidUtf8,
  parseJson,
  positionOf,
  type JsonNode,
} from './json-parse';

export type ObjectNode = Extract<JsonNode, { t: 'obj' }>;

export type RecordsHow = 'top-level array' | 'records option' | 'found within two levels' | 'single object' | 'documents';

/** Where the records of a JSON file came from (SPEC §6.4). */
export interface RecordsFrom {
  /** The RFC 6901 pointer of the records array; `''` for the top level or, with `how` "single object", the whole file. */
  pointer: string;
  how: RecordsHow;
  records: number;
}

export interface JsonColumn {
  header: string;
  /** The member names from the record down to this value. */
  path: string[];
  /** Records whose member is JSON `null`. */
  nulls: number;
  /** Records that lack the member. */
  missing: number;
}

export interface JsonRead {
  sheet: Sheet;
  locations: RowLocations;
  columns: JsonColumn[];
  /** Member names (as flattened names) written twice in one object, with the number of records that do (SPEC §6.4). */
  duplicateMembers: { name: string; records: number }[];
  /** Null for JSON Lines. */
  recordsFrom: RecordsFrom | null;
}

// ---- JSON Pointer (RFC 6901) ----

/** The reference tokens of a pointer, or null when it is not a valid JSON Pointer. */
export function parsePointer(pointer: string): string[] | null {
  if (pointer === '') return [];
  if (!pointer.startsWith('/')) return null;
  const tokens = pointer.slice(1).split('/');
  const out: string[] = [];
  for (const token of tokens) {
    if (/~(?![01])/.test(token)) return null;
    out.push(token.replace(/~1/g, '/').replace(/~0/g, '~'));
  }
  return out;
}

export const encodePointer = (tokens: readonly string[]): string => tokens.map((token) => `/${token.replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');

function resolve(root: JsonNode, tokens: readonly string[]): JsonNode | undefined {
  let node: JsonNode | undefined = root;
  for (const token of tokens) {
    if (node?.t === 'obj') node = node.members.get(token);
    else if (node?.t === 'arr' && /^(0|[1-9][0-9]*)$/.test(token)) node = node.items[Number(token)];
    else return undefined;
  }
  return node;
}

// ---- numbers ----

/** The significant digits of a decimal number in plain or scientific notation, and where the decimal point falls. */
function significant(text: string): { digits: string; point: number } {
  const unsigned = text.startsWith('-') ? text.slice(1) : text;
  const [mantissa = '', exponent = '0'] = unsigned.toLowerCase().split('e');
  const [whole = '', fraction = ''] = mantissa.split('.');
  let digits = whole + fraction;
  let point = whole.length + Number(exponent);
  const lead = digits.length - digits.replace(/^0+/, '').length;
  digits = digits.slice(lead);
  point -= lead;
  digits = digits.replace(/0+$/, '');
  return digits === '' ? { digits: '', point: 0 } : { digits, point };
}

/** A JSON number as a value: a number with its text as written, or, when a 64-bit float cannot hold it exactly, text as written (SPEC §6.4). */
export function numberValue(text: string): Value {
  const n = Number(text);
  if (Number.isFinite(n)) {
    const a = significant(text);
    const b = significant(String(n));
    if (a.digits === b.digits && a.point === b.point) return { type: 'number', number: n === 0 ? 0 : n, display: text, format: 'General' };
  }
  return { type: 'text', text };
}

// ---- values and flattening ----

/** An array, or an object with no members, as compact JSON text: object members sorted by name, numbers as written (SPEC §6.4). */
function compact(node: JsonNode): string {
  switch (node.t) {
    case 'null':
      return 'null';
    case 'bool':
      return node.v ? 'true' : 'false';
    case 'num':
      return node.text;
    case 'str':
      return JSON.stringify(node.v);
    case 'arr':
      return `[${node.items.map(compact).join(',')}]`;
    case 'obj': {
      const names = [...node.members.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${names.map((name) => `${JSON.stringify(name)}:${compact(node.members.get(name)!)}`).join(',')}}`;
    }
  }
}

function leafValue(node: JsonNode): Value {
  switch (node.t) {
    case 'null':
      return BLANK;
    case 'bool':
      return { type: 'boolean', boolean: node.v };
    case 'num':
      return numberValue(node.text);
    case 'str':
      return { type: 'text', text: node.v };
    default:
      return { type: 'text', text: compact(node) };
  }
}

interface Leaf {
  path: string[];
  node: JsonNode;
}

/** The values of one record: nested objects are flattened (an object with no members is the text `{}`); names written twice are noted. */
function flatten(object: ObjectNode, path: string[], leaves: Leaf[], duplicates: Set<string>): void {
  for (const name of object.duplicates) duplicates.add([...path, name].join('.'));
  for (const [name, node] of object.members) {
    const here = [...path, name];
    if (node.t === 'obj' && node.members.size > 0) flatten(node, here, leaves, duplicates);
    else leaves.push({ path: here, node });
  }
}

/** The table of a list of records. */
export function buildTable(name: string, records: readonly ObjectNode[]): { sheet: Sheet; columns: JsonColumn[]; duplicateMembers: JsonRead['duplicateMembers'] } {
  const columns: JsonColumn[] = [];
  const index = new Map<string, number>();
  const rows: Value[][] = [];
  const duplicateCounts = new Map<string, number>();
  const present: number[] = [];
  for (const record of records) {
    const leaves: Leaf[] = [];
    const duplicates = new Set<string>();
    flatten(record, [], leaves, duplicates);
    const row: Value[] = [];
    for (const { path, node } of leaves) {
      const key = JSON.stringify(path);
      let column = index.get(key);
      if (column === undefined) {
        column = columns.length;
        index.set(key, column);
        columns.push({ header: path.join('.'), path, nulls: 0, missing: 0 });
        present.push(0);
      }
      present[column]!++;
      if (node.t === 'null') columns[column]!.nulls++;
      row[column] = leafValue(node);
    }
    for (const duplicate of duplicates) duplicateCounts.set(duplicate, (duplicateCounts.get(duplicate) ?? 0) + 1);
    rows.push(row);
  }
  const columnCount = columns.length;
  columns.forEach((column, c) => {
    column.missing = records.length - present[c]!;
  });
  const header: Value[] = columns.map((column): Value => (column.header === '' ? BLANK : { type: 'text', text: column.header }));
  const sheet: Sheet = {
    name,
    rows: [header, ...rows.map((row) => Array.from({ length: columnCount }, (_, c) => row[c] ?? BLANK))],
    columnCount,
    merges: [],
    hiddenRows: [],
    date1904: false,
  };
  return { sheet, columns, duplicateMembers: [...duplicateCounts].map(([duplicate, count]) => ({ name: duplicate, records: count })) };
}

// ---- decoding ----

/** Strict UTF-8 text without a byte order mark, or a `ToolError` that says where the first bad byte is. */
export function decode(bytes: Uint8Array, fileName: string, kind: 'JSON' | 'JSON Lines' | 'YAML'): string {
  const bad = firstInvalidUtf8(bytes);
  if (bad !== -1) {
    const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    const { line, column } = bytePosition(bytes, bad, bom);
    throw new ToolError(`${fileName} is not valid UTF-8 at line ${line}, column ${column}. ${kind} files must be UTF-8.`);
  }
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

const syntaxMessage = (fileName: string, kind: 'JSON' | 'JSON Lines', line: number, column: number, reason: string): string =>
  `${fileName} is not valid ${kind} at line ${line}, column ${column}: ${reason}.`;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const KIND_TEXT: Record<JsonNode['t'], string> = { null: 'null', bool: 'a boolean', num: 'a number', str: 'a string', arr: 'an array', obj: 'an object' };

// ---- JSON ----

interface Candidate {
  tokens: string[];
  items: JsonNode[];
}

const isArrayOfObjects = (node: JsonNode): node is Extract<JsonNode, { t: 'arr' }> => node.t === 'arr' && node.items.every((item) => item.t === 'obj');

/** The arrays of objects among the members of an object and of those members, in file order (SPEC §6.4: within two levels). */
function candidatesIn(root: ObjectNode): Candidate[] {
  const found: Candidate[] = [];
  for (const [name, node] of root.members) {
    if (isArrayOfObjects(node)) found.push({ tokens: [name], items: node.items });
    else if (node.t === 'obj') {
      for (const [inner, child] of node.members) if (isArrayOfObjects(child)) found.push({ tokens: [name, inner], items: child.items });
    }
  }
  return found;
}

const candidateList = (found: readonly Candidate[]): string =>
  found.map((c) => `${c.tokens.length === 0 ? 'the top level' : encodePointer(c.tokens)} (${plural(c.items.length, 'record')})`).join(', ');

/** What differs between the JSON and YAML messages about the top level. */
export interface RecordsFlavor {
  advice: string;
}
export const JSON_FLAVOR: RecordsFlavor = { advice: 'A JSON file holds an array of objects, or an object that holds one.' };
export const YAML_FLAVOR: RecordsFlavor = { advice: 'A YAML file holds a list of mappings, or a mapping that holds one.' };

/** The records of a parsed JSON or YAML file, and where they came from. */
export function findRecords(root: JsonNode, fileName: string, option: string | undefined, flavor: RecordsFlavor = JSON_FLAVOR): { items: JsonNode[]; pointer: string; how: RecordsHow; single: boolean } {
  if (option !== undefined && option !== '') {
    const tokens = parsePointer(option);
    if (tokens === null) throw new ToolError(`The records option must be a valid JSON Pointer, such as "/data/orders"; got "${option}".`);
    const target = resolve(root, tokens);
    if (target === undefined) {
      const found = root.t === 'obj' ? candidatesIn(root) : root.t === 'arr' && isArrayOfObjects(root) ? [{ tokens: [], items: root.items }] : [];
      throw new ToolError(`${fileName}: the records pointer ${option} finds nothing. ${found.length === 0 ? 'The file holds no array of objects.' : `Arrays of objects in the file: ${candidateList(found)}.`}`);
    }
    if (target.t !== 'arr') throw new ToolError(`${fileName}: the records pointer ${option} points to ${KIND_TEXT[target.t]}, not an array of objects.`);
    return { items: target.items, pointer: encodePointer(tokens), how: 'records option', single: false };
  }
  if (root.t === 'arr') return { items: root.items, pointer: '', how: 'top-level array', single: false };
  if (root.t === 'obj') {
    const found = candidatesIn(root);
    if (found.length === 1) return { items: found[0]!.items, pointer: encodePointer(found[0]!.tokens), how: 'found within two levels', single: false };
    if (found.length > 1) {
      throw new ToolError(`${fileName} holds more than one array of objects, so the records option must say which: ${candidateList(found)}.`);
    }
    return { items: [root], pointer: '', how: 'single object', single: true };
  }
  throw new ToolError(`${fileName}: the top level is ${KIND_TEXT[root.t]}, so there are no records. ${flavor.advice}`);
}

/** Reads a JSON file (SPEC §6.4). Throws a `ToolError` that says what is wrong and, for a syntax error, where. */
export function readJson(bytes: Uint8Array, tableName: string, fileName: string, options: { records?: string | undefined } = {}): JsonRead {
  const text = decode(bytes, fileName, 'JSON');
  let root: JsonNode;
  try {
    root = parseJson(text);
  } catch (error) {
    if (!(error instanceof JsonSyntaxError)) throw error;
    const { line, column } = positionOf(text, error.offset);
    throw new ToolError(syntaxMessage(fileName, 'JSON', line, column, error.reason));
  }
  const found = findRecords(root, fileName, options.records);
  const records: ObjectNode[] = [];
  found.items.forEach((item, i) => {
    if (item.t !== 'obj') throw new ToolError(`${fileName}: record ${i + 1} (${found.pointer}/${i}) is not a JSON object.`);
    records.push(item);
  });
  const table = buildTable(tableName, records);
  return {
    ...table,
    locations: { kind: 'records', pointer: found.single ? null : found.pointer },
    recordsFrom: { pointer: found.pointer, how: found.how, records: records.length },
  };
}

// ---- JSON Lines ----

/** Reads a JSON Lines file (SPEC §6.5): each line that is not blank is one JSON object. */
export function readJsonLines(bytes: Uint8Array, tableName: string, fileName: string): JsonRead {
  const text = decode(bytes, fileName, 'JSON Lines');
  const records: ObjectNode[] = [];
  const lines: number[] = [];
  let lineNumber = 0;
  for (let start = 0; start <= text.length; ) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = text.length;
    lineNumber++;
    let line = text.slice(start, end);
    if (line.endsWith('\r')) line = line.slice(0, -1);
    start = end + 1;
    if (/^[ \t\r]*$/.test(line)) continue;
    let node: JsonNode;
    try {
      node = new JsonParser(line).parseDocument();
    } catch (error) {
      if (!(error instanceof JsonSyntaxError)) throw error;
      throw new ToolError(syntaxMessage(fileName, 'JSON Lines', lineNumber, positionOf(line, error.offset).column, error.reason));
    }
    if (node.t !== 'obj') throw new ToolError(`${fileName}: line ${lineNumber} is not a JSON object.`);
    records.push(node);
    lines.push(lineNumber);
  }
  return { ...buildTable(tableName, records), locations: lineLocations(lines), recordsFrom: null };
}
