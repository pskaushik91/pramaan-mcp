/**
 * `--root` takes one or more folders (SPEC §12, §14.3): the `.mcpb` bundle passes its directory list as `--root a b`, because Claude
 * Desktop expands a list into separate arguments. Expected: tests/expected/packaging/config.json.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '../../src/config';

const expected = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../expected/packaging/config.json'), 'utf8'));
const noEnv = { PATH: process.env.PATH } as NodeJS.ProcessEnv;

describe('parseConfig: --root with several folders', () => {
  it.each(expected.parse as { argv: string[]; roots: string[]; maxRuns?: number }[])('$argv gives $roots', ({ argv, roots, maxRuns }) => {
    const config = parseConfig(argv, noEnv);
    expect(config.roots).toEqual(roots);
    if (maxRuns !== undefined) expect(config.maxRuns).toBe(maxRuns);
  });
  it.each(expected.errors as { argv: string[]; message?: string; messageStartsWith?: string }[])('$argv is refused', ({ argv, message, messageStartsWith }) => {
    let error: unknown;
    try {
      parseConfig(argv, noEnv);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConfigError);
    if (message !== undefined) expect((error as Error).message).toBe(message);
    if (messageStartsWith !== undefined) expect((error as Error).message.startsWith(messageStartsWith)).toBe(true);
  });
  it('keeps the folders of the environment and of the project after those of the command line', () => {
    const config = parseConfig(['--root', '/a', '/b'], { PRAMAAN_MCP_ROOTS: ['/c', '/d'].join(path.delimiter), CLAUDE_PROJECT_DIR: '/p' } as NodeJS.ProcessEnv);
    expect(config.roots).toEqual(['/a', '/b', '/c', '/d', '/p']);
  });
});
