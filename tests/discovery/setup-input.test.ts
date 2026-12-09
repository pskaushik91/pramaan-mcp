/**
 * Phase 1: the Setup input (SPEC §5.2, §5.3) that suggest_setup's proposals are checked against and that the comparison
 * tools of later phases take. The expectations are in tests/expected/discovery/setup-input.json, written by hand.
 */
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors';
import { excludeEntryMatches, isExcluded, normaliseSetup, type InlineSetup } from '../../src/setup-input';
import { context, root } from '../support/tools';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/discovery/setup-input.json'), 'utf8'));
const ctx = context([root]);

function messageOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    return (error as Error).message;
  }
  throw new Error('expected a ToolError');
}

describe('inline Setup normalisation (SPEC §5.3)', () => {
  for (const c of spec.cases as { name: string; setup: Record<string, any>; expect?: Record<string, any>; error?: { contains: string[] } }[]) {
    it(c.name, () => {
      const { comparison, reference, ...rest } = c.setup;
      const setup = { ...rest, comparison: { file: spec.files.comparison, ...comparison }, reference: { file: spec.files.reference, ...reference } } as InlineSetup;
      if (c.error) {
        const message = messageOf(() => normaliseSetup({ setup }, ctx));
        for (const needle of c.error.contains) expect(message).toContain(needle);
        return;
      }
      const { generatedComparePairs, ...engine } = c.expect!;
      const normalised = normaliseSetup({ setup }, ctx);
      expect(normalised.setup).toMatchObject(engine);
      if (generatedComparePairs !== undefined) expect(normalised.generatedComparePairs).toBe(generatedComparePairs);
    });
  }
});

describe('sides that cannot be loaded', () => {
  const base = { keyPairs: ['Trade ID'] };
  it('asks for a sheet when the workbook has several, naming them', () => {
    const e = spec.sheetErrors.multiSheetWorkbook;
    const message = messageOf(() => normaliseSetup({ setup: { ...base, comparison: { file: e.file }, reference: { file: spec.files.reference } } as InlineSetup }, ctx));
    for (const needle of e.contains) expect(message).toContain(needle);
  });
  it('names the sheet that is missing and the sheets there are', () => {
    const e = spec.sheetErrors.missingSheet;
    const message = messageOf(() => normaliseSetup({ setup: { ...base, comparison: { file: e.file, sheet: e.sheet }, reference: { file: spec.files.reference } } as InlineSetup }, ctx));
    for (const needle of e.contains) expect(message).toContain(needle);
  });
  it('names the file that is missing', () => {
    const e = spec.sheetErrors.missingFile;
    const message = messageOf(() => normaliseSetup({ setup: { ...base, comparison: { file: e.file }, reference: { file: spec.files.reference } } as InlineSetup }, ctx));
    for (const needle of e.contains) expect(message).toContain(needle);
  });
});

describe('setup files and the exactly-one rule', () => {
  it("reads one of Pramaan's .pramaan.json files", () => {
    const e = spec.setupFiles.pramaanSetup;
    const normalised = normaliseSetup({ setup_file: e.file }, ctx);
    expect(normalised.setup.keyPairs).toMatchObject(e.expectKeyPairs);
    expect(normalised.setup.comparison).toMatchObject({ file: e.comparisonFile, sheet: e.comparisonSheet });
    expect(normalised.setup.reference.file).toBe(e.referenceFile);
  });
  it('refuses both and neither', () => {
    for (const key of ['bothGiven', 'neitherGiven'] as const) {
      const input = key === 'bothGiven' ? { setup_file: 'x.pramaan.json', setup: {} as InlineSetup } : {};
      const message = messageOf(() => normaliseSetup(input, ctx));
      for (const needle of spec.setupFiles[key].contains) expect(message).toContain(needle);
    }
  });
  it('reads a .pramaan-mcp.json file with names relative to its own folder', () => {
    const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-setupfile-')));
    try {
      writeFileSync(path.join(dir, 'c.csv'), 'k,v\n1,a\n');
      writeFileSync(path.join(dir, 'r.csv'), 'k,v\n1,a\n');
      writeFileSync(path.join(dir, 'x.pramaan-mcp.json'), JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1, comparison: { file: 'c.csv' }, reference: { file: 'r.csv' }, keyPairs: ['k'] }));
      const normalised = normaliseSetup({ setup_file: path.join(dir, 'x.pramaan-mcp.json') }, context([dir]));
      expect(normalised.setup.keyPairs).toEqual([{ comparison: 'k', reference: 'k' }]);
      expect(normalised.setup.comparePairs.map((p) => p.comparison)).toEqual(['v']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('refuses a file that is not a setup file, and a damaged pramaan-mcp-setup file', () => {
    const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-badsetup-')));
    try {
      writeFileSync(path.join(dir, 'plain.json'), '{"a":1}');
      writeFileSync(path.join(dir, 'damaged.pramaan-mcp.json'), JSON.stringify({ format: 'pramaan-mcp-setup', formatVersion: 1 }));
      writeFileSync(path.join(dir, 'text.json'), 'not json');
      for (const name of ['plain.json', 'damaged.pramaan-mcp.json', 'text.json']) expect(() => normaliseSetup({ setup_file: path.join(dir, name) }, context([dir]))).toThrow(ToolError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('excludeColumns patterns', () => {
  it.each([
    ['rate', 'Rate', true],
    ['coun*', 'Counterparty', true],
    ['*ency', 'Currency', true],
    ['*date*', 'Trade Date', true],
    ['rate', 'Rates', false],
    ['*', 'Anything', true],
    ['a*b', 'ab', true],
    ['a*b', 'acb', true],
    ['a*b', 'ac', false],
  ])('%s against %s is %s', (entry, header, matches) => expect(excludeEntryMatches(entry, header)).toBe(matches));
  it('isExcluded is true when any entry matches any of the given headers', () => expect(isExcluded(['x', 'rate'], 'Currency', 'Rate')).toBe(true));
});
