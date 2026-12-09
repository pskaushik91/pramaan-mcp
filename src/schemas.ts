/**
 * Input and output schemas (SPEC Appendix A.2 and A.3, Section 7). Parameter names, types, enums and defaults are
 * those of Appendix A; a Protocol test compares the server's tool list with it. Descriptions are short because a
 * client sends every schema to the model in every conversation (Appendix A: under 6,000 tokens in all).
 */
import { z } from 'zod';
import { FILTER_CONDITIONS } from '../vendor/pramaan/src/engine/index';

const FORMATS = ['excel', 'csv', 'delimited', 'json', 'jsonl'] as const;
const DELIMITERS = [',', ';', '\t', '|'] as const;

/** `Side` (A.2): one table. */
export const sideShape = {
  file: z.string().min(1).describe('Path, absolute or relative to the first allowed folder; ~ is the home folder'),
  sheet: z.string().optional().describe('Sheet name; needed when the file has more than one'),
  format: z.enum(FORMATS).optional().describe('Overrides the file extension'),
  records: z.string().optional().describe('JSON: JSON Pointer to the records array'),
  delimiter: z.enum(DELIMITERS).optional().describe('Delimited text: overrides detection'),
};

export const filterSchema = z.object({
  column: z.string(),
  condition: z.enum(FILTER_CONDITIONS),
  values: z.array(z.string()).optional(),
});

export const listFilesInput = z.object({
  folder: z.string().optional().describe('An allowed folder; default every allowed folder'),
  cursor: z.string().optional(),
});

export const describeSheetInput = z.object({
  ...sideShape,
  columns: z.array(z.string()).optional().describe('Headers to profile; default all'),
  cursor: z.string().optional(),
});

const suggestSide = z.object({ ...sideShape, filters: z.array(filterSchema).optional().describe('Row filters applied before suggesting') });

export const suggestSetupInput = z.object({
  comparison: suggestSide,
  reference: suggestSide,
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
});

export const describeSheetOutput = z.object({
  file: z.string(),
  format: z.enum(FORMATS),
  sheet: z.string(),
  tables: z.array(z.string()),
  tables_total: z.number(),
  delimiter: nullableString,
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
