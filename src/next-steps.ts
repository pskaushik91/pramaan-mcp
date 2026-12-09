/**
 * The next step each result ends with (SPEC Principle 4). Steps name only tools this server has, so an agent is never
 * told to call one that does not exist yet.
 */
export type ToolSet = ReadonlySet<string>;

const has = (tools: ToolSet, name: string): boolean => tools.has(name);

export function listFilesNextStep(tools: ToolSet, hasMore: boolean, hasSetups: boolean): string {
  const steps: string[] = [];
  if (hasMore) steps.push('Call list_files again with next_cursor to see more files.');
  steps.push(
    has(tools, 'suggest_setup')
      ? 'Use describe_sheet to see a file\'s columns, and suggest_setup with the two files to compare to get a Setup.'
      : 'Use describe_sheet to see a file\'s columns.',
  );
  if (hasSetups) steps.push(has(tools, 'compare') ? 'A saved setup file can be run with compare using setup_file.' : 'Saved setup files are listed; running them needs the comparison tools, which this version does not have.');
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
