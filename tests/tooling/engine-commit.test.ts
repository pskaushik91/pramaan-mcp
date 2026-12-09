/** The engine commit a results file records (SPEC §7.7) is the commit the submodule is pinned at, so a moved submodule cannot leave it stale. */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENGINE_COMMIT } from '../../src/version';

const root = path.resolve(import.meta.dirname, '../..');

describe('ENGINE_COMMIT', () => {
  it('is the abbreviated commit of vendor/pramaan recorded in this repository', () => {
    const line = execFileSync('git', ['ls-tree', 'HEAD', 'vendor/pramaan'], { cwd: root, encoding: 'utf8' }).trim();
    const match = /^160000 commit ([0-9a-f]{40})\tvendor\/pramaan$/.exec(line);
    expect(match, line).not.toBeNull();
    expect(match![1]!.startsWith(ENGINE_COMMIT)).toBe(true);
    expect(ENGINE_COMMIT).toMatch(/^[0-9a-f]{7,12}$/);
  });
});
