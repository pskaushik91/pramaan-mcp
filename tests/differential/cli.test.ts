/**
 * Differential testing suite, command-line runs (SPEC §9.5, §13; Phase 5 criterion 3): the built `dist/cli.js` with
 * `compare` and `compare-batch`, its exit codes (0 same, 1 different, 2 invalid Setup, unreadable file or wrong command line),
 * what goes to stdout and stderr, and that its result equals the tool's for the same Setup. Expectations:
 * tests/expected/differential/cli.json and batch.json, worked out by hand before the command existed.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { compareBatchOutputFull } from '../../src/schemas';
import { builtServer } from '../support/server-process';
import { differentialFolder, session } from '../support/session';
import { FULL_TOOLS, root } from '../support/tools';

const cli = JSON.parse(readFileSync(path.join(root, 'tests/expected/differential/cli.json'), 'utf8'));
const batch = JSON.parse(readFileSync(path.join(root, 'tests/expected/differential/batch.json'), 'utf8'));

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(args: string[], cwd: string = differentialFolder, env: NodeJS.ProcessEnv = {}): Run {
  const clean: NodeJS.ProcessEnv = { ...process.env };
  for (const name of Object.keys(clean)) if (name.startsWith('PRAMAAN_MCP_') || name === 'CLAUDE_PROJECT_DIR') delete clean[name];
  const result = spawnSync(process.execPath, [builtServer, ...args], { cwd, encoding: 'utf8', env: { ...clean, ...env }, timeout: 120_000 });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** What differs between two runs of the same Setup: the ids of the runs and the time the Summary says it ran. */
const plain = (text: string): string => text.replace(/run_[0-9a-f]{10}/g, 'run_X').replace(/run at [^\n]*/g, 'run at T');
const plainJson = (value: unknown): unknown => JSON.parse(plain(JSON.stringify(value)));

describe('compare', () => {
  it.each(cli.compare as any[])('$id: $args', (e) => {
    const r = run(e.args);
    expect(r.code).toBe(e.exit);
    if (e.stdout !== undefined) expect(r.stdout).toBe(e.stdout);
    for (const word of e.stdoutContains ?? []) expect(r.stdout).toContain(word);
    for (const word of e.stdoutNotContains ?? []) expect(r.stdout).not.toContain(word);
    if (e.stderr !== undefined) expect(r.stderr).toBe(e.stderr);
    for (const word of e.stderrContains ?? []) expect(r.stderr).toContain(word);
    if (e.stdoutIsJson) {
      const json = JSON.parse(r.stdout);
      for (const [pointer, value] of Object.entries(e.jsonPaths ?? {})) expect(pointer.split('.').reduce((o: any, k) => o?.[k], json), pointer).toEqual(value);
    }
  });

  it.each(['clean', 'orders', 'dupes'])('gives the result of the tool for the %s Setup, as text and as JSON', async (name) => {
    const setup = path.join(differentialFolder, 'setups', `${name}.pramaan-mcp.json`);
    const tool = await session([differentialFolder], { maxResultChars: Number.MAX_SAFE_INTEGER }, FULL_TOOLS).compare({ setup_file: setup });
    const text = run(['compare', '--setup', `setups/${name}.pramaan-mcp.json`]);
    expect(plain(text.stdout)).toBe(`${plain(tool.text)}\n`);
    const json = run(['compare', '--setup', `setups/${name}.pramaan-mcp.json`, '--format', 'json']);
    expect(plainJson(JSON.parse(json.stdout))).toEqual(plainJson(tool.structured));
    expect(text.code).toBe(name === 'clean' ? 0 : 1);
  });

  it('gives the same result with the options before the command words, `=` forms and the preview size', async () => {
    const a = run(['compare', '--setup=setups/orders.pramaan-mcp.json', '--preview-rows=0', '--format=json']);
    const tool = await session([differentialFolder], { maxResultChars: Number.MAX_SAFE_INTEGER }, FULL_TOOLS).compare({ setup_file: path.join(differentialFolder, 'setups/orders.pramaan-mcp.json'), preview_rows: 0 });
    expect(plainJson(JSON.parse(a.stdout))).toEqual(plainJson(tool.structured));
    expect(run(['compare', '--setup', 'setups/orders.pramaan-mcp.json', '--preview-rows', '51']).code).toBe(2);
  });

  it('writes the result on stdout and nothing on stderr, whatever the verdict', () => {
    for (const name of ['clean', 'orders']) expect(run(['compare', '--setup', `setups/${name}.pramaan-mcp.json`]).stderr).toBe('');
  });

  it('runs from another working folder, with a setup file given by an absolute path and its files beside it', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pramaan-cli-beside-'));
    const elsewhere = mkdtempSync(path.join(tmpdir(), 'pramaan-cli-cwd-'));
    try {
      for (const name of ['clean.csv']) cpSync(path.join(differentialFolder, 'baseline', name), path.join(dir, `ref-${name}`));
      cpSync(path.join(differentialFolder, 'candidate', 'clean.csv'), path.join(dir, 'cand-clean.csv'));
      writeFileSync(path.join(dir, 'x.pramaan-mcp.json'), JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: { file: 'cand-clean.csv' }, reference: { file: 'ref-clean.csv' }, keyPairs: ['id'] }));
      expect(run(['compare', '--setup', path.join(dir, 'x.pramaan-mcp.json')], elsewhere).code).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it('reads the allowed folders it is told of: a file outside them is refused, and --root allows it', () => {
    const elsewhere = mkdtempSync(path.join(tmpdir(), 'pramaan-cli-cwd-'));
    try {
      const setup = path.join(differentialFolder, 'setups/clean.pramaan-mcp.json');
      const without = run(['compare', '--setup', setup], elsewhere);
      expect(without.code).toBe(2);
      expect(without.stderr).toContain('outside the allowed folders');
      expect(run(['compare', '--setup', setup, '--root', differentialFolder], elsewhere).code).toBe(0);
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });
});

describe('usage', () => {
  it.each(cli.usage as any[])('$id: $args', (e) => {
    const r = run(e.args);
    expect(r.code).toBe(e.exit);
    expect(r.stdout).toBe(e.stdout);
    for (const word of e.stderrContains) expect(r.stderr).toContain(word);
  });

  it('prints the usage for --help and the version for --version, and exits 0', () => {
    const help = run(['--help']);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('pramaan-mcp compare-batch');
    const version = run(['--version']);
    expect(version.code).toBe(0);
    expect(version.stdout).toBe(`pramaan-mcp ${JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version}\n`);
  });
});

describe('compare-batch', () => {
  it.each(cli.batch as any[])('$id: $args', async (e) => {
    const r = run(e.args);
    expect(r.code).toBe(e.exit);
    if (e.stdoutStartsWith !== undefined) expect(r.stdout.startsWith(e.stdoutStartsWith)).toBe(true);
    if (e.scenario !== undefined) {
      const scenario = batch.scenarios[e.scenario];
      const args = { ...scenario.args, setup: batch.template };
      const tool = await session([differentialFolder], { maxResultChars: Number.MAX_SAFE_INTEGER }, FULL_TOOLS).compareBatch({ ...args, ...(e.args.includes('--include') ? { include: ['a.csv'] } : {}) }, { unpaged: true });
      if (e.stdoutIsJson) {
        const json = JSON.parse(r.stdout);
        expect(compareBatchOutputFull.safeParse(json).success).toBe(true);
        expect(plainJson(json)).toEqual(plainJson(tool.structured));
      } else {
        // The command runs with absolute folders, so the folder lines carry the same real paths as the tool's.
        expect(plain(r.stdout)).toBe(`${plain(tool.text)}\n`);
      }
    }
    if (e.exit === 2) expect(r.stderr).toContain('could not be run');
  });

  it('writes every line of a long batch in one result, with no budget', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pramaan-cli-long-'));
    try {
      cpSync(path.join(root, 'tests/data/differential/batch/templates'), path.join(dir, 'templates'), { recursive: true });
      mkdirSync(path.join(dir, 'b'));
      mkdirSync(path.join(dir, 'c'));
      for (let i = 1; i <= 40; i++) {
        writeFileSync(path.join(dir, 'b', `pair-${String(i).padStart(2, '0')}-${'x'.repeat(60)}.csv`), 'id,v\nK1,1\n');
        writeFileSync(path.join(dir, 'c', `pair-${String(i).padStart(2, '0')}-${'x'.repeat(60)}.csv`), 'id,v\nK1,1\n');
      }
      const r = run(['compare-batch', '--reference', 'b', '--comparison', 'c', '--setup', 'templates/id-key.pramaan-mcp.json', '--format', 'json', '--max-runs', '3'], dir);
      expect(r.code).toBe(0);
      const json = JSON.parse(r.stdout);
      expect(json.lines).toHaveLength(40);
      expect(json.next_cursor).toBeNull();
      expect(json.totals).toMatchObject({ pairs: 40, same: 40 });
      expect(json.runs_not_kept).toBe(37);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('--export', () => {
  const work: string[] = [];
  const copy = (): string => {
    const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-cli-export-')));
    work.push(dir);
    cpSync(differentialFolder, dir, { recursive: true });
    return dir;
  };
  afterAll(() => work.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const filesIn = (dir: string) => (existsSync(dir) ? readdirSync(dir).sort() : []);

  it('creates the --out folder, writes the JSON results file there and prints its path', () => {
    const dir = copy();
    const e = cli.exports.compareJson;
    const r = run(e.args, dir);
    expect(r.code).toBe(e.exit);
    const files = filesIn(path.join(dir, 'reports'));
    expect(files).toHaveLength(e.files);
    expect(files[0]!.endsWith(e.extension)).toBe(true);
    expect(r.stdout).toContain(`Wrote ${path.join(dir, 'reports', files[0]!)}`);
    const file = JSON.parse(readFileSync(path.join(dir, 'reports', files[0]!), 'utf8'));
    expect(file.format).toBe('pramaan-mcp-results');
    expect(file.verdict.result).toBe('different');
  });

  it('writes both files when both are asked for, and the JSON form lists them in `exports`', () => {
    const dir = copy();
    const e = cli.exports.compareBoth;
    const r = run([...e.args, '--format', 'json'], dir);
    expect(r.code).toBe(e.exit);
    expect(filesIn(path.join(dir, 'reports'))).toHaveLength(e.files);
    const json = JSON.parse(r.stdout);
    expect(json.exports.map((x: { format: string }) => x.format)).toEqual(['json', 'xlsx']);
    for (const x of json.exports) expect(existsSync(x.path)).toBe(true);
    expect(json.verdict.result).toBe('different');
  });

  it('never overwrites a file: a second run adds a numbered file', () => {
    const dir = copy();
    run(cli.exports.compareJson.args, dir);
    run(cli.exports.compareJson.args, dir);
    expect(filesIn(path.join(dir, 'reports'))).toHaveLength(2);
  });

  it('writes beside the Comparison file when --out is not given', () => {
    const dir = copy();
    run(['compare', '--setup', 'setups/orders.pramaan-mcp.json', '--export', 'json'], dir);
    expect(filesIn(path.join(dir, 'candidate')).filter((n) => n.endsWith('.json'))).toHaveLength(1);
  });

  it('writes one results file per completed pair of a batch, even when the run store keeps fewer', () => {
    const dir = copy();
    const e = cli.exports.batchJson;
    const r = run([...e.args, '--max-runs', '1'], dir);
    expect(r.code).toBe(e.exit);
    expect(filesIn(path.join(dir, 'reports'))).toHaveLength(e.files);
    expect((r.stdout.match(/^Wrote /gm) ?? []).length).toBe(e.files);
  });

  it('writes nothing when the Setup is invalid', () => {
    const dir = copy();
    const r = run(['compare', '--setup', 'setups/broken.pramaan-mcp.json', '--export', 'json', '--out', 'reports'], dir);
    expect(r.code).toBe(2);
    expect(filesIn(path.join(dir, 'reports'))).toEqual([]);
  });
});
