/**
 * The files of the Budget and paging suite and the keys each section must list, in order, worked out by formula from
 * the definition in tests/expected/results/budget-paging.json (never from a run of the code under test).
 *
 * Reference R: ids 1..500. Comparison C: ids 3..520, with ids 100..129 twice, ids 200..219 labelled `#N/A`, ids
 * divisible by 7 with amount id + 1, and a row filter `label Does not contain item-50` that removes ids 50 and 500..509 (`Contains` would keep them: Pramaan §4.2a).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const isDuplicate = (id: number) => id >= 100 && id <= 129;
const isErrorLabel = (id: number) => id >= 200 && id <= 219;
export const isFiltered = (id: number) => id === 50 || (id >= 500 && id <= 509);
const amountDiffers = (id: number) => id % 7 === 0;

export const SETUP = {
  comparison: { file: 'comparison.csv', filters: [{ column: 'label', condition: 'Does not contain' as const, values: ['item-50'] }] },
  reference: { file: 'reference.csv' },
  keyPairs: ['id'],
};

export function writeBudgetFiles(folder: string): void {
  mkdirSync(folder, { recursive: true });
  const reference = ['id,amount,label', ...range(1, 500).map((id) => `${id},${id},item-${id}`)];
  const comparison = ['id,amount,label'];
  for (const id of range(3, 520)) {
    const row = `${id},${amountDiffers(id) ? id + 1 : id},${isErrorLabel(id) ? '#N/A' : `item-${id}`}`;
    comparison.push(row);
    if (isDuplicate(id)) comparison.push(row);
  }
  writeFileSync(path.join(folder, 'reference.csv'), `${reference.join('\n')}\n`);
  writeFileSync(path.join(folder, 'comparison.csv'), `${comparison.join('\n')}\n`);
}

const excludedKeys = (id: number) => isDuplicate(id);
/** Found: in both files after the filter, not a duplicate key. */
const found = (id: number) => id >= 3 && id <= 500 && !isFiltered(id) && !excludedKeys(id);
/** Only in Comparison: kept Comparison ids that Reference lacks. */
const onlyInComparison = (id: number) => id >= 501 && id <= 520 && !isFiltered(id);
/** Only in Reference: Reference ids with no kept Comparison row (and not an excluded duplicate key). */
const onlyInReference = (id: number) => id >= 1 && id <= 500 && !excludedKeys(id) && (id < 3 || isFiltered(id));

export const ids = {
  grid: range(3, 520).filter((id) => found(id) || onlyInComparison(id)),
  exceptions: range(1, 500).filter(onlyInReference),
  duplicates: range(100, 129),
  filteredOut: range(3, 520).filter(isFiltered),
  dataIssues: range(200, 219),
};

const amountFalse = (id: number) => found(id) && amountDiffers(id);
const labelFalse = (id: number) => found(id) && isErrorLabel(id);

export function expectedGridIds(view: string, sort: string | undefined): number[] {
  let list: number[];
  switch (view) {
    case 'all':
      list = ids.grid;
      break;
    case 'all_match_false':
      list = ids.grid.filter((id) => amountFalse(id) || labelFalse(id));
      break;
    case 'only_in_comparison':
      list = ids.grid.filter(onlyInComparison);
      break;
    case 'mismatches_in:amount':
      list = ids.grid.filter(amountFalse);
      break;
    case 'mismatches_in:label':
      list = ids.grid.filter(labelFalse);
      break;
    default:
      throw new Error(`no expectation for view ${view}`);
  }
  if (sort === 'largest_difference:amount') {
    // Numeric differences first, largest first (1 for the amounts that differ, else 0), ties in source order; rows with no numeric difference last.
    const rank = (id: number) => (onlyInComparison(id) ? -1 : amountDiffers(id) ? 1 : 0);
    return list
      .map((id, position) => ({ id, position, rank: rank(id) }))
      .sort((a, b) => (a.rank === -1 ? 1 : 0) - (b.rank === -1 ? 1 : 0) || b.rank - a.rank || a.position - b.position)
      .map((entry) => entry.id);
  }
  return list;
}
