/** Phase 1 criterion 3: folders from --root, PRAMAAN_MCP_ROOTS and CLAUDE_PROJECT_DIR (the options of SPEC §12). */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_CONFIG, parseConfig } from '../../src/config';

describe('parseConfig', () => {
  it('has no folder and the default limits when nothing is given', () => expect(parseConfig([], {})).toEqual({ ...DEFAULT_CONFIG, roots: [] }));
  it('reads --root, repeatable, with a space or an equals sign', () => expect(parseConfig(['--root', '/a', '--root=/b'], {}).roots).toEqual(['/a', '/b']));
  it('reads PRAMAAN_MCP_ROOTS split on the system path separator', () => expect(parseConfig([], { PRAMAAN_MCP_ROOTS: ['/a', '/b'].join(path.delimiter) }).roots).toEqual(['/a', '/b']));
  it('reads CLAUDE_PROJECT_DIR', () => expect(parseConfig([], { CLAUDE_PROJECT_DIR: '/project' }).roots).toEqual(['/project']));
  it('orders them --root, PRAMAAN_MCP_ROOTS, CLAUDE_PROJECT_DIR, so relative paths resolve in the first', () =>
    expect(parseConfig(['--root', '/a'], { PRAMAAN_MCP_ROOTS: '/b', CLAUDE_PROJECT_DIR: '/c' }).roots).toEqual(['/a', '/b', '/c']));
  it('ignores empty values', () => expect(parseConfig([], { PRAMAAN_MCP_ROOTS: '', CLAUDE_PROJECT_DIR: '  ' }).roots).toEqual([]));
  it('reads the limits, options before environment variables', () => {
    const config = parseConfig(['--max-result-chars', '5000'], { PRAMAAN_MCP_MAX_RESULT_CHARS: '9000', PRAMAAN_MCP_MAX_FILE_MB: '2', PRAMAAN_MCP_MAX_RUNS: '3' });
    expect(config).toMatchObject({ maxResultChars: 5000, maxFileBytes: 2 * 1024 * 1024, maxRuns: 3 });
  });
  it.each([['--max-result-chars', '3999'], ['--max-result-chars', '100001'], ['--max-result-chars', 'abc'], ['--max-runs', '0'], ['--max-file-mb', '0']])('refuses %s %s', (name, value) => {
    expect(() => parseConfig([name!, value!], {})).toThrow(ConfigError);
  });
  it('refuses an unknown option and a missing value', () => {
    expect(() => parseConfig(['--nope'], {})).toThrow(ConfigError);
    expect(() => parseConfig(['--root'], {})).toThrow(ConfigError);
  });
});

describe('foldersFromRoots', () => {
  it('keeps file: URIs, ignores anything else and anything malformed', async () => {
    const { foldersFromRoots } = await import('../../src/roots');
    const { pathToFileURL } = await import('node:url');
    const here = path.resolve('.');
    expect(foldersFromRoots({ roots: [{ uri: pathToFileURL(here).href }, { uri: 'https://example.com/x' }, { uri: 5 }, null, {}] })).toEqual([here]);
    expect(foldersFromRoots(undefined)).toEqual([]);
    expect(foldersFromRoots({ roots: 'no' })).toEqual([]);
  });
});
