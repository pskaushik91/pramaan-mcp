/**
 * The compact text form of results (SPEC §8.2): short headings, counts with thousands separators, rows as a Markdown
 * table. Values are shown as displayed text; a value longer than 120 characters is cut, with `…` and its full length.
 * Table cells escape `|` and line breaks. File values go only in table cells and value fields, never in headings or
 * messages of the server's own (SPEC §11.4).
 */
import { formatCount } from '../vendor/pramaan/src/ui/state/messages';

export { formatCount };

export const VALUE_MAX_CHARS = 120;

/** A file value cut to 120 characters, with `…` and its full length (SPEC §8.2). Used as it is in structured content. */
export function cutValue(value: string): string {
  const characters = Array.from(value);
  return characters.length > VALUE_MAX_CHARS ? `${characters.slice(0, VALUE_MAX_CHARS).join('')}… (${formatCount(characters.length)} characters)` : value;
}

/** A file value for a table cell: cut to 120 characters with its full length, `|` and line breaks escaped. */
export function cell(value: string): string {
  return cutValue(value).replace(/\|/g, '\\|').replace(/\r\n|\r|\n|\u2028|\u2029/g, ' ');
}

export function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const head = `| ${headers.join(' | ')} |`;
  const rule = `|${headers.map(() => '---').join('|')}|`;
  return [head, rule, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n');
}

export const yesNo = (flag: boolean): string => (flag ? 'yes' : 'no');
