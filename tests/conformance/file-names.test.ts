/**
 * File names are compared after Unicode NFC normalisation (SPEC §11.1; Pramaan CLAUDE.md). Found while running
 * scenario UI-25 on Linux, where `Société.xlsx` may be stored decomposed (NFD) while its Setup names it composed.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSourceFile } from '../../src/run';

const composed = 'Société.csv'.normalize('NFC');
const decomposed = composed.normalize('NFD');

describe('readSourceFile', () => {
  it('finds a file stored in one form when asked for the other', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'names-'));
    writeFileSync(path.join(dir, decomposed), 'a,b\n');
    // Some file systems (APFS, HFS+) already treat the two forms as one name; the lookup works either way.
    expect(readSourceFile(dir, composed).bytes).not.toBeNull();
    expect(readSourceFile(dir, decomposed).bytes).not.toBeNull();
  });
  it('reports a missing file as null bytes', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'names-'));
    expect(readSourceFile(dir, 'missing.csv')).toEqual({ name: 'missing.csv', bytes: null });
  });
});
