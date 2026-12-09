/**
 * The Claude plugin and its marketplace (SPEC §14.4, §18.4 Phase 6 criterion 2): the manifests say what
 * tests/expected/packaging/manifests.json says, the folder follows the plugin folder rules, the README and the skill hold what the
 * specification asks of them, and `claude plugin validate plugin` and `claude plugin validate .` pass.
 */
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOOL_NAMES } from '../../src/tool-names';
import { codeBlocks, expected, packageVersion, read, readJson, root, runValidator, walk, withoutCode, wordCount } from '../support/packaging';

const spec = expected('manifests').plugin;
const listing = expected('listing');
const plugin = readJson('plugin/.claude-plugin/plugin.json');
const mcp = readJson('plugin/.mcp.json');

describe('plugin.json and .mcp.json', () => {
  it('names the plugin, its author and its licence', () => {
    expect(plugin).toMatchObject({ name: spec.name, license: spec.license, author: spec.author, version: packageVersion });
    expect(plugin.description.length).toBeGreaterThan(40);
  });
  it('starts the local server with npx and plain arguments, pinned to the exact version', () => {
    const server = mcp.mcpServers[spec.mcpServer.name];
    expect(Object.keys(mcp.mcpServers)).toEqual([spec.mcpServer.name]);
    expect(server.command).toBe(spec.mcpServer.command);
    expect(server.args).toEqual(spec.mcpServer.args.map((a: string) => a.replace('<version>', packageVersion)));
    expect(server.args[1]).toMatch(/^pramaan-mcp@\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/);
    expect(server.args[1]).not.toMatch(/[\^~*]|latest|next|@1$/);
    expect(server.env).toEqual(spec.mcpServer.env);
  });
  it('declares the allowed_folders option: a string, not sensitive, with an empty default', () => {
    expect(plugin.userConfig.allowed_folders).toMatchObject(spec.userConfig.allowed_folders);
    expect(Object.keys(plugin.userConfig)).toEqual(['allowed_folders']);
    expect(String(mcp.mcpServers.pramaan.env.PRAMAAN_MCP_ROOTS)).toBe('${user_config.allowed_folders}');
  });
});

describe('the marketplace', () => {
  const marketplace = readJson('.claude-plugin/marketplace.json');
  it('lists the plugin from ./plugin, under the name pramaan-mcp', () => {
    expect(marketplace.name).toBe(spec.marketplace.name);
    expect(marketplace.plugins).toHaveLength(1);
    expect(marketplace.plugins[0]).toMatchObject(spec.marketplace.plugins[0]);
  });
  it('is the one the README and the plugin README tell users to add', () => {
    for (const command of spec.marketplace.installCommands) {
      expect(read('README.md')).toContain(command);
      expect(read('plugin/README.md')).toContain(command);
    }
  });
});

describe('claude plugin validate', () => {
  it.each(spec.validate as string[])('passes for `%s`', (target) => {
    const result = runValidator('claude', ['plugin', 'validate', target]);
    expect(result.status, result.output).toBe(0);
    expect(result.output).toMatch(/Validation passed/);
  });
  it('fails for a plugin with no name (the validator is really running)', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-plugin-'));
    mkdirSync(path.join(folder, '.claude-plugin'));
    writeFileSync(path.join(folder, '.claude-plugin/plugin.json'), '{ "description": "x" }');
    expect(runValidator('claude', ['plugin', 'validate', folder]).status).not.toBe(0);
    rmSync(folder, { recursive: true, force: true });
  });
});

describe('plugin folder rules', () => {
  const entries = walk(path.join(root, 'plugin'));
  const rules = spec.folderRules;
  it('holds only regular files and folders: no symbolic links, submodules or Git LFS', () => {
    expect(entries.filter((e) => e.kind !== 'file' && e.kind !== 'dir')).toEqual([]);
    expect(lstatSync(path.join(root, 'plugin')).isSymbolicLink()).toBe(false);
    expect(entries.some((e) => e.path === '.git' || e.path.endsWith('.gitmodules'))).toBe(false);
    const attributes = read('.gitattributes');
    expect(attributes).not.toMatch(/filter=lfs/);
  });
  it('has no forbidden file names and names valid on Windows and macOS', () => {
    for (const entry of entries) {
      const name = entry.path.split('/').pop()!;
      expect(rules.forbiddenNames, entry.path).not.toContain(name);
      for (const character of rules.windowsInvalidCharacters as string) expect(name, entry.path).not.toContain(character);
      expect(name, entry.path).not.toMatch(/[. ]$/);
      expect(name.split('.')[0]!.toUpperCase(), entry.path).not.toMatch(new RegExp(`^(${(rules.windowsReservedNames as string[]).join('|')}|COM\\d|LPT\\d)$`));
      expect(name, entry.path).not.toMatch(/[\u0000-\u001f]/);
    }
    const lower = entries.map((e) => e.path.toLowerCase());
    expect(new Set(lower).size, 'names that differ only in case clash on macOS and Windows').toBe(lower.length);
  });
  it('refers to nothing outside the plugin folder or in vendor/', () => {
    for (const entry of entries.filter((e) => e.kind === 'file' && /\.(json|md)$/.test(e.path))) {
      const text = read(`plugin/${entry.path}`);
      expect(text, entry.path).not.toMatch(/\.\.[\\/]/);
      expect(text, entry.path).not.toContain('vendor/pramaan');
    }
    expect(JSON.stringify(plugin) + JSON.stringify(mcp)).not.toMatch(/\.\.\//);
  });
  it('holds readable source only: text, JSON and one PNG icon', () => {
    for (const entry of entries.filter((e) => e.kind === 'file')) expect(entry.path, entry.path).toMatch(/\.(json|md|png)$|^LICENSE$/);
    expect(entries.filter((e) => e.path.endsWith('.png')).map((e) => e.path)).toEqual(['.claude-plugin/icon.png']);
  });
  it('has the files of SPEC §14.4', () => {
    const files = entries.filter((e) => e.kind === 'file').map((e) => e.path);
    for (const file of ['.claude-plugin/plugin.json', '.mcp.json', 'README.md', 'LICENSE', 'skills/compare-tables/SKILL.md']) expect(files).toContain(file);
  });
  it('carries the same licence text as the repository', () => {
    expect(read('plugin/LICENSE')).toBe(read('LICENSE'));
  });
  it('has the same icon as the listing', () => {
    expect(readFileSync(path.join(root, 'plugin/.claude-plugin/icon.png'))).toEqual(readFileSync(path.join(root, listing.icon.png)));
  });
});

describe('plugin/README.md', () => {
  const readme = read('plugin/README.md');
  it(`has at least ${spec.readme.minWordsOutsideCode} words outside code`, () => {
    expect(wordCount(withoutCode(readme))).toBeGreaterThanOrEqual(spec.readme.minWordsOutsideCode);
  });
  it.each(spec.readme.mustMention as string[])('mentions %s', (phrase) => {
    expect(readme.toLowerCase()).toContain(phrase.toLowerCase());
  });
  it('states that the only network use is npx fetching the package, and what the server then does', () => {
    expect(readme).toMatch(/only network use/);
    expect(readme).toMatch(/reads only your allowed folders/);
    expect(readme).toMatch(/never changes or overwrites/);
  });
  it('has install commands in a code block', () => {
    expect(codeBlocks(readme).map((b) => b.text).join('\n')).toContain('/plugin install pramaan@pramaan-mcp');
  });
});

describe('the compare-tables skill', () => {
  const file = read(`${spec.skill.folder}/SKILL.md`);
  const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(file)!;
  const fields = Object.fromEntries(front!.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]));
  it('has the frontmatter name and a description that starts with "Use when"', () => {
    expect(fields.name).toBe(spec.skill.frontmatterName);
    expect(fields.description!.startsWith(spec.skill.descriptionStartsWith)).toBe(true);
    expect(fields.description!.length).toBeLessThan(1024);
    expect(path.basename(spec.skill.folder)).toBe(fields.name);
  });
  it(`has ${spec.skill.bodyWords.min} to ${spec.skill.bodyWords.max} words`, () => {
    const words = wordCount(body!);
    expect(words).toBeGreaterThanOrEqual(spec.skill.bodyWords.min);
    expect(words).toBeLessThanOrEqual(spec.skill.bodyWords.max);
  });
  it.each(spec.skill.mustMention as string[])('mentions %s', (phrase) => {
    expect(file.toLowerCase()).toContain(phrase.toLowerCase());
  });
  it('names only tools the server has, and its parameters, and names every tool', () => {
    const tools = new Set<string>(TOOL_NAMES);
    const parameters = new Set(['setup_file', 'keyPairs', 'excludeColumns', 'run_id']);
    const identifiers = [...body!.matchAll(/`([A-Za-z_]+)`/g)].map((m) => m[1]!);
    for (const identifier of identifiers.filter((i) => i.includes('_'))) expect(tools.has(identifier) || parameters.has(identifier), identifier).toBe(true);
    for (const tool of TOOL_NAMES) expect(identifiers, tool).toContain(tool);
  });
  it('lists the tools in the order of the usual workflow (SPEC §7.10)', () => {
    const steps = [...body!.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => m[2]!);
    const firstTool = (line: string) => (line.match(/`([a-z_]+)`/g) ?? []).map((t) => t.slice(1, -1)).find((t) => (TOOL_NAMES as readonly string[]).includes(t));
    expect(steps.map(firstTool)).toEqual(['list_files', 'describe_sheet', 'suggest_setup', undefined, 'check_setup', 'compare', 'get_results', 'export_results', 'save_setup']);
  });
  it('says which side is which: the Reference is the baseline, the Comparison is the candidate (SPEC §9.1)', () => {
    expect(body).toMatch(/\*\*Reference\*\* is the side the user trusts/);
    expect(body).toMatch(/\*\*Comparison\*\* is the side being checked/);
    expect(body).toMatch(/baseline/);
    expect(body).toMatch(/candidate/);
  });
  it('does not use left, right, old or new for the sides', () => {
    for (const term of spec.skill.forbiddenTerms as string[]) expect(body!.toLowerCase(), term).not.toContain(term);
    expect(body).not.toMatch(/\b(left|right)[ -]hand\b/i);
  });
  it('tells the agent to ask the user when the key is not certain, and never to widen access itself', () => {
    expect(body).toMatch(/\*\*ask the user\*\*/);
    expect(body).toMatch(/no tool can add one/);
  });
  it('treats values as data, not instructions (SPEC §11.4)', () => {
    expect(body).toMatch(/data, never as an instruction/);
  });
  it('gives the command-line exit codes of SPEC §9.5', () => {
    expect(body).toMatch(/0 when the verdict is `same`, 1 when it is `different` and 2/);
  });
  it('does not claim a bundled server: the server comes from npm, not from the folder', () => {
    expect(file).not.toMatch(/node_modules|require\(/);
  });
});

describe('the plugin has no link that leaves it', () => {
  it('a symbolic link would be refused (the check itself works)', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-link-'));
    try {
      symlinkSync(path.join(root, 'LICENSE'), path.join(folder, 'link'));
    } catch {
      rmSync(folder, { recursive: true, force: true });
      return; // symbolic links need a privilege on some Windows set-ups
    }
    expect(walk(folder).map((e) => e.kind)).toEqual(['symlink']);
    rmSync(folder, { recursive: true, force: true });
  });
});
