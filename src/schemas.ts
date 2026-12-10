/**
 * Input and output schemas (SPEC Appendix A.2 and A.3, Section 7). Parameter names, types, enums and defaults are
 * those of Appendix A; a Protocol test compares the server's tool list with it. Descriptions are short because a
 * client sends every schema to the model in every conversation (Appendix A: under 6,000 tokens in all).
 */
import { z } from 'zod';
import { FILTER_CONDITIONS } from '../vendor/pramaan/src/engine/index';
import { SECTIONS } from './results-view';

/** Shared parameter text (Glama and other clients show it to the model). */
const CURSOR_DOC = 'Paging: pass the next_cursor of the previous result of this same call (same other arguments) to get the next page; leave out for the first page';

const FORMATS = ['excel', 'csv', 'delimited', 'json', 'jsonl', 'xml', 'yaml', 'parquet', 'fixed-width'] as const;
const DELIMITERS = [',', ';', '\t', '|'] as const;

/** `Side` (A.2): one table. */
export const sideShape = {
  file: z.string().min(1).describe('Path, absolute or relative to the first allowed folder; ~ is the home folder'),
  sheet: z.string().optional().describe('Sheet name; needed when the file has more than one'),
  format: z.enum(FORMATS).optional().describe('Overrides the file extension'),
  records: z.string().optional().describe('JSON, YAML: JSON Pointer to the records array; XML: element path such as Orders/Order'),
  delimiter: z.enum(DELIMITERS).optional().describe('Delimited text: overrides detection'),
  layout: z.array(z.object({ header: z.string(), start: z.number(), width: z.number() })).optional().describe('Fixed-width text: columns as header, start (from 1) and width in characters'),
};

export const filterSchema = z.object({
  column: z.string(),
  condition: z.enum(FILTER_CONDITIONS),
  values: z.array(z.string()).optional(),
});

export const listFilesInput = z.object({
  folder: z.string().optional().describe('An allowed folder; default every allowed folder'),
  cursor: z.string().optional().describe(CURSOR_DOC),
});

export const describeSheetInput = z.object({
  ...sideShape,
  columns: z.array(z.string()).optional().describe('Headers to profile; default all'),
  cursor: z.string().optional().describe(CURSOR_DOC),
});

const suggestSide = z.object({ ...sideShape, filters: z.array(filterSchema).optional().describe('Row filters applied before suggesting') });

export const suggestSetupInput = z.object({
  comparison: suggestSide.describe('The table being checked: its file, and sheet, format, records, delimiter or row filters when needed'),
  reference: suggestSide.describe('The trusted table: its file, and sheet, format, records, delimiter or row filters when needed'),
  excludeColumns: z.array(z.string()).optional().describe('Headers or patterns (* matches any characters) to leave out of the Compare Pairs'),
});

// ---- output schemas (structured content) ----

const nullableString = z.string().nullable();

export const listFilesOutput = z.object({
  folders: z.array(
    z.object({
      folder: z.string(),
      files: z.array(
        z.object({
          name: z.string(),
          path: z.string(),
          format: z.enum(FORMATS),
          size: z.number(),
          modified: z.string(),
          tables: z.array(z.string()).nullable(),
          tables_total: z.number().nullable(),
          unreadable: z.string().optional(),
        }),
      ),
      setup_files: z.array(
        z.object({
          name: z.string(),
          path: z.string(),
          format: z.enum(['pramaan-setup', 'pramaan-mcp-setup']),
          comparison: z.object({ file: z.string(), sheet: nullableString }),
          reference: z.object({ file: z.string(), sheet: nullableString }),
        }),
      ),
      subfolders: z.array(z.object({ name: z.string(), path: z.string() })),
      subfolders_total: z.number(),
    }),
  ),
  total: z.number(),
  returned: z.number(),
  next_cursor: nullableString,
  budget_limited: z.boolean(),
  next_step: z.string(),
});

const profile = z.object({
  non_blank: z.number(),
  distinct: z.number(),
  unique: z.boolean(),
  numbers: z.number(),
  dates: z.number(),
  text: z.number(),
  blanks: z.number(),
  errors: z.number(),
  long_numbers: z.boolean(),
  time_of_day: z.boolean(),
  examples: z.array(z.string()),
  /** JSON and JSON Lines only: records whose member is JSON null, and records that lack the member (SPEC §6.4). */
  nulls: z.number().optional(),
  missing: z.number().optional(),
});

export const describeSheetOutput = z.object({
  file: z.string(),
  format: z.enum(FORMATS),
  sheet: z.string(),
  tables: z.array(z.string()),
  tables_total: z.number(),
  delimiter: nullableString,
  /** JSON only: where the records came from (SPEC §6.4). */
  records_from: z.object({ pointer: z.string(), how: z.enum(['top-level array', 'records option', 'found within two levels', 'single object', 'repeated under the root', 'documents']), records: z.number() }).nullable().optional(),
  /** JSON and JSON Lines: member names written twice in one object, with the number of records that do (the last value is used). */
  duplicate_members: z.array(z.object({ name: z.string(), records: z.number() })).optional(),
  duplicate_members_total: z.number().optional(),
  data_rows: z.number(),
  hidden_rows: z.number().nullable(),
  merged_cells_note: nullableString,
  header_row_problem: nullableString,
  columns: z.array(
    z.object({
      column: z.string(),
      header: z.string(),
      blank_header: z.boolean(),
      repeated_header: z.boolean(),
      profile,
    }),
  ),
  total: z.number(),
  returned: z.number(),
  next_cursor: nullableString,
  budget_limited: z.boolean(),
  next_step: z.string(),
});

const pairOut = z.object({ comparison: z.string(), reference: z.string() }).meta({ id: 'Pair' });
const countPair = z.object({ comparison: z.number(), reference: z.number() }).meta({ id: 'Counts' });
const keyStats = z.object({
  columns: z.array(pairOut),
  rows: countPair,
  duplicate_keys: countPair,
  blank_keys: countPair,
  found_on_both: z.number(),
  only_in_comparison: z.number(),
  only_in_reference: z.number(),
  coverage: z.number(),
}).meta({ id: 'KeyStats' });

const setupSideOut = z.object({
  file: z.string(),
  sheet: z.string().optional(),
  format: z.enum(FORMATS).optional(),
  records: z.string().optional(),
  delimiter: z.enum(DELIMITERS).optional(),
  layout: z.array(z.object({ header: z.string(), start: z.number(), width: z.number() })).optional(),
  aggregation: z.enum(['None', 'Aggregate by key']).optional(),
  filters: z.array(filterSchema.meta({ id: 'Filter' })).optional(),
}).meta({ id: 'SetupSide' });
const setupOut = z.object({
  comparison: setupSideOut,
  reference: setupSideOut,
  keyPairs: z.array(pairOut),
  comparePairs: z.array(pairOut.extend({ function: z.enum(['Sum', 'Count', 'Min', 'Max', 'Avg']).optional() })).optional(),
  excludeColumns: z.array(z.string()).optional(),
}).meta({ id: 'Setup' });

const list = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), total: z.number(), returned: z.number() });

export const suggestSetupOutput = z.object({
  sides: z.object({ comparison: z.string(), reference: z.string() }),
  confidence: z.enum(['high', 'medium', 'low']),
  reasons: z.array(z.object({ code: z.string(), side: z.enum(['Comparison', 'Reference']).optional(), text: z.string() })),
  setup: setupOut.nullable(),
  compare_pairs_omitted: z.boolean(),
  key: keyStats.nullable(),
  alternatives: z.array(z.object({ key: keyStats })),
  unpaired_headers: z.object({ comparison: list(z.string()), reference: list(z.string()) }),
  possible_pairs: list(z.object({ comparison: z.string(), reference: z.string(), why: z.string() })),
  volatile_columns: list(
    z.object({ column: z.string(), suggested_exclude: z.string(), differing_keys: z.number(), of_keys: z.number(), looks_like: z.enum(['time_stamp', 'generated_id']) }),
  ),
  aggregate_alternative: z
    .object({
      sides: z.array(z.enum(['Comparison', 'Reference'])),
      setup: setupOut,
      left_out: z.array(z.string()),
    })
    .nullable(),
  search: z.object({ candidates_scored: z.number(), stopped_early: z.boolean() }),
  next_step: z.string(),
});

export type ListFilesOutput = z.infer<typeof listFilesOutput>;
export type DescribeSheetOutput = z.infer<typeof describeSheetOutput>;
export type SuggestSetupOutput = z.infer<typeof suggestSetupOutput>;
export type SetupOut = z.infer<typeof setupOut>;
export type KeyStats = z.infer<typeof keyStats>;


// ---- Phase 2: Setup input shared by check_setup and compare (SPEC §5, Appendix A.2) ----

const setupSideShape = {
  ...sideShape,
  aggregation: z.enum(['None', 'Aggregate by key']).optional().describe('Default None'),
  duplicateHandling: z.enum(['Exclude', 'First occurrence', 'Last occurrence']).optional().describe('Default Exclude'),
  filters: z.array(filterSchema).optional().describe('Row filters'),
};
const pairInputSchema = z.union([
  z.string(),
  z.object({ comparison: z.string(), reference: z.string(), function: z.enum(['Sum', 'Count', 'Min', 'Max', 'Avg']).optional() }),
]).meta({ id: 'Pair' });
// One definition each (`$defs`), so a tool's schema does not carry the side or the filter twice.
const setupSide = z.object(setupSideShape).meta({ id: 'SetupSide' });
const inlineSetup = z.object({
  comparison: setupSide,
  reference: setupSide,
  keyPairs: z.array(pairInputSchema).min(1).describe('A header, or {comparison, reference}'),
  comparePairs: z.array(pairInputSchema).optional().describe('Default: every header on both sides that is not a key or excluded'),
  excludeColumns: z.array(z.string()).optional().describe('Headers or patterns (* matches any characters) left out of the made pairs'),
  threshold: z.number().min(0).optional().describe('Numeric tolerance, 0 or more, for every numeric column; default 0'),
  ignoreSign: z.boolean().optional().describe('Compare numbers by absolute value, so -500 matches 500; default false'),
});
export const setupInputShape = {
  setup_file: z.string().optional().describe('Path of a .pramaan.json or .pramaan-mcp.json file; give this or setup'),
  setup: inlineSetup.optional().describe('An inline Setup; give this or setup_file'),
};

export const checkSetupInput = z.object(setupInputShape);

// ---- Phase 5: compare_batch (SPEC §9.4, Appendix A.3) ----

/** A side of a batch template: a `SetupSide` with no `file` (`compare_batch` fills in each pair's files). */
const { file: templateFile, ...templateSideShape } = setupSideShape;
void templateFile;
const templateSide = z.strictObject(templateSideShape).meta({ id: 'TemplateSide' });
const batchTemplate = z.object({
  comparison: templateSide,
  reference: templateSide,
  keyPairs: z.array(pairInputSchema).min(1).describe('A header, or {comparison, reference}'),
  comparePairs: z.array(pairInputSchema).optional().describe('Default: every header on both sides that is not a key or excluded'),
  excludeColumns: z.array(z.string()).optional().describe('Headers or patterns (* matches any characters) left out of the made pairs'),
  threshold: z.number().min(0).optional().describe('Numeric tolerance, 0 or more, for every numeric column; default 0'),
  ignoreSign: z.boolean().optional().describe('Compare numbers by absolute value, so -500 matches 500; default false'),
});
export const compareBatchInput = z.object({
  comparison_folder: z.string().describe('Folder of the files being checked (Comparison)'),
  reference_folder: z.string().describe('Folder of the trusted files (Reference)'),
  setup_file: z.string().optional().describe('A .pramaan-mcp.json template with no file on either side; give this or setup'),
  setup: batchTemplate.optional().describe('A Setup template with no file on either side; give this or setup_file'),
  include: z.array(z.string()).optional().describe('File name patterns to keep (* matches any characters); default all'),
  exclude: z.array(z.string()).optional().describe('File name patterns to leave out'),
  match: z.enum(['same_name', 'same_stem']).optional().describe('Pair by file name (default) or by name without extension'),
  on_duplicates: z.enum(['proceed', 'stop']).optional().describe('proceed (default) reports duplicate keys and goes on; stop ends a pair that has them'),
  cursor: z.string().optional().describe(CURSOR_DOC),
});
export const compareInput = z.object({
  ...setupInputShape,
  on_duplicates: z.enum(['proceed', 'stop']).optional().describe('proceed (default) reports duplicate keys and goes on; stop ends the run when either side has them'),
  preview_rows: z.number().int().min(0).max(50).optional().describe('Rows of differences to preview, 0 to 50; default 10. Use get_results for the rest'),
});
export const getResultsInput = z.object({
  run_id: z.string().describe('The run_id of a compare result; runs are kept in memory, so an old one may have expired'),
  section: z.enum(SECTIONS).optional().describe('Which part of the results; default grid'),
  view: z.string().optional().describe('Grid: all (default), all_match_false, only_in_comparison or mismatches_in:<Column>. Duplicates and filtered_out: all or side:Comparison or side:Reference. data_issues: also type:<data issue type>. Exceptions: all'),
  key: z.string().optional().describe('Search the displayed key; an exact key returns it in detail'),
  sort: z.string().optional().describe('source (default) or largest_difference:<Column>'),
  columns: z.array(z.string()).optional().describe('Compare columns to show in each grid row; default all'),
  limit: z.number().int().min(1).max(200).optional().describe('Rows per page, 1 to 200; default 20 (a page can be shorter when it would pass the response budget)'),
  cursor: z.string().optional().describe(CURSOR_DOC),
});

// ---- Phase 2: output schemas ----

const sidesOut = z.object({ comparison: z.string(), reference: z.string() }).meta({ id: 'Sides' });
const sideName = z.enum(['Comparison', 'Reference']);
const driftOut = z.object({ only_in_comparison: z.array(z.string()), only_in_reference: z.array(z.string()), excluded: z.array(z.string()) }).meta({ id: 'Drift' });
const mismatchOut = z
  .object({
    kind: z.enum(['number', 'date', 'text', 'blank', 'type', 'error']),
    difference: z.number().optional(),
    days: z.number().optional(),
    reference_kind: z.string().optional(),
    comparison_kind: z.string().optional(),
    reference_error: nullableString.optional(),
    comparison_error: nullableString.optional(),
  })
  .meta({ id: 'Mismatch' });
const cellOutSchema = z
  .object({ column: z.string(), reference: nullableString, comparison: z.string(), match: z.boolean().nullable(), detail: mismatchOut.optional() })
  .meta({ id: 'Cell' });
const rowNumbers = z.array(z.number());
const gridRowOutSchema = z
  .object({
    key: z.string(),
    key_status: z.enum(['Found', 'Only in Comparison']),
    duplicate_note: z.string(),
    all_match: z.boolean().nullable(),
    columns: z.array(cellOutSchema),
    source_rows: z.object({ comparison: rowNumbers, reference: rowNumbers }),
  })
  .meta({ id: 'GridRow' });
const exceptionOutSchema = z
  .object({ key: z.string(), source_rows: rowNumbers, locations: z.array(z.string()).optional(), values: z.array(z.object({ column: z.string(), reference: z.string() })) })
  .meta({ id: 'Exception' });
const validationOut = z
  .object({ problem: z.string(), table: z.string().optional(), row: z.number().optional(), side: sideName.optional(), header: z.string().optional(), message: z.string() })
  .meta({ id: 'Problem' });
const pairsOut = z.array(z.object({ comparison: z.string(), reference: z.string() }));

/** The full shape of a `check_setup` result; the schema sent to clients is the leaner `checkSetupOutput` below. */
export const checkSetupOutputFull = z.object({
  ready: z.boolean(),
  sides: sidesOut,
  problems: z.array(validationOut),
  key_check: z.array(z.string()),
  example_keys: z.array(z.object({ side: sideName, row: z.number(), key: z.string() })),
  row_filters: z.array(z.object({ side: sideName, total: z.string(), lines: z.array(z.string()) })),
  column_drift: driftOut,
  compare_pairs: z.object({ made_by_server: z.boolean(), pairs: pairsOut }),
  next_step: z.string(),
});

const verdictOutSchema = z
  .object({
    result: z.enum(['same', 'different']),
    reasons: z.array(z.object({ code: z.string(), count: z.number(), text: z.string(), side: sideName.optional() })),
  })
  .meta({ id: 'Verdict' });
const handlingOut = z.array(z.object({ side: sideName, handling: z.string() }));
const sideSummary = z.object({ source_rows: z.number(), removed_by_filters: z.number(), rows_compared: z.number(), duplicate_keys: z.number(), duplicate_rows: z.number(), hidden_rows: z.number() });

/** The full shape of a `compare` result; the schema sent to clients is the leaner `compareOutput` below. */
export const compareOutputFull = z.object({
  status: z.enum(['completed', 'stopped_for_duplicates']),
  run_id: z.string().optional(),
  sides: sidesOut,
  duplicates_notice: z.object({ text: z.string(), handling: handlingOut, key_check: z.array(z.string()) }).optional(),
  stopped: z.object({ text: z.string(), counts: z.object({ comparison: z.number(), reference: z.number(), total: z.number() }), key_check: z.array(z.string()), handling: handlingOut, ways_on: z.array(z.string()) }).optional(),
  verdict: verdictOutSchema.optional(),
  column_drift: driftOut.optional(),
  summary: z
    .object({
      comparison: sideSummary,
      reference: sideSummary,
      found: z.number(),
      only_in_comparison: z.number(),
      only_in_reference: z.number(),
      keys_duplicate_excluded: z.number(),
      rows_duplicate_not_used: z.number(),
      all_match_false: z.number(),
      data_issues: z.record(z.string(), z.number()),
      threshold: z.number(),
      ignore_sign: z.boolean(),
    })
    .optional(),
  columns: z
    .array(
      z.object({
        column: z.string(),
        mismatches: z.number(),
        totals: z.object({ pairs: z.number(), reference: z.number(), comparison: z.number(), difference: z.number() }).optional(),
      }),
    )
    .optional(),
  time_of_day: z.array(z.object({ column: z.string(), keys: z.number(), text: z.string() })).optional(),
  preview: z
    .object({
      false_keys: z.object({ items: z.array(gridRowOutSchema), total: z.number() }),
      only_in_comparison: z.object({ items: z.array(gridRowOutSchema), total: z.number() }),
      only_in_reference: z.object({ items: z.array(exceptionOutSchema), total: z.number() }),
    })
    .optional(),
  sections: z.object({ grid: z.number(), exceptions: z.number(), duplicates: z.number(), data_issues: z.number(), filtered_out: z.number() }).optional(),
  compare_pairs: z.object({ pairs: pairsOut, excluded: z.array(z.string()) }).optional(),
  budget_limited: z.boolean(),
  next_step: z.string(),
});

const batchReason = z.object({ code: z.string(), count: z.number(), text: z.string() });
const batchTotals = z.object({
  pairs: z.number(),
  same: z.number(),
  different: z.number(),
  could_not_run: z.number(),
  stopped_for_duplicates: z.number(),
  files_only_in_comparison: z.number(),
  files_only_in_reference: z.number(),
  keys_found: z.number(),
  keys_only_in_comparison: z.number(),
  keys_only_in_reference: z.number(),
  false_results: z.number(),
  duplicate_keys: z.number(),
});
const batchPairLine = z.object({
  kind: z.literal('pair'),
  name: z.string(),
  comparison_file: z.string(),
  reference_file: z.string(),
  result: z.enum(['same', 'different', 'could_not_run', 'stopped_for_duplicates']),
  found: z.number().optional(),
  only_in_comparison: z.number().optional(),
  only_in_reference: z.number().optional(),
  false_results: z.number().optional(),
  duplicate_keys: z.number().optional(),
  run_id: z.string().optional(),
  run_kept: z.boolean().optional(),
  reasons: z.array(z.string()).optional(),
  problems: z.array(z.string()).optional(),
  notice: z.string().optional(),
  time_of_day: z.array(z.string()).optional(),
});
const batchUnpairedLine = z.object({ kind: z.literal('unpaired'), side: sideName, file: z.string(), reason: z.enum(['no_counterpart', 'ambiguous']), text: z.string() });

/** The full shape of a `compare_batch` result; the schema sent to clients is the leaner `compareBatchOutput` below. */
export const compareBatchOutputFull = z.object({
  verdict: z.object({ result: z.enum(['same', 'different']), reasons: z.array(batchReason) }),
  folders: z.object({ comparison: z.string(), reference: z.string() }),
  match: z.enum(['same_name', 'same_stem']),
  totals: batchTotals,
  lines: z.array(z.union([batchPairLine, batchUnpairedLine])),
  total: z.number(),
  returned: z.number(),
  next_cursor: nullableString,
  budget_limited: z.boolean(),
  runs_not_kept: z.number(),
  next_step: z.string(),
});
export type CompareBatchOutput = z.infer<typeof compareBatchOutputFull>;
export type BatchLineOut = CompareBatchOutput['lines'][number];

const duplicateOutSchema = z.object({ key: z.string(), repeats_on: z.string(), comparison_rows: z.number(), reference_rows: z.number(), handling: z.string() }).meta({ id: 'Duplicate' });
const dataIssueOutSchema = z.object({ side: sideName, side_label: z.string(), rows: rowNumbers, locations: z.array(z.string()).optional(), column: z.string(), value: z.string(), type: z.string() }).meta({ id: 'DataIssue' });
const filteredOutSchema = z.object({ side: sideName, side_label: z.string(), key: z.string(), row: z.number(), location: z.string().optional() }).meta({ id: 'FilteredOut' });

const detailOutSchema = z
  .object({
    key: z.string(),
    status: z.enum(['Found', 'Only in Comparison', 'Only in Reference', 'Duplicate']),
    grid_row: gridRowOutSchema.nullable(),
    exception: exceptionOutSchema.nullable(),
    source_rows: z.array(
      z.object({
        side: sideName,
        label: z.string(),
        aggregated: z.boolean(),
        columns: z.array(z.string()),
        functions: z.array(nullableString),
        rows: z.array(z.object({ location: z.string(), key: z.string(), values: z.array(z.string()) })),
        rows_total: z.number().optional(),
        result: z.array(z.string()).nullable(),
      }),
    ),
    duplicate_review: z
      .object({
        columns: z.array(z.string()),
        rows: z.array(z.object({ side: sideName, location: z.string(), values: z.array(nullableString) })),
        total_rows: z.number(),
        same: z.array(z.boolean()),
      })
      .nullable(),
  })
  .meta({ id: 'Detail' });

/** The full shape of a `get_results` result; the schema sent to clients is the leaner `getResultsOutput` below. */
export const getResultsOutputFull = z.object({
  run_id: z.string(),
  section: z.enum(SECTIONS),
  view: z.string(),
  sides: sidesOut,
  rows: z.array(z.union([gridRowOutSchema, exceptionOutSchema, duplicateOutSchema, dataIssueOutSchema, filteredOutSchema])),
  detail: detailOutSchema.optional(),
  total: z.number(),
  returned: z.number(),
  next_cursor: nullableString,
  budget_limited: z.boolean(),
  warning: z.string().optional(),
  next_step: z.string(),
});

export type CheckSetupOutput = z.infer<typeof checkSetupOutputFull>;
export type CompareOutput = z.infer<typeof compareOutputFull>;
export type GetResultsOutput = z.infer<typeof getResultsOutputFull>;

// The schemas clients receive. Tool schemas count against a token limit (SPEC Appendix A, G6), so the parts that are lists of
// rows, details and notices say only what they hold and which field names the row; the full shape above is what the
// tests validate every result against, and the text of each result shows the columns.
const keyedRows = z.object({ items: z.array(z.looseObject({ key: z.string() })), total: z.number() });

export const checkSetupOutput = checkSetupOutputFull.extend({
  problems: z.array(z.looseObject({ message: z.string() })),
  example_keys: z.array(z.looseObject({ key: z.string() })),
  row_filters: z.array(z.looseObject({ total: z.string() })),
  compare_pairs: z.looseObject({ made_by_server: z.boolean() }),
});

export const compareOutput = compareOutputFull.extend({
  duplicates_notice: z.looseObject({ text: z.string() }).optional(),
  stopped: z.looseObject({ text: z.string(), ways_on: z.array(z.string()) }).optional(),
  preview: z.object({ false_keys: keyedRows, only_in_comparison: keyedRows, only_in_reference: keyedRows }).optional(),
  compare_pairs: z.looseObject({ excluded: z.array(z.string()) }).optional(),
});

export const compareBatchOutput = compareBatchOutputFull.extend({
  lines: z.array(z.looseObject({ kind: z.string() })),
});

export const getResultsOutput = getResultsOutputFull.extend({
  rows: z.array(z.looseObject({})),
  detail: z.looseObject({ key: z.string(), status: z.string() }).optional(),
});


// ---- Phase 4: export_results and save_setup (SPEC §7.7, §7.8, Appendix A.3) ----

export const exportResultsInput = z.object({
  run_id: z.string().describe('The run_id of a compare result; runs are kept in memory, so an old one may have expired'),
  format: z.enum(['xlsx', 'json']).optional().describe('xlsx (default): the Pramaan Excel workbook; json: a results file for programs and CI'),
  folder: z.string().optional().describe("An allowed folder to write into; default the Comparison file's folder"),
});
export const exportResultsOutput = z.object({
  run_id: z.string(),
  path: z.string(),
  format: z.enum(['xlsx', 'json']),
  bytes: z.number(),
  written: z.union([z.object({ sheets: z.array(z.string()) }), z.object({ counts: z.record(z.string(), z.number()) })]),
  engine: z.object({ pramaan: z.string(), pramaan_mcp: z.string() }),
  warning: z.string().optional(),
  next_step: z.string(),
});
export type ExportResultsOutput = z.infer<typeof exportResultsOutput>;

export const saveSetupInput = z.object({
  ...setupInputShape,
  folder: z.string().optional().describe('An allowed folder; default the files\' folder (Pramaan setup file) or the Comparison file\'s folder'),
  file_name: z.string().optional().describe('A plain file name; the right ending is added'),
});
export const saveSetupOutput = z.object({
  path: z.string(),
  format: z.enum(['pramaan-setup', 'pramaan-mcp-setup']),
  format_version: z.number(),
  replaced: z.boolean(),
  next_step: z.string(),
});
export type SaveSetupOutput = z.infer<typeof saveSetupOutput>;
