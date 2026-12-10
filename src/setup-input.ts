/**
 * The Setup as tool input (SPEC §5): an inline Setup in the agent-friendly form, or a setup file, turned into the
 * engine's `Setup` by the rules of §5.3 and nothing else. Header pairing and the `excludeColumns` patterns also serve
 * `suggest_setup` (§7.3). Pramaan MCP adds no comparison logic here: headers are found by Pramaan's header matching
 * rule, and validation of the result is Pramaan's own (`validateSetup`).
 */
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  FILTER_CONDITIONS,
  findHeaderColumns,
  headerTexts,
  normaliseHeader,
  validateSetup,
  type AggregationFunction,
  type ComparePair,
  type DuplicateHandling,
  type KeyPair,
  type RowFilter,
  type Setup,
  type Sheet,
  type ValidationFailure,
} from '../vendor/pramaan/src/engine/index';
import { SETUP_FILE_MAX_BYTES, parseSetupFile, setupOfFile } from '../vendor/pramaan/src/setup/setup-file';
import type { ToolContext } from './context';
import { ToolError } from './errors';
import { resolveAllowedPath } from './paths';
import { loadTable, type LoadedTable, type SideInput } from './tables';

// ---- header pairing and excludeColumns ----

export interface HeaderPair {
  /** 0-based columns on each side. */
  comparison: number;
  reference: number;
}

/**
 * The headers found on both sides by the header matching rule (Pramaan §4.2), in Comparison column order. A blank
 * header, or one that matches more than one column of its table, cannot be used in a pair (Pramaan §4.8) and is left
 * out, as is a header whose match on the other side is not unique.
 */
export function pairHeaders(comparisonHeaders: readonly string[], referenceHeaders: readonly string[]): { paired: HeaderPair[]; unpaired: { comparison: number[]; reference: number[] } } {
  const paired: HeaderPair[] = [];
  const usedReference = new Set<number>();
  comparisonHeaders.forEach((header, c) => {
    if (normaliseHeader(header) === '') return;
    if (findHeaderColumns(comparisonHeaders, header).length !== 1) return;
    const matches = findHeaderColumns(referenceHeaders, header);
    if (matches.length !== 1) return;
    paired.push({ comparison: c, reference: matches[0]! });
    usedReference.add(matches[0]!);
  });
  const pairedComparison = new Set(paired.map((pair) => pair.comparison));
  return {
    paired,
    unpaired: {
      comparison: comparisonHeaders.map((_, c) => c).filter((c) => !pairedComparison.has(c) && normaliseHeader(comparisonHeaders[c]!) !== ''),
      reference: referenceHeaders.map((_, c) => c).filter((c) => !usedReference.has(c) && normaliseHeader(referenceHeaders[c]!) !== ''),
    },
  };
}

/** True when an `excludeColumns` entry (`*` stands for any run of characters) matches a header under the header matching rule, `*` aside. */
export function excludeEntryMatches(entry: string, header: string): boolean {
  const pattern = normaliseHeader(entry)
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${pattern}$`, 's').test(normaliseHeader(header));
}

export function isExcluded(entries: readonly string[], ...headers: string[]): boolean {
  return entries.some((entry) => headers.some((header) => excludeEntryMatches(entry, header)));
}

// ---- input types ----

export const AGGREGATIONS = ['None', 'Aggregate by key'] as const;
export const HANDLINGS = ['Exclude', 'First occurrence', 'Last occurrence'] as const;
export const FUNCTIONS = ['Sum', 'Count', 'Min', 'Max', 'Avg'] as const;

const filterInput = z.strictObject({ column: z.string(), condition: z.enum(FILTER_CONDITIONS), values: z.array(z.string()).optional() });
const sideInput = z.strictObject({
  file: z.string().optional(),
  sheet: z.string().optional(),
  format: z.enum(['excel', 'csv', 'delimited', 'json', 'jsonl', 'xml', 'yaml', 'parquet', 'fixed-width']).optional(),
  records: z.string().optional(),
  delimiter: z.enum([',', ';', '\t', '|']).optional(),
  layout: z.array(z.strictObject({ header: z.string(), start: z.number(), width: z.number() })).optional(),
  aggregation: z.enum(AGGREGATIONS).optional(),
  duplicateHandling: z.enum(HANDLINGS).optional(),
  filters: z.array(filterInput).optional(),
});
const pairInput = z.union([z.string(), z.strictObject({ comparison: z.string(), reference: z.string(), function: z.enum(FUNCTIONS).optional() })]);

/** The inline Setup (SPEC §5.2). A `file` may be missing in a batch template (§9.4) and is then refused by `normaliseSetup`. */
export const inlineSetupSchema = z.strictObject({
  comparison: sideInput,
  reference: sideInput,
  keyPairs: z.array(pairInput),
  comparePairs: z.array(pairInput).optional(),
  excludeColumns: z.array(z.string()).optional(),
  threshold: z.number().min(0).optional(),
  ignoreSign: z.boolean().optional(),
});
export type InlineSetup = z.infer<typeof inlineSetupSchema>;
export type SideSetupInput = z.infer<typeof sideInput>;

/** `SetupInput` (SPEC §5.1): exactly one of these. */
export interface SetupInput {
  setup_file?: string | undefined;
  setup?: InlineSetup | undefined;
}

/** The format of `.pramaan-mcp.json` files (SPEC §7.8): the inline Setup with file names relative to the file's folder. */
export const MCP_SETUP_FORMAT = 'pramaan-mcp-setup';
export const mcpSetupFileSchema = inlineSetupSchema.extend({
  format: z.literal(MCP_SETUP_FORMAT),
  formatVersion: z.literal(1),
  keyPairs: z.array(pairInput).min(1),
});

// ---- normalisation ----

export interface NormalisedSetup {
  /** The engine's Setup. File names are base names (Pramaan stores names, not paths). */
  setup: Setup;
  tables: { comparison: LoadedTable; reference: LoadedTable };
  /** True when `comparePairs` was left out and the pairs were made from the headers (SPEC §5.3). */
  generatedComparePairs: boolean;
  /** The `excludeColumns` entries of the Setup (SPEC §5.3). */
  excludeColumns: string[];
}

export function exactlyOne(input: SetupInput): void {
  if ((input.setup_file === undefined) === (input.setup === undefined)) {
    throw new ToolError('Give exactly one of setup_file (the path of a setup file) and setup (an inline Setup).');
  }
}

/** A header as the table spells it when the header matching rule finds exactly one column; otherwise as typed. */
function resolveHeader(headers: readonly string[], typed: string): string {
  const found = findHeaderColumns(headers, typed);
  return found.length === 1 ? headers[found[0]!]! : typed;
}

function sideOf(input: SideSetupInput, which: 'comparison' | 'reference'): SideInput {
  if (input.file === undefined || input.file === '') {
    throw new ToolError(`The ${which} side has no file. Give the file of each side (a batch template may leave it out, but only compare_batch takes one).`);
  }
  return { file: input.file, sheet: input.sheet, format: input.format, records: input.records, delimiter: input.delimiter, layout: input.layout };
}

function filtersOf(filters: SideSetupInput['filters'], headers: readonly string[]): RowFilter[] {
  return (filters ?? []).map((filter) => ({ column: resolveHeader(headers, filter.column), condition: filter.condition, values: filter.values ?? [] }));
}

/** Turns an inline Setup into the engine's `Setup` by the rules of SPEC §5.3. Reads both tables. */
export function normaliseInline(setup: InlineSetup, context: ToolContext): NormalisedSetup {
  if (setup.keyPairs.length === 0) {
    throw new ToolError('keyPairs is required: name at least one Key Pair. The server never picks a key unasked; call suggest_setup to get one.');
  }
  const comparison = loadTable(sideOf(setup.comparison, 'comparison'), context);
  const reference = loadTable(sideOf(setup.reference, 'reference'), context);
  const cHeaders = headerTexts(comparison.sheet);
  const rHeaders = headerTexts(reference.sheet);

  const aggregation = { comparison: setup.comparison.aggregation ?? 'None', reference: setup.reference.aggregation ?? 'None' } as const;
  const eitherAggregated = aggregation.comparison === 'Aggregate by key' || aggregation.reference === 'Aggregate by key';
  const defaultFunction: AggregationFunction | null = eitherAggregated ? 'Sum' : null;

  const keyPairs: KeyPair[] = setup.keyPairs.map((pair) =>
    typeof pair === 'string'
      ? { comparison: resolveHeader(cHeaders, pair), reference: resolveHeader(rHeaders, pair) }
      : { comparison: resolveHeader(cHeaders, pair.comparison), reference: resolveHeader(rHeaders, pair.reference) },
  );

  const excludes = setup.excludeColumns ?? [];
  let comparePairs: ComparePair[];
  const generated = setup.comparePairs === undefined;
  if (setup.comparePairs !== undefined) {
    comparePairs = setup.comparePairs.map((pair) =>
      typeof pair === 'string'
        ? { comparison: resolveHeader(cHeaders, pair), reference: resolveHeader(rHeaders, pair), function: defaultFunction }
        : { comparison: resolveHeader(cHeaders, pair.comparison), reference: resolveHeader(rHeaders, pair.reference), function: pair.function ?? defaultFunction },
    );
    for (const entry of excludes) {
      if (keyPairs.some((pair) => isExcluded([entry], pair.comparison ?? '', pair.reference ?? ''))) {
        throw new ToolError(`The excludeColumns entry "${entry}" excludes a header that keyPairs names. Remove the entry, or the Key Pair.`);
      }
      if (comparePairs.some((pair) => isExcluded([entry], pair.comparison ?? '', pair.reference ?? ''))) {
        throw new ToolError(`The excludeColumns entry "${entry}" excludes a header that comparePairs names. excludeColumns only shapes the pairs made when comparePairs is left out; remove the entry, or the pair.`);
      }
    }
  } else {
    for (const entry of excludes) {
      if (keyPairs.some((pair) => isExcluded([entry], pair.comparison ?? '', pair.reference ?? ''))) {
        throw new ToolError(`The excludeColumns entry "${entry}" excludes a header that keyPairs names. Remove the entry, or the Key Pair.`);
      }
    }
    const keyHeaders = new Set(keyPairs.flatMap((pair) => [normaliseHeader(pair.comparison ?? ''), normaliseHeader(pair.reference ?? '')]));
    const { paired } = pairHeaders(cHeaders, rHeaders);
    comparePairs = paired
      .filter(({ comparison: c, reference: r }) => !keyHeaders.has(normaliseHeader(cHeaders[c]!)) && !keyHeaders.has(normaliseHeader(rHeaders[r]!)))
      .filter(({ comparison: c, reference: r }) => !isExcluded(excludes, cHeaders[c]!, rHeaders[r]!))
      .map(({ comparison: c, reference: r }) => ({ comparison: cHeaders[c]!, reference: rHeaders[r]!, function: defaultFunction }));
  }

  const engineSide = (which: 'comparison' | 'reference', table: LoadedTable, headers: readonly string[]) => ({
    file: table.fileName,
    sheet: table.tableName,
    aggregation: aggregation[which],
    duplicateHandling: (setup[which].duplicateHandling ?? 'Exclude') as DuplicateHandling,
    filters: filtersOf(setup[which].filters, headers),
  });
  return {
    setup: {
      comparison: engineSide('comparison', comparison, cHeaders),
      reference: engineSide('reference', reference, rHeaders),
      keyPairs,
      comparePairs,
      threshold: setup.threshold ?? 0,
      ignoreSign: setup.ignoreSign ?? false,
    },
    tables: { comparison, reference },
    generatedComparePairs: generated,
    excludeColumns: [...excludes],
  };
}

function readSetupFileText(file: string, context: ToolContext): { text: string; folder: string } {
  const resolved = resolveAllowedPath(file, 'file', { folders: context.folders, ...(context.homeFolder ? { homeFolder: context.homeFolder } : {}) });
  if (statSync(resolved.path).size > SETUP_FILE_MAX_BYTES) throw new ToolError('That file is too large to be a setup file.');
  return { text: readFileSync(resolved.path, 'utf8'), folder: path.dirname(resolved.path) };
}

/** Loads the Setup of a setup file (SPEC §5.1): a Pramaan `.pramaan.json` or an MCP `.pramaan-mcp.json`. File names in it are resolved in the setup file's own folder. */
function normaliseFile(file: string, context: ToolContext): NormalisedSetup {
  const { text, folder } = readSetupFileText(file, context);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ToolError('That file is not a setup file: it is not JSON.');
  }
  const format = typeof json === 'object' && json !== null ? (json as { format?: unknown }).format : undefined;
  if (format === MCP_SETUP_FORMAT) {
    const parsed = mcpSetupFileSchema.safeParse(json);
    if (!parsed.success) throw new ToolError('That setup file is damaged: it does not match the pramaan-mcp-setup format.');
    const absolute = (side: SideSetupInput): SideSetupInput => ({ ...side, ...(side.file !== undefined ? { file: path.resolve(folder, side.file) } : {}) });
    const { comparison, reference, ...rest } = parsed.data;
    const inline = { ...rest, comparison, reference };
    delete (inline as Record<string, unknown>)['format'];
    delete (inline as Record<string, unknown>)['formatVersion'];
    return normaliseInline({ ...inline, comparison: absolute(inline.comparison), reference: absolute(inline.reference) }, context);
  }
  const parsed = parseSetupFile(text);
  if (!parsed.ok) throw new ToolError(parsed.message);
  const setup = setupOfFile(parsed.setup);
  const open = (which: 'comparison' | 'reference') =>
    loadTable({ file: path.join(folder, setup[which].file), sheet: setup[which].sheet }, context);
  return { setup, tables: { comparison: open('comparison'), reference: open('reference') }, generatedComparePairs: false, excludeColumns: [] };
}

/** Normalises a `SetupInput`: exactly one of `setup_file` and `setup`. Throws a `ToolError`. */
export function normaliseSetup(input: SetupInput, context: ToolContext): NormalisedSetup {
  exactlyOne(input);
  return input.setup_file !== undefined ? normaliseFile(input.setup_file, context) : normaliseInline(input.setup!, context);
}

/** Pramaan's own validation of a normalised Setup (Pramaan §4.8): every failure at once, worded as the app words it. */
export function validateNormalised(normalised: Pick<NormalisedSetup, 'setup' | 'tables'>): ValidationFailure[] {
  const sheet = (table: LoadedTable): Sheet => table.sheet;
  return validateSetup(normalised.setup, { comparison: sheet(normalised.tables.comparison), reference: sheet(normalised.tables.reference) });
}
