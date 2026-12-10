/**
 * The README (SPEC Appendix B, §14.4, §14.9; Phase 6 criteria 5 and 6): the content of Appendix B with the per-client table of allowed
 * folders and the list of clients checked by hand. Expected: tests/expected/packaging/readme.json. The commands are run by the
 * `README commands` tests in npx.test.ts, which has the packed tarball.
 */
import { describe, expect, it } from 'vitest';
import { codeBlocks, expected, read, readJson, wordCount, withoutCode } from '../support/packaging';
import { TOOL_NAMES } from '../../src/tool-names';
import { NO_FOLDER_MESSAGE } from '../../src/paths';
import { SOURCE_CHANGED_WARNING } from '../../src/runs';

const spec = expected('readme');
const readme = read('README.md');
const headings = [...readme.matchAll(/^## (.+)$/gm)].map((m) => m[1]!);
const section = (heading: string): string => {
  const start = readme.indexOf(`## ${heading}\n`);
  const end = readme.indexOf('\n## ', start + 1);
  return readme.slice(start, end < 0 ? undefined : end);
};
const tableRows = (text: string): string[][] => text.split('\n').filter((l) => l.startsWith('|') && !/^\|[-| ]+\|$/.test(l)).slice(1).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));

describe('structure', () => {
  it('has the sections of Appendix B and the two Phase 6 sections, in order', () => {
    const positions = (spec.headings as string[]).map((h) => headings.indexOf(h));
    expect(positions.every((p) => p >= 0), JSON.stringify(headings)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
  it('opens with the long description of the listing', () => {
    const opening = readme.split('\n')[2]!;
    for (const word of spec.opening.mustMention) expect(opening).toContain(word);
    const words = wordCount(opening);
    expect(words).toBeGreaterThanOrEqual(spec.opening.firstParagraphWords.min);
    expect(words).toBeLessThanOrEqual(spec.opening.firstParagraphWords.max);
  });
  it('does not say it is under construction or a release candidate, and says what @1 means', () => {
    expect(readme).not.toMatch(/under construction/i);
    expect(readme).not.toMatch(/release candidate \d/i);
    expect(readme).toContain((readJson('package.json') as { version: string }).version); // the release the package says it is
    expect(readme).toContain('`pramaan-mcp@1` always means the latest 1.x release');
    expect(readme).not.toContain('use `pramaan-mcp@next`');
  });
  it('names every client of Appendix B.1', () => {
    for (const client of spec.clients) expect(readme, client).toContain(client);
  });
  it('lists the nine tools by name', () => {
    for (const tool of TOOL_NAMES) expect(readme, tool).toContain(`\`${tool}\``);
  });
  it('has prose outside code blocks, links its own files, and nothing is left to write', () => {
    expect(wordCount(withoutCode(readme))).toBeGreaterThan(900);
    for (const file of ['PRIVACY.md', 'SECURITY.md', 'CONTRIBUTING.md', 'SPEC.md', 'CLAUDE.md', 'LICENSE', 'THIRD_PARTY_LICENSES', 'docs/manual-test-checklist.md']) expect(readme, file).toContain(`(${file})`);
    expect(readme).not.toMatch(/TODO|TBD|lorem/i);
  });
});

describe('the code blocks', () => {
  const blocks = codeBlocks(readme);
  it('every JSON block is valid JSON, and uses the right key for its client', () => {
    const json = blocks.filter((b) => b.language === 'json').map((b) => JSON.parse(b.text));
    expect(json).toHaveLength(2);
    expect(Object.keys(json[0])).toEqual([spec.configBlocks.json.mcpServersKeyForCursorWindsurfGemini]);
    expect(Object.keys(json[1])).toEqual([spec.configBlocks.json.vsCodeKey]);
    const first = json[0].mcpServers.pramaan;
    expect(first.command).toBe('npx');
    expect(first.args.slice(0, 2)).toEqual(spec.configBlocks.json.argsStartWith);
    expect(json[1].servers.pramaan).toMatchObject({ type: 'stdio', command: 'npx' });
    expect(json[1].servers.pramaan.args).toContain('${workspaceFolder}');
  });
  it('the Codex CLI block is the TOML of Appendix B.2', () => {
    const toml = blocks.find((b) => b.language === 'toml')!.text;
    for (const phrase of spec.configBlocks.toml.mustMention) expect(toml, phrase).toContain(phrase);
  });
  it('every command in a bash block is in the list of tests/expected/packaging/readme.json', () => {
    const commands = blocks.filter((b) => b.language === 'bash').flatMap((b) => b.text.split('\n')).filter((l) => l.trim() !== '');
    const known = (spec.commands as { text: string }[]).map((c) => c.text);
    for (const command of commands) expect(known, command).toContain(command);
    for (const command of known.filter((c) => !c.startsWith('/plugin'))) expect(commands, command).toContain(command);
  });
  it('the /plugin commands are in text blocks, as in Appendix B.2', () => {
    const text = blocks.filter((b) => b.language === 'text').map((b) => b.text).join('\n');
    for (const command of (spec.commands as { text: string; how: string }[]).filter((c) => c.text.startsWith('/plugin'))) expect(text).toContain(command.text);
  });
  it('every command that names the server pins @1 (never latest or an unpinned name), so an update never changes a result unasked', () => {
    for (const block of blocks.filter((b) => b.language === 'bash' || b.language === 'json' || b.language === 'toml')) {
      for (const match of block.text.matchAll(/pramaan-mcp(@[^\s"',\]]*)?/g)) {
        if (match[0] === 'pramaan-mcp' && !/npx|-y|"|\[/.test(block.text.slice(Math.max(0, match.index! - 12), match.index!))) continue;
        expect(match[1], block.text).toBe(spec.versionPin);
      }
    }
  });
});

describe('allowed folders in each client (SPEC §11.1, §14.4)', () => {
  const part = section(spec.allowedFoldersTable.heading);
  const rows = tableRows(part);
  it('has one row for each client and way of installing', () => {
    expect(rows.map((r) => r[0])).toEqual(spec.allowedFoldersTable.rowsFor);
  });
  it.each(spec.allowedFoldersTable.mustMention as string[])('mentions %s', (phrase) => {
    expect(part).toContain(phrase);
  });
  it('says that no tool can add an allowed folder, and what the newest MCP revision does to roots', () => {
    expect(part).toMatch(/no tool can add one/);
    expect(part).toMatch(/deprecates/);
  });
  it('every row says how a folder is given', () => {
    for (const row of rows) expect(row[1]!.length, row[0]).toBeGreaterThan(15);
  });
});

describe('checked by hand (criterion 5)', () => {
  const part = section(spec.checkedByHand.heading);
  const rows = tableRows(part);
  it('has a row for each client of the manual checks, in a table that marks the state', () => {
    expect(rows.map((r) => r[0])).toEqual(spec.checkedByHand.statesFor);
    for (const row of rows) expect(spec.checkedByHand.allowedStates, row[0]).toContain(row[1]);
  });
  it('marks a client "checked by hand" only when docs/manual-test-checklist.md records a dated entry for it', () => {
    const checklist = read('docs/manual-test-checklist.md');
    for (const [client, state] of rows) {
      if (state === 'checked by hand') {
        const record = checklist.slice(checklist.indexOf('## Record'));
        expect(record, client).toMatch(new RegExp(`${client!.replace(/[()]/g, '\\$&')}.*20\\d\\d-\\d\\d-\\d\\d`));
      }
    }
  });
  it('the checklist says no client has been checked while the README marks none', () => {
    const states = rows.map((r) => r[1]);
    if (states.every((s) => s === 'not checked by hand')) expect(read('docs/manual-test-checklist.md')).toContain('**Status: not done.**');
  });
  it('says what "not checked by hand" means', () => {
    expect(part).toMatch(/follows its documentation but has not been tried with Pramaan/);
  });
});

describe('troubleshooting and privacy', () => {
  const troubleshooting = section('Troubleshooting');
  it.each(spec.troubleshooting.messagesQuotedVerbatim as string[])('quotes %s', (phrase) => {
    expect(readme).toContain(phrase);
  });
  it('quotes the beginning of the messages the server really gives', () => {
    expect(NO_FOLDER_MESSAGE.startsWith('No folder is allowed yet')).toBe(true);
    expect(troubleshooting).toContain('No folder is allowed yet');
    expect(SOURCE_CHANGED_WARNING.startsWith('The source files changed after this run.')).toBe(true);
    expect(troubleshooting).toContain('The source files changed after this run.');
    expect(troubleshooting).toContain('That path is outside the allowed folders.');
    expect(troubleshooting).toContain('That run_id is unknown or has expired');
  });
  it('has a table with the symptoms of Appendix B.7 and the Windows fallback', () => {
    expect(tableRows(troubleshooting).length).toBeGreaterThanOrEqual(8);
    expect(troubleshooting).toContain('"command": "cmd", "args": ["/c", "npx", "-y", "pramaan-mcp@1"');
  });
  it.each(spec.privacy.mustMention as string[])('privacy says %s', (phrase) => {
    expect(section('Privacy')).toContain(phrase);
  });
});

describe('screenshots', () => {
  it('names docs/screenshots/ as the place they go, and does not link an image that does not exist', () => {
    expect(readme).toContain('docs/screenshots/');
    expect(readme).not.toMatch(/!\[[^\]]*\]\(/);
  });
});

