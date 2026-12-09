/** Tool descriptions, word for word from SPEC Appendix A.3. A Protocol test compares them with SPEC.md. */
export const TOOL_DESCRIPTIONS = {
  list_files:
    "Lists the files Pramaan can compare in a folder (Excel, CSV, delimited text, JSON, JSON Lines), with each file's sheet names, and any saved setup files. Use it when the user has not named exact files. Only allowed folders can be read; with no folder given, lists every allowed folder.",
  describe_sheet:
    "Shows one table's headers and a profile of each column: row count, blanks, distinct and unique values, how many values Pramaan reads as numbers, dates or text, long numeric IDs, dates with a time of day, and example values. Use it to understand a file before choosing a key, or to explain a surprising result.",
  suggest_setup:
    'Proposes a Setup for comparing two tables: Key Pairs (the columns that identify a row) and Compare Pairs (the columns to compare), with the evidence (duplicate keys, blank keys, keys found on both sides), possible column pairs whose names differ, columns that look volatile, and a confidence. When confidence is medium or low, confirm the key with the user before compare. Pass the proposed Setup to compare unchanged or edited.',
  check_setup:
    "Checks a Setup without comparing: every validation problem, worded as the Pramaan app words it, the key check (unique keys, duplicate keys per side, long numeric IDs), row filter effects, example keys and columns found on only one side. Use it after editing a Setup by hand; compare runs the same checks itself.",
  compare:
    "Compares the Comparison table with the Reference table and returns the verdict (same or different, with reasons), Pramaan's Summary (rows, keys, mismatches per column, data issues), totals and differences per numeric column, and a short preview of the differences. Duplicate keys do not stop the run unless on_duplicates is \"stop\"; they are reported first. Returns a run_id for get_results and export_results.",
  compare_batch:
    'Compares every pair of files with the same name in two folders, using one Setup template with no file names in it, and returns one line per pair (verdict and counts), files found in only one folder, and an overall verdict. Use it when a test run writes many output files. Give the baseline folder as reference_folder.',
  get_results:
    "Returns one page of a run's results: the grid (Comparison keys, with views for keys where All Match is FALSE, keys Only in Comparison, or mismatches in one column), exceptions (keys Only in Reference), duplicates, data issues or filtered-out rows. Give key to search keys; an exact key returns it in detail with its source rows. Sort the grid by the largest numeric difference in a column. Ask only for what the user needs.",
  export_results:
    "Writes a run's full results to a new file: the Pramaan Excel workbook (Summary, Results, Annotated Comparison, Duplicates, Exceptions and Data Issues sheets, with the app's highlights) or a JSON results file for programs and CI. Never overwrites a file. Returns the path.",
  save_setup:
    'Saves a Setup to a setup file so the same comparison can run again, from an agent, the command line or CI. Writes a Pramaan web app setup file when the app could run it, otherwise a .pramaan-mcp.json file. Replaces only an existing setup file of the same kind.',
} as const;
