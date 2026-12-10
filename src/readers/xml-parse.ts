/**
 * A small XML parser for the XML reader (SPEC §6.6). It is written for safety rather than for completeness, so that
 * reading a file can never load anything or grow without bound:
 *
 * - a DTD is never loaded: a DOCTYPE is skipped (its external identifier is never opened), and a DOCTYPE that declares
 *   any entity (`<!ENTITY`, parameter entities included) refuses the file, so no entity is ever expanded: the only
 *   references that exist are the five predefined entities and character references;
 * - nesting is limited to 256 levels;
 * - nothing here touches the network or the file system.
 *
 * It reads elements, attributes, text, CDATA sections, comments and processing instructions, and reports the first
 * error with its offset. Like every reader it never uses `Date`, `Intl` or locale functions (SPEC §6.1 rule 3).
 */

export interface XmlAttribute {
  name: string;
  value: string;
  /** Offset of the name, for messages. */
  offset: number;
}

export interface XmlElement {
  name: string;
  attributes: XmlAttribute[];
  /** Child elements and the pieces of text between them, in document order. */
  children: (XmlElement | string)[];
}

export const MAX_XML_DEPTH = 256;

/** A syntax error: what is wrong and where, as an offset into the parsed text (UTF-16 code units). */
export class XmlSyntaxError extends Error {
  constructor(
    readonly reason: string,
    readonly offset: number,
  ) {
    super(reason);
    this.name = 'XmlSyntaxError';
  }
}

/** A DOCTYPE that declares an entity: refused, never expanded (SPEC §6.6). */
export class XmlEntityDeclared extends Error {
  constructor(readonly offset: number) {
    super('entity declared');
    this.name = 'XmlEntityDeclared';
  }
}

const PREDEFINED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const isSpace = (c: number): boolean => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
const isNameStart = (c: number): boolean =>
  (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || c === 0x5f || c === 0x3a || (c >= 0xc0 && c !== 0xd7 && c !== 0xf7 && c <= 0x2ff) || c >= 0x370;
const isNameChar = (c: number): boolean => isNameStart(c) || (c >= 0x30 && c <= 0x39) || c === 0x2d || c === 0x2e || c === 0xb7;

/** True when a code point may appear in an XML document (XML 1.0 `Char`). */
const isXmlChar = (code: number): boolean =>
  code === 0x9 || code === 0xa || code === 0xd || (code >= 0x20 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) || (code >= 0x10000 && code <= 0x10ffff);

export interface XmlDocument {
  root: XmlElement;
}

/** Parses an XML document. Throws an `XmlSyntaxError` or, for a DOCTYPE that declares an entity, an `XmlEntityDeclared`. */
export function parseXml(source: string): XmlDocument {
  // Line ends are normalised first (XML 1.0 §2.11), which moves no line number and no column.
  const text = source.includes('\r') ? source.replace(/\r\n?/g, '\n') : source;
  const n = text.length;
  let i = 0;

  const fail = (reason: string, offset = i): never => {
    throw new XmlSyntaxError(reason, offset);
  };

  const skipSpace = (): void => {
    while (i < n && isSpace(text.charCodeAt(i))) i++;
  };

  const readName = (what: string): string => {
    const start = i;
    if (i >= n || !isNameStart(text.charCodeAt(i))) {
      if (i >= n) return fail('unexpected end of file');
      return fail(`unexpected character "${String.fromCodePoint(text.codePointAt(i)!)}" where ${what} should start`);
    }
    i++;
    while (i < n && isNameChar(text.charCodeAt(i))) i++;
    return text.slice(start, i);
  };

  /** The text of a reference at `i` (which is `&`), advancing past it. */
  const readReference = (): string => {
    const start = i;
    const semicolon = text.indexOf(';', i + 1);
    const body = semicolon === -1 ? '' : text.slice(i + 1, semicolon);
    if (semicolon === -1 || body === '' || body.length > 12 || /[\s<&]/.test(body)) {
      return fail('a "&" must begin an entity or character reference such as &amp;', start);
    }
    i = semicolon + 1;
    if (body.startsWith('#')) {
      const hex = body[1] === 'x';
      const digits = body.slice(hex ? 2 : 1);
      const valid = hex ? /^[0-9a-fA-F]+$/.test(digits) : /^[0-9]+$/.test(digits);
      const code = valid ? parseInt(digits, hex ? 16 : 10) : -1;
      if (!valid || !isXmlChar(code)) return fail(`invalid character reference &${body};`, start);
      return String.fromCodePoint(code);
    }
    const replacement = Object.hasOwn(PREDEFINED, body) ? PREDEFINED[body] : undefined;
    if (replacement === undefined) {
      return fail(`unknown entity &${body};; only &amp;, &lt;, &gt;, &quot;, &apos; and character references are read`, start);
    }
    return replacement;
  };

  /** Skips a comment at `i` (`<!--`). */
  const skipComment = (): void => {
    const end = text.indexOf('-->', i + 4);
    if (end === -1) fail('the comment that starts here is never closed');
    i = end + 3;
  };

  const skipProcessingInstruction = (): void => {
    const end = text.indexOf('?>', i + 2);
    if (end === -1) fail('the processing instruction that starts here is never closed');
    i = end + 2;
  };

  /** Skips a DOCTYPE at `i`. Nothing it names is opened; an entity declaration refuses the file. */
  const skipDoctype = (): void => {
    const start = i;
    i += 9;
    for (;;) {
      if (i >= n) return fail('the DOCTYPE that starts here is never closed', start);
      const c = text[i]!;
      if (c === '"' || c === "'") {
        const end = text.indexOf(c, i + 1);
        if (end === -1) return fail('the DOCTYPE that starts here is never closed', start);
        i = end + 1;
      } else if (c === '[') {
        i++;
        // The internal subset: declarations are skipped, and any entity declaration refuses the file.
        for (;;) {
          if (i >= n) return fail('the DOCTYPE that starts here is never closed', start);
          const d = text[i]!;
          if (d === ']') {
            i++;
            break;
          }
          if (text.startsWith('<!--', i)) skipComment();
          else if (text.startsWith('<?', i)) skipProcessingInstruction();
          else if (text.startsWith('<!ENTITY', i)) throw new XmlEntityDeclared(i);
          else if (d === '<') {
            // Another declaration (ELEMENT, ATTLIST, NOTATION): skipped to its closing ">" outside quotes.
            i++;
            while (i < n && text[i] !== '>') {
              const q = text[i]!;
              if (q === '"' || q === "'") {
                const end = text.indexOf(q, i + 1);
                if (end === -1) return fail('the DOCTYPE that starts here is never closed', start);
                i = end + 1;
              } else i++;
            }
            i++;
          } else i++;
        }
      } else if (c === '>') {
        i++;
        return;
      } else i++;
    }
  };

  let root: XmlElement | null = null;
  const stack: { element: XmlElement; offset: number }[] = [];

  while (i < n) {
    const c = text.charCodeAt(i);
    const top = stack.length > 0 ? stack[stack.length - 1]!.element : null;
    if (c !== 0x3c) {
      // Text.
      if (top === null) {
        if (isSpace(c)) {
          i++;
          continue;
        }
        return fail(root === null ? 'text is not allowed outside the root element' : 'unexpected content after the root element');
      }
      let piece = '';
      let from = i;
      while (i < n && text.charCodeAt(i) !== 0x3c) {
        if (text.charCodeAt(i) === 0x26) {
          piece += text.slice(from, i) + readReference();
          from = i;
        } else i++;
      }
      piece += text.slice(from, i);
      top.children.push(piece);
      continue;
    }
    // Markup.
    if (text.startsWith('<!--', i)) {
      skipComment();
    } else if (text.startsWith('<![CDATA[', i)) {
      if (top === null) return fail(root === null ? 'text is not allowed outside the root element' : 'unexpected content after the root element');
      const end = text.indexOf(']]>', i + 9);
      if (end === -1) return fail('the CDATA section that starts here is never closed');
      top.children.push(text.slice(i + 9, end));
      i = end + 3;
    } else if (text.startsWith('<?', i)) {
      skipProcessingInstruction();
    } else if (text.startsWith('<!DOCTYPE', i)) {
      if (root !== null || top !== null) return fail('a DOCTYPE is only allowed before the root element');
      skipDoctype();
    } else if (text.startsWith('</', i)) {
      const at = i;
      i += 2;
      const name = readName('the closing tag name');
      skipSpace();
      if (text[i] !== '>') return fail(i >= n ? 'unexpected end of file' : `unexpected character "${String.fromCodePoint(text.codePointAt(i)!)}" in the closing tag </${name}>`);
      i++;
      if (top === null) return fail(`closing tag </${name}> has no open tag`, at);
      if (top.name !== name) return fail(`closing tag </${name}> does not match the open tag <${top.name}>`, at);
      stack.pop();
    } else {
      const at = i;
      i++;
      if (top === null && root !== null) return fail('unexpected content after the root element', at);
      if (stack.length >= MAX_XML_DEPTH) return fail(`nested more than ${MAX_XML_DEPTH} levels deep`, at);
      const name = readName('the element name');
      const element: XmlElement = { name, attributes: [], children: [] };
      for (;;) {
        const before = i;
        skipSpace();
        const d = text[i];
        if (d === '>' || d === '/') {
          if (d === '/') {
            if (text[i + 1] !== '>') return fail(i + 1 >= n ? 'unexpected end of file' : `unexpected character "${String.fromCodePoint(text.codePointAt(i + 1)!)}" after "/"`, i + 1);
            i += 2;
            if (top === null) root = element;
            else top.children.push(element);
          } else {
            i++;
            if (top === null) root = element;
            else top.children.push(element);
            stack.push({ element, offset: at });
          }
          break;
        }
        if (i >= n) return fail('unexpected end of file');
        if (i === before) return fail(`unexpected character "${String.fromCodePoint(text.codePointAt(i)!)}" in the tag <${name}>`);
        const attributeAt = i;
        const attributeName = readName('an attribute name');
        skipSpace();
        if (text[i] !== '=') return fail(`attribute ${attributeName} has no value`, i >= n ? n : i);
        i++;
        skipSpace();
        const quote = text[i];
        if (quote !== '"' && quote !== "'") return fail(i >= n ? 'unexpected end of file' : `the value of attribute ${attributeName} must be in quotes`);
        i++;
        let value = '';
        let from = i;
        for (;;) {
          if (i >= n) return fail('unexpected end of file');
          const ch = text[i]!;
          if (ch === quote) break;
          if (ch === '<') return fail('the character "<" is not allowed in an attribute value');
          if (ch === '&') {
            value += text.slice(from, i) + readReference();
            from = i;
          } else if (ch === '\t' || ch === '\n') {
            value += `${text.slice(from, i)} `;
            i++;
            from = i;
          } else i++;
        }
        value += text.slice(from, i);
        i++;
        if (element.attributes.some((a) => a.name === attributeName)) return fail(`attribute ${attributeName} is written twice in <${name}>`, attributeAt);
        element.attributes.push({ name: attributeName, value, offset: attributeAt });
      }
    }
  }
  if (stack.length > 0) return fail(`unexpected end of file; <${stack[stack.length - 1]!.element.name}> is not closed`, n);
  if (root === null) return fail('unexpected end of file; the file has no root element', n);
  return { root };
}
