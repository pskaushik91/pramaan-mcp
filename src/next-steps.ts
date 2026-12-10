/**
 * The next step each result ends with (SPEC Principle 4). Steps name only tools this server has, so an agent is never
 * told to call one that does not exist yet.
 */
export type ToolSet = ReadonlySet<string>;

const has = (tools: ToolSet, name: string): boolean => tools.has(name);

export function listFilesNextStep(tools: ToolSet, hasMore: boolean, hasSetups: boolean, hasSubfolders = false): string {
  const steps: string[] = [];
  if (hasMore) steps.push('Call list_files again with next_cursor to see more files.');
  steps.push(
    has(tools, 'suggest_setup')
      ? 'Use describe_sheet to see a file\'s columns, and suggest_setup with the two files to compare to get a Setup.'
      : 'Use describe_sheet to see a file\'s columns.',
  );
  if (hasSetups) steps.push(has(tools, 'compare') ? 'A saved setup file can be run with compare using setup_file.' : 'Saved setup files are listed; running them needs the comparison tools, which this version does not have.');
  if (hasSubfolders) steps.push('To see the files in a sub-folder, call list_files with its path as folder.');
  return steps.join(' ');
}

export function describeSheetNextStep(tools: ToolSet, nextColumns: number | null): string {
  if (nextColumns !== null) return `Call describe_sheet again with the same arguments and next_cursor to see the next ${nextColumns} or fewer columns, or name the columns you need with columns.`;
  return has(tools, 'suggest_setup') ? 'To compare this table with another, call suggest_setup with both files.' : 'Describe the other file too, then compare the two tables\' columns.';
}

export function suggestNextStep(tools: ToolSet, confidence: 'high' | 'medium' | 'low', hasSetup: boolean, aggregateOffered: boolean): string {
  if (!hasSetup) {
    return 'No Setup can be proposed. Use describe_sheet on each file to see its headers, then ask the user which columns correspond.';
  }
  const compare = has(tools, 'compare');
  if (confidence === 'high') {
    return compare
      ? 'Pass setup to compare unchanged, or edited.'
      : 'Tell the user the proposed key and Compare Pairs. The tools that run a comparison are not part of this version yet.';
  }
  const confirm = 'Confirm the key, and any possible pairs, with the user before comparing; the reasons say what is uncertain.';
  const aggregate = aggregateOffered ? ' aggregate_alternative sets the sides with repeated keys to Aggregate by key; offer it if the user wants those rows added up.' : '';
  return `${confirm}${aggregate}${compare ? ' Then pass the agreed Setup to compare.' : ''}`;
}

export function checkSetupNextStep(tools: ToolSet, ready: boolean): string {
  if (ready) return has(tools, 'compare') ? 'Call compare with the same Setup.' : 'The Setup is ready; the tools that run a comparison are not part of this version yet.';
  return 'Fix the problems listed, using the headers describe_sheet shows for each file, then call check_setup again. compare refuses to run until none is left.';
}

export function compareNextStep(tools: ToolSet, same: boolean, anyFalse: boolean, anyOnlyReference: boolean): string {
  const steps: string[] = [];
  if (same) steps.push('The tables match under Pramaan\'s rules.');
  if (has(tools, 'get_results')) {
    if (anyFalse) steps.push('get_results (view all_match_false) lists the differences; sort largest_difference:<Column> ranks a numeric column.');
    if (anyOnlyReference) steps.push('section exceptions lists keys Only in the Reference.');
    if (!same) steps.push('An exact key shows its source rows.');
  }
  if (has(tools, 'export_results')) steps.push('export_results writes the full detail to a workbook or a results file.');
  if (has(tools, 'save_setup')) steps.push('save_setup keeps this Setup so the comparison can run again.');
  return steps.length > 0 ? steps.join(' ') : 'Report the verdict and the Summary to the user.';
}

export interface BatchNextStepFacts {
  totals: { same: number; different: number; could_not_run: number; stopped_for_duplicates: number; files_only_in_comparison: number; files_only_in_reference: number; pairs: number };
  /** Completed pairs whose run is still in the run store. */
  keptRuns: number;
  runsNotKept: number;
  more: boolean;
  match: 'same_name' | 'same_stem';
}

export function compareBatchNextStep(tools: ToolSet, facts: BatchNextStepFacts): string {
  const { totals } = facts;
  const steps: string[] = [];
  if (facts.more) steps.push('Call compare_batch again with the same arguments and next_cursor to see more lines.');
  if (totals.pairs > 0 && totals.different === 0 && totals.could_not_run === 0 && totals.stopped_for_duplicates === 0 && totals.files_only_in_comparison === 0 && totals.files_only_in_reference === 0) {
    steps.push('Every pair is the same under Pramaan\'s rules.');
  }
  if (totals.could_not_run > 0) steps.push('Fix the problems listed (the Setup template or the files), then call compare_batch again.');
  if (totals.stopped_for_duplicates > 0) steps.push('Call compare_batch with on_duplicates "proceed" to run the pairs with repeated keys, or compare one pair with another duplicate handling.');
  if (totals.files_only_in_comparison + totals.files_only_in_reference > 0) {
    steps.push(facts.match === 'same_name' ? 'Files with no partner are listed; match "same_stem" pairs files whose names differ only in their extension.' : 'Files with no partner are listed.');
  }
  if (facts.keptRuns > 0 && has(tools, 'get_results')) {
    steps.push('get_results with a run_id shows the differences of one pair' + (has(tools, 'export_results') ? '; export_results writes its full detail.' : '.'));
  }
  if (facts.runsNotKept > 0) steps.push('Runs dropped from the run store cannot be read: run those pairs again with compare, or compare_batch with include set to the file name.');
  return steps.length > 0 ? steps.join(' ') : 'Report the batch verdict and the lines to the user.';
}

export function getResultsNextStep(tools: ToolSet, section: string, more: boolean, detail: boolean): string {
  const steps: string[] = [];
  if (more) steps.push('Call get_results again with the same arguments and next_cursor only if the user needs more rows; do not page through everything.');
  if (detail) steps.push('The key is shown in detail with its source rows.');
  else if (section === 'grid') steps.push('Pass an exact key to see that key in detail; a key Only in the Reference is in section exceptions.');
  if (has(tools, 'export_results')) steps.push('export_results writes the full detail to a file.');
  return steps.length > 0 ? steps.join(' ') : 'Answer the user\'s question from these rows.';
}

export function saveSetupNextStep(tools: ToolSet, file: string, format: 'pramaan-setup' | 'pramaan-mcp-setup'): string {
  const run = has(tools, 'compare') ? `compare with setup_file "${file}" runs it again` : `the file is saved`;
  const where = format === 'pramaan-setup' ? 'The Pramaan web app can load this file from the folder of the two files.' : 'The Pramaan web app does not load this kind of file; only Pramaan MCP does.';
  return `${run}, from an agent, the command line or CI. ${where}`;
}
