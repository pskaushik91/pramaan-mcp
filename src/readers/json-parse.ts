/**
 * A strict JSON parser for the JSON and JSON Lines readers (SPEC §6.4, §6.5). It exists, instead of `JSON.parse`, so that
 * the reader can keep what `JSON.parse` loses: a number's text exactly as written (a 19-digit ID, `1250.50`), the order
 * of members, a member written twice, and the line and column of the first error.
 *
 * It accepts RFC 8259 JSON and nothing else (no comments, trailing commas, single quotes, `NaN`, leading zeros or raw
 * control characters in strings). Like every reader it never uses `Date`, `Intl` or locale functions (SPEC §6.1 rule 3).
 */

export type JsonNode =
  | { t: 'null' }
  | { t: 'bool'; v: boolean }
  /** A number, as written. */
  | { t: 'num'; text: string }
  | { t: 'str'; v: string }
  | { t: 'arr'; items: JsonNode[] }
  /** Members in the order of their first appearance; a name written twice keeps its first place and its last value. */
  | { t: 'obj'; members: Map<string, JsonNode>; duplicates: string[] };

export const MAX_DEPTH = 256;

/** A syntax error: what is wrong and where, as an offset into the parsed text (UTF-16 code units). */
export class JsonSyntaxError extends Error {
  constructor(
    readonly reason: string,
    readonly offset: number,
  ) {
    super(reason);
    this.name = 'JsonSyntaxError';
  }
}

const hex4 = (code: number): string => code.toString(16).toUpperCase().padStart(4, '0');

/** A character as the error messages name it: itself, or `U+XXXX` for a control character. */
function describeChar(text: string, offset: number): string {
  const code = text.codePointAt(offset)!;
  return code < 0x20 || (code >= 0x7f && code <= 0x9f) ? `control character U+${hex4(code)}` : `character "${String.fromCodePoint(code)}"`;
}

const isDigit = (c: number): boolean => c >= 0x30 && c <= 0x39;
const isHex = (c: number): boolean => isDigit(c) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66);

export class JsonParser {
  private i = 0;

  constructor(private readonly text: string) {}

  /** The whole text must be one value, surrounded by whitespace at most. */
  parseDocument(): JsonNode {
    this.skip();
    const node = this.value(0);
    this.skip();
    if (this.i < this.text.length) throw new JsonSyntaxError(`unexpected ${describeChar(this.text, this.i)} after the end of the value`, this.i);
    return node;
  }

  private unexpected(): JsonSyntaxError {
    return this.i >= this.text.length ? new JsonSyntaxError('unexpected end of file', this.text.length) : new JsonSyntaxError(`unexpected ${describeChar(this.text, this.i)}`, this.i);
  }

  private skip(): void {
    const t = this.text;
    for (;;) {
      const c = t.charCodeAt(this.i);
      if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09) this.i++;
      else return;
    }
  }

  private value(depth: number): JsonNode {
    const c = this.text.charCodeAt(this.i);
    switch (c) {
      case 0x7b: // {
        return this.object(depth + 1);
      case 0x5b: // [
        return this.array(depth + 1);
      case 0x22: // "
        return { t: 'str', v: this.string() };
      case 0x74:
        return this.literal('true', { t: 'bool', v: true });
      case 0x66:
        return this.literal('false', { t: 'bool', v: false });
      case 0x6e:
        return this.literal('null', { t: 'null' });
      default:
        if (c === 0x2d || isDigit(c)) return this.number();
        throw this.unexpected();
    }
  }

  private literal(word: string, node: JsonNode): JsonNode {
    for (let k = 0; k < word.length; k++) {
      if (this.text.charCodeAt(this.i + k) !== word.charCodeAt(k)) {
        this.i += k;
        throw this.unexpected();
      }
    }
    this.i += word.length;
    return node;
  }

  private number(): JsonNode {
    const t = this.text;
    const start = this.i;
    if (t.charCodeAt(this.i) === 0x2d) this.i++;
    if (t.charCodeAt(this.i) === 0x30) this.i++;
    else if (isDigit(t.charCodeAt(this.i))) while (isDigit(t.charCodeAt(this.i))) this.i++;
    else throw this.unexpected();
    if (t.charCodeAt(this.i) === 0x2e) {
      this.i++;
      if (!isDigit(t.charCodeAt(this.i))) throw this.unexpected();
      while (isDigit(t.charCodeAt(this.i))) this.i++;
    }
    const e = t.charCodeAt(this.i);
    if (e === 0x65 || e === 0x45) {
      this.i++;
      const sign = t.charCodeAt(this.i);
      if (sign === 0x2b || sign === 0x2d) this.i++;
      if (!isDigit(t.charCodeAt(this.i))) throw this.unexpected();
      while (isDigit(t.charCodeAt(this.i))) this.i++;
    }
    return { t: 'num', text: t.slice(start, this.i) };
  }

  /** A string, from its opening quote; returns its value. */
  private string(): string {
    const t = this.text;
    this.i++; // the opening quote
    let out = '';
    let from = this.i;
    for (;;) {
      if (this.i >= t.length) throw new JsonSyntaxError('unexpected end of file', t.length);
      const c = t.charCodeAt(this.i);
      if (c === 0x22) {
        out += t.slice(from, this.i);
        this.i++;
        return out;
      }
      if (c < 0x20) throw new JsonSyntaxError(`raw control character U+${hex4(c)} in a string`, this.i);
      if (c !== 0x5c) {
        this.i++;
        continue;
      }
      out += t.slice(from, this.i);
      const at = this.i;
      this.i++;
      if (this.i >= t.length) throw new JsonSyntaxError('unexpected end of file', t.length);
      const escape = t.charCodeAt(this.i);
      switch (escape) {
        case 0x22:
          out += '"';
          break;
        case 0x5c:
          out += '\\';
          break;
        case 0x2f:
          out += '/';
          break;
        case 0x62:
          out += '\b';
          break;
        case 0x66:
          out += '\f';
          break;
        case 0x6e:
          out += '\n';
          break;
        case 0x72:
          out += '\r';
          break;
        case 0x74:
          out += '\t';
          break;
        case 0x75: {
          for (let k = 1; k <= 4; k++) if (!isHex(t.charCodeAt(this.i + k))) throw new JsonSyntaxError('invalid \\u escape', at);
          out += String.fromCharCode(Number.parseInt(t.slice(this.i + 1, this.i + 5), 16));
          this.i += 4;
          break;
        }
        default:
          throw new JsonSyntaxError(`invalid escape sequence "\\${String.fromCodePoint(t.codePointAt(this.i)!)}"`, at);
      }
      this.i++;
      from = this.i;
    }
  }

  private array(depth: number): JsonNode {
    if (depth > MAX_DEPTH) throw new JsonSyntaxError(`nested more than ${MAX_DEPTH} levels deep`, this.i);
    this.i++; // [
    const items: JsonNode[] = [];
    this.skip();
    if (this.text.charCodeAt(this.i) === 0x5d) {
      this.i++;
      return { t: 'arr', items };
    }
    for (;;) {
      this.skip();
      items.push(this.value(depth));
      this.skip();
      const c = this.text.charCodeAt(this.i);
      if (c === 0x2c) {
        this.i++;
        continue;
      }
      if (c === 0x5d) {
        this.i++;
        return { t: 'arr', items };
      }
      throw this.unexpected();
    }
  }

  private object(depth: number): JsonNode {
    if (depth > MAX_DEPTH) throw new JsonSyntaxError(`nested more than ${MAX_DEPTH} levels deep`, this.i);
    this.i++; // {
    const members = new Map<string, JsonNode>();
    const duplicates: string[] = [];
    this.skip();
    if (this.text.charCodeAt(this.i) === 0x7d) {
      this.i++;
      return { t: 'obj', members, duplicates };
    }
    for (;;) {
      this.skip();
      if (this.text.charCodeAt(this.i) !== 0x22) throw this.unexpected();
      const name = this.string();
      this.skip();
      if (this.text.charCodeAt(this.i) !== 0x3a) throw this.unexpected();
      this.i++;
      this.skip();
      const node = this.value(depth);
      if (members.has(name) && !duplicates.includes(name)) duplicates.push(name);
      members.set(name, node);
      this.skip();
      const c = this.text.charCodeAt(this.i);
      if (c === 0x2c) {
        this.i++;
        continue;
      }
      if (c === 0x7d) {
        this.i++;
        return { t: 'obj', members, duplicates };
      }
      throw this.unexpected();
    }
  }
}

/** The line and column (1-based; the column counts characters, not UTF-16 code units) of an offset in `text`. */
export function positionOf(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let k = text.indexOf('\n'); k !== -1 && k < offset; k = text.indexOf('\n', k + 1)) {
    line++;
    lineStart = k + 1;
  }
  let column = 1;
  for (let k = lineStart; k < offset; k++) {
    const c = text.charCodeAt(k);
    if (c >= 0xd800 && c <= 0xdbff && k + 1 < offset) k++; // a surrogate pair is one character
    column++;
  }
  return { line, column };
}

/** Parses one JSON value; throws a `JsonSyntaxError`. */
export function parseJson(text: string): JsonNode {
  return new JsonParser(text).parseDocument();
}

// ---- UTF-8 ----

/** The offset of the first byte that is not valid UTF-8 (RFC 3629: no overlong forms, no surrogates, nothing above U+10FFFF), or -1. */
export function firstInvalidUtf8(bytes: Uint8Array): number {
  let i = 0;
  const n = bytes.length;
  while (i < n) {
    const b = bytes[i]!;
    if (b < 0x80) {
      i++;
      continue;
    }
    let need: number;
    let min: number;
    let code: number;
    if (b >= 0xc2 && b <= 0xdf) {
      need = 1;
      min = 0x80;
      code = b & 0x1f;
    } else if (b >= 0xe0 && b <= 0xef) {
      need = 2;
      min = 0x800;
      code = b & 0x0f;
    } else if (b >= 0xf0 && b <= 0xf4) {
      need = 3;
      min = 0x10000;
      code = b & 0x07;
    } else return i;
    for (let k = 1; k <= need; k++) {
      const c = bytes[i + k];
      if (c === undefined || (c & 0xc0) !== 0x80) return i;
      code = (code << 6) | (c & 0x3f);
    }
    if (code < min || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return i;
    i += need + 1;
  }
  return -1;
}

/** The line and column of a byte offset, counting characters (a continuation byte does not start one). */
export function bytePosition(bytes: Uint8Array, offset: number, start = 0): { line: number; column: number } {
  let line = 1;
  let lineStart = start;
  for (let k = start; k < offset; k++) {
    if (bytes[k] === 0x0a) {
      line++;
      lineStart = k + 1;
    }
  }
  let column = 1;
  for (let k = lineStart; k < offset; k++) if ((bytes[k]! & 0xc0) !== 0x80) column++;
  return { line, column };
}
