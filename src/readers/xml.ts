/**
 * The XML reader (SPEC §6.6): an XML file becomes the engine's `Sheet`, one data row per record element. Columns are
 * attributes (`@name`), child elements (nested ones flattened with dots) and an element's own text beside child
 * elements or attributes (`#text`); a child element that repeats becomes text: a compact JSON array of its values.
 * Every value is text, because XML has no types, and an empty element is blank. Namespace prefixes are dropped unless
 * that would make two columns the same. DTDs and external entities are never loaded and no entity is expanded
 * (`xml-parse.ts`). Nothing here compares values: the engine does.
 *
 * Decisions this module makes where SPEC leaves room are listed in docs/phase-8-report.md §5 (D-X1 and following).
 */
import { BLANK, type Sheet, type Value } from '../../vendor/pramaan/src/engine/index';
import { ToolError } from '../errors';
import type { RowLocations } from '../locations';
import { bytePosition, firstInvalidUtf8, positionOf } from './json-parse';
import { parseXml, XmlEntityDeclared, XmlSyntaxError, type XmlElement } from './xml-parse';

export type XmlRecordsHow = 'repeated under the root' | 'records option';

export interface XmlRecordsFrom {
  /** The element path of the records as the records option writes it (`Orders/Order`), without a leading slash. */
  pointer: string;
  how: XmlRecordsHow;
  records: number;
}

export interface XmlColumn {
  header: string;
  /** The column as a relative path: `Amount/@currency`. */
  path: string;
  /** Records that lack the column (an element that is present and empty is not missing). */
  missing: number;
}

export interface XmlRead {
  sheet: Sheet;
  locations: RowLocations;
  columns: XmlColumn[];
  recordsFrom: XmlRecordsFrom;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const localName = (name: string): string => name.slice(name.indexOf(':') + 1);
const isNamespaceDeclaration = (name: string): boolean => name === 'xmlns' || name.startsWith('xmlns:');
const dataAttributes = (element: XmlElement) => element.attributes.filter((attribute) => !isNamespaceDeclaration(attribute.name));
const childElements = (element: XmlElement): XmlElement[] => element.children.filter((child): child is XmlElement => typeof child !== 'string');
const textOf = (element: XmlElement): string => element.children.filter((child): child is string => typeof child === 'string').join('');
const isWhiteSpace = (text: string): boolean => /^[ \t\n\r]*$/.test(text);

export const RECORDS_NOT_PATH_MESSAGE = (given: string): string => `The records option must be an element path such as "Orders/Order"; got "${given}".`;

// ---- decoding ----

const LATIN_LABELS = new Set(['iso-8859-1', 'iso_8859-1', 'latin1', 'l1', 'windows-1252', 'cp1252', 'us-ascii', 'ascii']);

/** The text of an XML file: UTF-8 (a byte order mark removed), UTF-16 with a byte order mark, or the Latin-1 family when the XML declaration says so. */
function decode(bytes: Uint8Array, fileName: string): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: false, ignoreBOM: false }).decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be', { fatal: false, ignoreBOM: false }).decode(bytes.subarray(2));
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  const head = new TextDecoder('latin1').decode(bytes.subarray(bom, bom + 300));
  const declared = /^<\?xml[^?]*?\bencoding\s*=\s*["']([A-Za-z0-9._-]+)["']/.exec(head)?.[1]?.toLowerCase();
  if (declared !== undefined && LATIN_LABELS.has(declared)) return new TextDecoder('windows-1252').decode(bytes.subarray(bom));
  if (declared !== undefined && declared !== 'utf-8' && declared !== 'utf8') {
    throw new ToolError(`${fileName} declares the encoding ${declared}, which Pramaan MCP does not read. XML files must be UTF-8, UTF-16 with a byte order mark, ISO-8859-1 or windows-1252.`);
  }
  const bad = firstInvalidUtf8(bytes);
  if (bad !== -1) {
    const { line, column } = bytePosition(bytes, bad, bom);
    throw new ToolError(`${fileName} is not valid UTF-8 at line ${line}, column ${column}. XML files must be UTF-8, or say otherwise in the XML declaration.`);
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(bom));
}

// ---- finding the records ----

interface Step {
  element: XmlElement;
  /** Position among the siblings of the same name, and how many there are. */
  index: number;
  siblings: number;
}

interface Candidate {
  path: string;
  elements: number;
}

/** Every element path under which some parent holds two or more children of one name, with the number of elements at that path, in document order. */
function candidatesOf(root: XmlElement): Candidate[] {
  const found = new Map<string, { elements: number; repeats: boolean }>();
  const visit = (element: XmlElement, path: string): void => {
    const groups = new Map<string, XmlElement[]>();
    for (const child of childElements(element)) {
      const list = groups.get(child.name);
      if (list) list.push(child);
      else groups.set(child.name, [child]);
    }
    for (const [name, list] of groups) {
      const childPath = `${path}/${localName(name)}`;
      const entry = found.get(childPath) ?? { elements: 0, repeats: false };
      entry.elements += list.length;
      entry.repeats ||= list.length >= 2;
      found.set(childPath, entry);
      for (const child of list) visit(child, childPath);
    }
  };
  const rootPath = localName(root.name);
  visit(root, rootPath);
  return [...found].filter(([, entry]) => entry.repeats).map(([path, entry]) => ({ path, elements: entry.elements }));
}

const candidateList = (found: readonly Candidate[]): string => found.map((c) => `${c.path} (${plural(c.elements, 'element')})`).join(', ');

/** Elements matching a records path, each with the chain of steps that leads to it. */
function matchPath(root: XmlElement, steps: readonly string[]): Step[][] {
  const matches = (element: XmlElement, step: string): boolean => element.name === step || localName(element.name) === step;
  if (!matches(root, steps[0]!)) return [];
  let chains: Step[][] = [[{ element: root, index: 1, siblings: 1 }]];
  for (const step of steps.slice(1)) {
    const next: Step[][] = [];
    for (const chain of chains) {
      const parent = chain[chain.length - 1]!.element;
      const same = childElements(parent).filter((child) => matches(child, step));
      same.forEach((element, k) => next.push([...chain, { element, index: k + 1, siblings: same.length }]));
    }
    chains = next;
  }
  return chains;
}

/** `/Orders/Order[3]`: the last step always carries its position; an earlier step only when its parent has several of that name. */
function locationPath(chain: readonly Step[]): string {
  return chain
    .map((step, k) => {
      const name = localName(step.element.name);
      if (k === 0) return `/${name}`;
      return k === chain.length - 1 || step.siblings > 1 ? `/${name}[${step.index}]` : `/${name}`;
    })
    .join('');
}

function findRecords(root: XmlElement, fileName: string, option: string | undefined): { chains: Step[][]; pointer: string; how: XmlRecordsHow } {
  if (option !== undefined && option !== '') {
    const steps = (option.startsWith('/') ? option.slice(1) : option).split('/');
    if (steps.some((step) => step === '' || /\s/.test(step))) throw new ToolError(RECORDS_NOT_PATH_MESSAGE(option));
    const chains = matchPath(root, steps);
    if (chains.length === 0) {
      const found = candidatesOf(root);
      throw new ToolError(`${fileName}: the records path ${steps.join('/')} finds nothing. ${found.length === 0 ? 'The file holds no element that repeats.' : `Elements that repeat in the file: ${candidateList(found)}.`}`);
    }
    return { chains, pointer: steps.join('/'), how: 'records option' };
  }
  const groups = new Map<string, XmlElement[]>();
  for (const child of childElements(root)) {
    const list = groups.get(child.name);
    if (list) list.push(child);
    else groups.set(child.name, [child]);
  }
  const repeated = [...groups].filter(([, list]) => list.length >= 2);
  if (repeated.length === 1) {
    const [name, list] = repeated[0]!;
    const chains = list.map((element, k): Step[] => [
      { element: root, index: 1, siblings: 1 },
      { element, index: k + 1, siblings: list.length },
    ]);
    return { chains, pointer: `${localName(root.name)}/${localName(name)}`, how: 'repeated under the root' };
  }
  const found = candidatesOf(root);
  if (found.length === 0) {
    const first = childElements(root)[0];
    throw new ToolError(`${fileName} has no element that repeats, so the records option must name the records, for example ${localName(root.name)}${first ? `/${localName(first.name)}` : ''}.`);
  }
  if (repeated.length === 0) {
    throw new ToolError(`${fileName} has no element that repeats directly under the root, so the records option must say which of these to use: ${candidateList(found)}.`);
  }
  throw new ToolError(`${fileName} has more than one element that repeats directly under the root, so the records option must say which: ${candidateList(found)}.`);
}

// ---- values ----

interface Field {
  /** The raw (prefixed) names from the record down to the value. */
  tokens: string[];
  value: string;
}

/** A leaf: no attributes of its own and no child elements. */
const isLeaf = (element: XmlElement): boolean => dataAttributes(element).length === 0 && childElements(element).length === 0;

const sortedNames = (names: string[]): string[] => names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** An element as compact JSON text (used for repeated children): a leaf is its text, anything else an object with sorted members. */
function jsonOf(element: XmlElement): string {
  if (isLeaf(element)) return JSON.stringify(textOf(element));
  const members = new Map<string, string>();
  for (const attribute of dataAttributes(element)) members.set(`@${attribute.name}`, JSON.stringify(attribute.value));
  const text = textOf(element);
  if (!isWhiteSpace(text)) members.set('#text', JSON.stringify(text));
  const groups = new Map<string, XmlElement[]>();
  for (const child of childElements(element)) {
    const list = groups.get(child.name);
    if (list) list.push(child);
    else groups.set(child.name, [child]);
  }
  for (const [name, list] of groups) members.set(name, list.length === 1 ? jsonOf(list[0]!) : `[${list.map(jsonOf).join(',')}]`);
  return `{${sortedNames([...members.keys()]).map((name) => `${JSON.stringify(name)}:${members.get(name)!}`).join(',')}}`;
}

/** The fields of an element's content: attributes, then its own text, then its children (SPEC §6.6). */
function flatten(element: XmlElement, prefix: string[], out: Field[]): void {
  for (const attribute of dataAttributes(element)) out.push({ tokens: [...prefix, `@${attribute.name}`], value: attribute.value });
  const text = textOf(element);
  if (!isWhiteSpace(text)) out.push({ tokens: [...prefix, '#text'], value: text });
  const groups = new Map<string, XmlElement[]>();
  for (const child of childElements(element)) {
    const list = groups.get(child.name);
    if (list) list.push(child);
    else groups.set(child.name, [child]);
  }
  for (const [name, list] of groups) {
    if (list.length >= 2) out.push({ tokens: [...prefix, name], value: `[${list.map(jsonOf).join(',')}]` });
    else if (isLeaf(list[0]!)) out.push({ tokens: [...prefix, name], value: textOf(list[0]!) });
    else flatten(list[0]!, [...prefix, name], out);
  }
}

/** Reads an XML file (SPEC §6.6). Throws a `ToolError` that says what is wrong and, for a syntax error, where. */
export function readXml(bytes: Uint8Array, tableName: string, fileName: string, options: { records?: string | undefined } = {}): XmlRead {
  const text = decode(bytes, fileName);
  let root: XmlElement;
  try {
    root = parseXml(text).root;
  } catch (error) {
    if (error instanceof XmlEntityDeclared) {
      const { line, column } = positionOf(text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text, error.offset);
      throw new ToolError(`${fileName} declares an entity at line ${line}, column ${column}. Pramaan MCP never loads a DTD or an external entity and never expands entities, so the file was not read.`);
    }
    if (!(error instanceof XmlSyntaxError)) throw error;
    const { line, column } = positionOf(text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text, error.offset);
    throw new ToolError(`${fileName} is not valid XML at line ${line}, column ${column}: ${error.reason}.`);
  }
  const found = findRecords(root, fileName, options.records);

  // Columns are identified by their raw (prefixed) names, in the order first seen.
  const columns: { tokens: string[]; key: string }[] = [];
  const index = new Map<string, number>();
  const present: number[] = [];
  const rows: Map<number, string>[] = [];
  for (const chain of found.chains) {
    const fields: Field[] = [];
    flatten(chain[chain.length - 1]!.element, [], fields);
    const row = new Map<number, string>();
    for (const field of fields) {
      const key = JSON.stringify(field.tokens);
      let column = index.get(key);
      if (column === undefined) {
        column = columns.length;
        index.set(key, column);
        columns.push({ tokens: field.tokens, key });
        present.push(0);
      }
      if (!row.has(column)) present[column]!++;
      row.set(column, field.value);
    }
    rows.push(row);
  }

  // Namespace prefixes are dropped unless two columns would then have the same header.
  const strip = (token: string): string => (token.startsWith('@') ? `@${localName(token.slice(1))}` : localName(token));
  const stripped = columns.map((column) => column.tokens.map(strip).join('.'));
  const raw = columns.map((column) => column.tokens.join('.'));
  const uses = new Map<string, Set<string>>();
  stripped.forEach((header, c) => {
    const set = uses.get(header) ?? new Set<string>();
    set.add(raw[c]!);
    uses.set(header, set);
  });
  const keepsPrefixes = stripped.map((header) => uses.get(header)!.size > 1);
  const headers = stripped.map((header, c) => (keepsPrefixes[c] ? raw[c]! : header));

  const columnCount = columns.length;
  const headerRow: Value[] = headers.map((header): Value => (header === '' ? BLANK : { type: 'text', text: header }));
  const dataRows = rows.map((row) =>
    Array.from({ length: columnCount }, (_, c): Value => {
      const value = row.get(c);
      return value === undefined || value === '' ? BLANK : { type: 'text', text: value };
    }),
  );
  const sheet: Sheet = { name: tableName, rows: [headerRow, ...dataRows], columnCount, merges: [], hiddenRows: [], date1904: false };
  return {
    sheet,
    locations: { kind: 'elements', paths: found.chains.map(locationPath) },
    columns: columns.map((column, c): XmlColumn => ({ header: headers[c]!, path: (keepsPrefixes[c] ? column.tokens : column.tokens.map(strip)).join('/'), missing: found.chains.length - present[c]! })),
    recordsFrom: { pointer: found.pointer, how: found.how, records: found.chains.length },
  };
}
