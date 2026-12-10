/**
 * The JSON results file (SPEC §7.7): format `pramaan-mcp-results`, version 1. It is for programs and CI, so it is complete:
 * engine and server versions, the run time, the Setup, the verdict, the Summary, column drift, per-column totals, and every
 * difference of the run: each key where All Match is FALSE with its FALSE cells and their mismatch details, each key `Only in
 * Comparison` or `Only in Reference`, each duplicate key, data issue and filtered-out row, with locations in the format's own
 * terms. Rows where All Match is TRUE are counted, not listed. Values are written as the app displays them, never cut. The
 * response budget does not apply to the file. The shape is the Zod schema below, which also generates
 * `schemas/pramaan-mcp-results.schema.json`; every statistic comes from the run store and the engine's results, never
 * from a second reading of the files.
 */
import { z } from 'zod';
import { displayText } from '../vendor/pramaan/src/engine/index';
import { duplicateNoteText } from '../vendor/pramaan/src/ui/state/labels';
import { formatCount } from '../vendor/pramaan/src/ui/state/messages';
import { valueText } from '../vendor/pramaan/src/ui/state/results';
import { FILTER_CONDITIONS } from '../vendor/pramaan/src/engine/index';
import { locationOfRow, type RowLocations } from './locations';
import { mismatchDetail } from './mismatch';
import type { StoredRun } from './runs';
import { summaryOut } from './summary-out';
import { timeOfDayWarning } from './timeofday';
import { ENGINE_COMMIT, VERSION } from './version';

export const RESULTS_FORMAT = 'pramaan-mcp-results';
export const RESULTS_FORMAT_VERSION = 1;

// ---- the schema ----

const side = z.enum(['Comparison', 'Reference']).meta({ id: 'Side' });
const rows = z.array(z.number().int());
const locations = z.array(z.string());
const bothSides = <T extends z.ZodType>(item: T) => z.strictObject({ comparison: item, reference: item });
const rowsOnBothSides = bothSides(rows).meta({ id: 'RowsOnBothSides' });
const locationsOnBothSides = bothSides(locations).meta({ id: 'LocationsOnBothSides' });
const nullableText = z.string().nullable();

const detail = z
  .discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('number'), difference: z.number() }),
    z.strictObject({ kind: z.literal('date'), days: z.number() }),
    z.strictObject({ kind: z.literal('text') }),
    z.strictObject({ kind: z.literal('blank') }),
    z.strictObject({ kind: z.literal('type'), reference_kind: z.string(), comparison_kind: z.string() }),
    z.strictObject({ kind: z.literal('error'), reference_error: nullableText, comparison_error: nullableText }),
  ])
  .meta({ id: 'MismatchDetail', description: 'What kind of difference a FALSE cell is (SPEC §8.4); the number difference is Comparison minus Reference' });

const filter = z.strictObject({ column: nullableText, condition: z.enum(FILTER_CONDITIONS), values: z.array(z.string()) });
const setupSide = z
  .strictObject({
    file: z.string(),
    sheet: z.string(),
    aggregation: z.enum(['None', 'Aggregate by key']),
    duplicateHandling: z.enum(['Exclude', 'First occurrence', 'Last occurrence']),
    filters: z.array(filter),
  })
  .meta({ id: 'ResultsSetupSide' });
const pair = z.strictObject({ comparison: nullableText, reference: nullableText });
const source = z
  .strictObject({
    path: z.string(),
    table: z.string(),
    format: z.enum(['excel', 'csv', 'delimited', 'json', 'jsonl', 'xml', 'yaml', 'parquet', 'fixed-width']),
    delimiter: z.string().optional(),
    records: z.string().optional(),
    layout: z.array(z.strictObject({ header: z.string(), start: z.number(), width: z.number() })).optional(),
    size: z.number().int(),
    modified: z.string(),
  })
  .meta({ id: 'ResultsSource' });
const sideSummary = z.strictObject({
  source_rows: z.number().int(),
  removed_by_filters: z.number().int(),
  rows_compared: z.number().int(),
  duplicate_keys: z.number().int(),
  duplicate_rows: z.number().int(),
  hidden_rows: z.number().int(),
});

const cell = z.strictObject({ column: z.string(), reference: z.string(), comparison: z.string(), detail });
const mismatch = z.strictObject({
  key: z.string(),
  source_rows: rowsOnBothSides,
  locations: locationsOnBothSides,
  duplicate_note: z.string(),
  cells: z.array(cell),
});
const onlyInComparison = z.strictObject({
  key: z.string(),
  source_rows: rows,
  locations,
  values: z.array(z.strictObject({ column: z.string(), comparison: z.string() })),
});
const onlyInReference = z.strictObject({
  key: z.string(),
  source_rows: rows,
  locations,
  values: z.array(z.strictObject({ column: z.string(), reference: z.string() })),
});
const handling = z.enum(['Excluded', 'First row used', 'Last row used']);
const duplicate = z.strictObject({
  key: z.string(),
  repeats_on: z.array(side),
  handling: z.strictObject({ comparison: handling.optional(), reference: handling.optional() }),
  rows: rowsOnBothSides,
  locations: locationsOnBothSides,
});
const dataIssue = z.strictObject({ side, rows, locations, column: z.string(), value: z.string(), type: z.string() });
const filteredOut = z.strictObject({ side, key: z.string(), row: z.number().int(), location: z.string() });

export const resultsFileSchema = z
  .strictObject({
    format: z.literal(RESULTS_FORMAT),
    format_version: z.literal(RESULTS_FORMAT_VERSION),
    engine: z.strictObject({ pramaan: z.string().describe('The Pramaan commit (short hash) the comparison rules come from'), pramaan_mcp: z.string() }),
    run_time: z.iso.datetime().describe('When compare ran: UTC, ISO 8601'),
    sides: z.strictObject({ comparison: z.string(), reference: z.string() }).describe('The side labels the texts below use (Pramaan §2)'),
    setup: z
      .strictObject({
        comparison: setupSide,
        reference: setupSide,
        keyPairs: z.array(pair),
        comparePairs: z.array(pair.extend({ function: z.enum(['Sum', 'Count', 'Min', 'Max', 'Avg']).nullable() })),
        threshold: z.number(),
        ignoreSign: z.boolean(),
      })
      .describe("The engine's Setup: file names as Pramaan stores them"),
    exclude_columns: z.array(z.string()),
    sources: z.strictObject({ comparison: source, reference: source }),
    verdict: z.strictObject({
      result: z.enum(['same', 'different']),
      reasons: z.array(z.strictObject({ code: z.string(), count: z.number().int(), text: z.string(), side: side.optional() })),
    }),
    column_drift: z.strictObject({ only_in_comparison: z.array(z.string()), only_in_reference: z.array(z.string()), excluded: z.array(z.string()) }),
    summary: z.strictObject({
      comparison: sideSummary,
      reference: sideSummary,
      found: z.number().int(),
      only_in_comparison: z.number().int(),
      only_in_reference: z.number().int(),
      keys_duplicate_excluded: z.number().int(),
      rows_duplicate_not_used: z.number().int(),
      all_match_false: z.number().int(),
      data_issues: z.record(z.string(), z.number().int()),
      threshold: z.number(),
      ignore_sign: z.boolean(),
    }),
    columns: z.array(
      z.strictObject({
        column: z.string(),
        mismatches: z.number().int(),
        totals: z.strictObject({ pairs: z.number().int(), reference: z.number(), comparison: z.number(), difference: z.number() }).optional(),
      }),
    ),
    time_of_day: z.array(z.strictObject({ column: z.string(), keys: z.number().int(), text: z.string() })),
    counts: z
      .strictObject({
        keys_compared: z.number().int(),
        all_match_true: z.number().int().describe('Keys where All Match is TRUE: counted, not listed'),
        all_match_false: z.number().int(),
        only_in_comparison: z.number().int(),
        only_in_reference: z.number().int(),
        duplicate_keys: z.number().int(),
        data_issues: z.number().int(),
        filtered_out: z.number().int(),
      })
      .describe('The length of each list of differences, and the keys where All Match is TRUE'),
    differences: z.strictObject({
      mismatches: z.array(mismatch).describe('Keys where All Match is FALSE: their FALSE cells'),
      only_in_comparison: z.array(onlyInComparison),
      only_in_reference: z.array(onlyInReference),
      duplicates: z.array(duplicate),
      data_issues: z.array(dataIssue),
      filtered_out: z.array(filteredOut),
    }),
  })
  .meta({ id: 'pramaan-mcp-results', title: 'pramaan-mcp-results', description: 'The JSON results file that Pramaan MCP export_results writes (format pramaan-mcp-results, version 1)' });

export type ResultsFile = z.infer<typeof resultsFileSchema>;

// ---- building the file ----

const at = (where: RowLocations, list: readonly number[]): string[] => list.map((row) => locationOfRow(where, row));

/** The results file of a stored run. Pure: the same run always gives the same file apart from `engine` and `sources`' paths. */
export function buildResultsFile(run: StoredRun): ResultsFile {
  const { results, labels, sources } = run;
  const here = { comparison: sources.comparison.locations, reference: sources.reference.locations };
  const sideOf = (s: typeof run.setup.comparison) => ({
    file: s.file,
    sheet: s.sheet,
    aggregation: s.aggregation,
    duplicateHandling: s.duplicateHandling,
    filters: s.filters.map(({ column, condition, values }) => ({ column, condition, values: [...values] })),
  });
  const sourceOf = (s: typeof sources.comparison) => ({
    path: s.path,
    table: s.table,
    format: s.format as ResultsFile['sources']['comparison']['format'],
    ...(s.delimiter !== undefined ? { delimiter: s.delimiter } : {}),
    ...(s.records !== undefined ? { records: s.records } : {}),
    ...(s.layout !== undefined ? { layout: s.layout.map((c) => ({ header: c.header, start: c.start, width: c.width })) } : {}),
    size: s.size,
    modified: new Date(s.mtimeMs).toISOString(),
  });

  const compareSettings = { threshold: run.setup.threshold, ignoreSign: run.setup.ignoreSign };
  const mismatches: ResultsFile['differences']['mismatches'] = [];
  const onlyInComparison: ResultsFile['differences']['only_in_comparison'] = [];
  let allMatchTrue = 0;
  for (const row of results.grid) {
    if (row.allMatch === true) allMatchTrue += 1;
    if (row.keyStatus === 'Only in Comparison') {
      onlyInComparison.push({
        key: row.key,
        source_rows: row.sourceRows.comparison,
        locations: at(here.comparison, row.sourceRows.comparison),
        values: row.columns.map((c) => ({ column: c.column, comparison: valueText(c.comparison) })),
      });
    } else if (row.allMatch === false) {
      mismatches.push({
        key: row.key,
        source_rows: row.sourceRows,
        locations: { comparison: at(here.comparison, row.sourceRows.comparison), reference: at(here.reference, row.sourceRows.reference) },
        duplicate_note: duplicateNoteText(row.duplicateNoteParts, labels),
        cells: row.columns
          .filter((c) => c.match === false)
          .map((c) => ({
            column: c.column,
            reference: valueText(c.reference!),
            comparison: valueText(c.comparison),
            detail: mismatchDetail(
              { value: c.reference!, date1904: results.reference.date1904 },
              { value: c.comparison, date1904: results.comparison.date1904 },
              compareSettings,
            ) as ResultsFile['differences']['mismatches'][number]['cells'][number]['detail'],
          })),
      });
    }
  }

  return {
    format: RESULTS_FORMAT,
    format_version: RESULTS_FORMAT_VERSION,
    engine: { pramaan: ENGINE_COMMIT, pramaan_mcp: VERSION },
    run_time: new Date(run.ranAt).toISOString(),
    sides: { comparison: labels.comparison, reference: labels.reference },
    setup: {
      comparison: sideOf(run.setup.comparison),
      reference: sideOf(run.setup.reference),
      keyPairs: run.setup.keyPairs.map(({ comparison, reference }) => ({ comparison, reference })),
      comparePairs: run.setup.comparePairs.map(({ comparison, reference, function: fn }) => ({ comparison, reference, function: fn })),
      threshold: run.setup.threshold,
      ignoreSign: run.setup.ignoreSign,
    },
    exclude_columns: [...run.excludeColumns],
    sources: { comparison: sourceOf(sources.comparison), reference: sourceOf(sources.reference) },
    verdict: run.verdict,
    column_drift: run.drift,
    summary: summaryOut(results),
    columns: run.columns.map((c) => ({ column: c.column, mismatches: c.mismatches, ...(c.totals ? { totals: c.totals } : {}) })),
    time_of_day: run.columns.filter((c) => c.time_of_day_keys > 0).map((c) => ({ column: c.column, keys: c.time_of_day_keys, text: timeOfDayWarning(c.column, c.time_of_day_keys, formatCount) })),
    counts: {
      keys_compared: results.grid.length,
      all_match_true: allMatchTrue,
      all_match_false: mismatches.length,
      only_in_comparison: onlyInComparison.length,
      only_in_reference: results.exceptions.length,
      duplicate_keys: results.duplicates.length,
      data_issues: results.dataIssues.length,
      filtered_out: results.comparison.filteredOutRows.length + results.reference.filteredOutRows.length,
    },
    differences: {
      mismatches,
      only_in_comparison: onlyInComparison,
      only_in_reference: results.exceptions.map((row) => ({
        key: row.key,
        source_rows: row.sourceRows,
        locations: at(here.reference, row.sourceRows),
        values: row.values.map((v) => ({ column: v.column, reference: valueText(v.reference) })),
      })),
      duplicates: results.duplicates.map((key) => ({
        key: key.displayedKey,
        repeats_on: [...key.repeatsOn],
        handling: { ...key.handling },
        rows: { comparison: key.rows.comparison, reference: key.rows.reference },
        locations: { comparison: at(here.comparison, key.rows.comparison), reference: at(here.reference, key.rows.reference) },
      })),
      data_issues: results.dataIssues.map((issue) => ({
        side: issue.side,
        rows: issue.rows,
        locations: at(issue.side === 'Comparison' ? here.comparison : here.reference, issue.rows),
        column: issue.column,
        value: displayText(issue.value),
        type: issue.type,
      })),
      filtered_out: (['Comparison', 'Reference'] as const).flatMap((s) => {
        const pick = s === 'Comparison' ? 'comparison' : 'reference';
        return results[pick].filteredOutRows.map((row) => ({ side: s, key: row.displayedKey, row: row.row, location: locationOfRow(here[pick], row.row) }));
      }),
    },
  };
}

/** The text written to a results file: two-space indent and a closing newline. */
export const serialiseResultsFile = (file: ResultsFile): string => `${JSON.stringify(file, null, 2)}\n`;
