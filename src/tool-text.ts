/** Tool descriptions, word for word from SPEC Appendix A.3. A Protocol test compares them with SPEC.md. */
export const TOOL_DESCRIPTIONS = {
  list_files:
    "Lists the files Pramaan can compare in a folder (Excel, CSV, delimited text, JSON, JSON Lines), with each file's sheet names, and any saved setup files. Use it when the user has not named exact files. Only allowed folders can be read; with no folder given, lists every allowed folder.",
  describe_sheet:
    "Shows one table's headers and a profile of each column: row count, blanks, distinct and unique values, how many values Pramaan reads as numbers, dates or text, long numeric IDs, dates with a time of day, and example values. Use it to understand a file before choosing a key, or to explain a surprising result.",
  suggest_setup:
    'Proposes a Setup for comparing two tables: Key Pairs (the columns that identify a row) and Compare Pairs (the columns to compare), with the evidence (duplicate keys, blank keys, keys found on both sides), possible column pairs whose names differ, columns that look volatile, and a confidence. When confidence is medium or low, confirm the key with the user before compare. Pass the proposed Setup to compare unchanged or edited.',
} as const;
