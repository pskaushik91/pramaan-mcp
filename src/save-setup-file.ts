/**
 * The content of a saved setup file (SPEC §7.8). A Pramaan setup file (`pramaan-setup`, version 1 or 2) is Pramaan's own
 * (`setupFileOf`, `serialiseSetupFile`), so the web app loads it. An MCP setup file (`pramaan-mcp-setup`, version 1) is the
 * inline Setup of §5.2 with each file given relative to the setup file's folder. Both are written from the engine's
 * Setup after normalisation, so a saved file and the Setup it came from run identically.
 */
import path from 'node:path';
import { serialiseSetupFile, setupFileOf } from '../vendor/pramaan/src/setup/setup-file';
import { MCP_SETUP_FORMAT, mcpSetupFileSchema, type NormalisedSetup, type SideSetupInput } from './setup-input';

/** What the Setup asked for that the engine's Setup does not hold: the options only the MCP server has, and whether a sheet was named. */
export type TypedSides = { comparison: SideSetupInput; reference: SideSetupInput };

/** The text of a Pramaan setup file for the Setup. */
export function pramaanSetupText(normalised: NormalisedSetup): { text: string; version: 1 | 2 } {
  const file = setupFileOf(normalised.setup);
  return { text: serialiseSetupFile(file), version: file.formatVersion };
}

/** `a/b.csv` relative to `folder`, always with `/`; the absolute path when there is no relative one (another drive on Windows). */
export function relativeFile(folder: string, file: string): string {
  const relative = path.relative(folder, file);
  return relative.split(path.sep).join('/');
}

type Pair = string | { comparison: string; reference: string; function?: 'Sum' | 'Count' | 'Min' | 'Max' | 'Avg' };

/** The text of an MCP setup file for the Setup, to be written in `folder`. */
export function mcpSetupText(normalised: NormalisedSetup, typed: TypedSides, folder: string): string {
  const { setup, tables } = normalised;
  const side = (which: 'comparison' | 'reference') => {
    const table = tables[which];
    const given = typed[which];
    const engine = setup[which];
    const sheetNeeded = (given.sheet !== undefined && given.sheet !== '') || table.tables.length > 1;
    return {
      file: relativeFile(folder, table.path),
      ...(sheetNeeded ? { sheet: table.tableName } : {}),
      ...(given.format !== undefined ? { format: given.format } : {}),
      ...(given.records !== undefined && given.records !== '' ? { records: given.records } : {}),
      ...(given.delimiter !== undefined ? { delimiter: given.delimiter } : {}),
      ...(given.layout !== undefined ? { layout: given.layout.map((c) => ({ header: c.header, start: c.start, width: c.width })) } : {}),
      aggregation: engine.aggregation,
      duplicateHandling: engine.duplicateHandling,
      ...(engine.filters.length > 0
        ? { filters: engine.filters.map((f) => ({ column: f.column ?? '', condition: f.condition, ...(f.values.length > 0 ? { values: [...f.values] } : {}) })) }
        : {}),
    };
  };
  const keyPairs: Pair[] = setup.keyPairs.map((p) => (p.comparison === p.reference ? (p.comparison ?? '') : { comparison: p.comparison ?? '', reference: p.reference ?? '' }));
  const comparePairs: Pair[] = setup.comparePairs.map((p) =>
    p.function === null && p.comparison === p.reference ? (p.comparison ?? '') : { comparison: p.comparison ?? '', reference: p.reference ?? '', ...(p.function !== null ? { function: p.function } : {}) },
  );
  const file = {
    format: MCP_SETUP_FORMAT,
    formatVersion: 1,
    comparison: side('comparison'),
    reference: side('reference'),
    keyPairs,
    ...(normalised.generatedComparePairs ? {} : { comparePairs }),
    ...(normalised.excludeColumns.length > 0 ? { excludeColumns: [...normalised.excludeColumns] } : {}),
    threshold: setup.threshold,
    ignoreSign: setup.ignoreSign,
  };
  // A file the loader would refuse is never written.
  mcpSetupFileSchema.parse(file);
  return `${JSON.stringify(file, null, 2)}\n`;
}
