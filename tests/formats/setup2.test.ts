/**
 * Setup files with the Release 2 options (SPEC §7.8, §5.1; Phase 8 criterion 2). Expectations: tests/expected/formats/release2/setup2.json.
 * A Setup whose sides need the format, records or layout option is saved as an MCP setup file (the web app cannot run it), with
 * the options in each side and file names relative to the setup file; loading that file again gives the same run.
 */
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FULL_TOOLS, root } from '../support/tools';
import { session } from '../support/session';
import { mcpSetupFileSchema } from '../../src/setup-input';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/release2/setup2.json'), 'utf8'));
let dir: string;
beforeAll(() => {
  dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-setup2-')));
  const source = path.join(root, 'tests/data/release2/cross2/base');
  for (const file of readdirSync(source)) copyFileSync(path.join(source, file), path.join(dir, file));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const countsOf = (out: any) => ({ found: out.summary.found, onlyInComparison: out.summary.only_in_comparison, onlyInReference: out.summary.only_in_reference, allMatchFalse: out.summary.all_match_false });

describe('save_setup with a layout, a records option and a format', () => {
  it('writes an MCP setup file with the options in each side, which loads again to the same run', async () => {
    const s = session([dir], {}, FULL_TOOLS);
    const inline = await s.compare({ setup: spec.setup });
    expect(countsOf(inline.structured)).toEqual(spec.runCounts);

    const saved = s.saveSetup({ setup: spec.setup });
    expect(saved.structured.format).toBe('pramaan-mcp-setup');
    expect(path.basename(saved.structured.path)).toBe('candidate_vs_baseline.pramaan-mcp.json');
    const text = readFileSync(saved.structured.path, 'utf8');
    expect(JSON.parse(text)).toEqual(spec.savedFile);
    expect(() => mcpSetupFileSchema.parse(JSON.parse(text))).not.toThrow();

    const again = await s.compare({ setup_file: saved.structured.path });
    expect(countsOf(again.structured)).toEqual(spec.runCounts);
  });

  it('never writes a Pramaan setup file for a Setup the web app cannot run', () => {
    const s = session([dir], {}, FULL_TOOLS);
    const saved = s.saveSetup({ setup: spec.setup, file_name: 'x.pramaan.json' });
    expect(saved.structured.format).toBe('pramaan-mcp-setup');
    expect(path.basename(saved.structured.path)).toBe('x.pramaan-mcp.json');
  });
});

describe('a workbook the web app cannot read', () => {
  it('is saved as an MCP setup file even when both sides are workbooks in one folder', async () => {
    const { writeWorkbook } = await import('../support/workbook');
    const rows = [['id', 'v'], ['a', { n: 1 }]];
    writeWorkbook(path.join(dir, 'one.ods'), { Data: { rows } }, 'ods');
    writeWorkbook(path.join(dir, 'two.xlsb'), { Data: { rows } }, 'xlsb');
    const saved = session([dir], {}, FULL_TOOLS).saveSetup({ setup: { comparison: { file: 'one.ods' }, reference: { file: 'two.xlsb' }, keyPairs: ['id'] }, file_name: 'sheets' });
    expect(saved.structured.format).toBe('pramaan-mcp-setup');
  });
});
