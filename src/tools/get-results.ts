/**
 * `get_results` (SPEC §7.6): one page of one section of a stored run, filtered and sorted. Rows come from the results
 * model (Pramaan §9); the views are the grid's filters (§9.2). An exact key returns that key in detail. The page is cut to
 * the response budget from the end, whole rows at a time, and `total`, `returned` and `next_cursor` say what was cut.
 */
import { createHash } from 'node:crypto';
import { cursorPosition, decodeCursor, fitPage, makeCursor, type ToolOutput } from '../budget';
import type { ToolContext } from '../context';
import { ToolError } from '../errors';
import { keyDetail, type DetailOut } from '../key-detail';
import { getResultsNextStep, type ToolSet } from '../next-steps';
import { cell, formatCount } from '../render';
import { dataIssueTable, detailLines, duplicateTable, exceptionTable, filteredOutTable, gridTable } from '../render-rows';
import {
  SECTIONS,
  dataIssueOut,
  duplicateOut,
  exceptionOut,
  filteredOutRows,
  gridIndices,
  gridRowOut,
  normalisedKeyMatch,
  parseGridView,
  parseSideView,
  resolveColumns,
  type SectionName,
} from '../results-view';
import { SOURCE_CHANGED_WARNING, sourcesChanged, type RunStore, type StoredRun } from '../runs';
import type { GetResultsOutput } from '../schemas';
import { DATA_ISSUE_TYPES } from '../../vendor/pramaan/src/ui/state/results';

export interface GetResultsArgs {
  run_id: string;
  section?: SectionName | undefined;
  view?: string | undefined;
  key?: string | undefined;
  sort?: string | undefined;
  columns?: string[] | undefined;
  limit?: number | undefined;
  cursor?: string | undefined;
}

export const DEFAULT_LIMIT = 20;

type Row = GetResultsOutput['rows'][number];

function listing(run: StoredRun, args: GetResultsArgs, section: SectionName, view: string, sort: string, search: string): { indices: number[]; keys: (i: number) => string; build: (i: number) => Row; render: (rows: Row[]) => string } {
  const { results, labels } = run;
  const locationsOf = (side: 'Comparison' | 'Reference') => run.sources[side === 'Comparison' ? 'comparison' : 'reference'].locations;
  const search_ = search.trim();
  const pick = (all: number[], key: (i: number) => string) => (search_ === '' ? all : all.filter((i) => normalisedKeyMatch(key(i), search_)));
  const range = (n: number) => Array.from({ length: n }, (_, i) => i);

  if (section !== 'grid' && sort !== 'source') throw new ToolError('sort applies to the grid section only. Leave it out, or use section grid.');

  switch (section) {
    case 'grid': {
      const parsed = parseGridView(results, view);
      const indices = gridIndices(results, parsed, search_, sort);
      const requested = resolveColumns(results, args.columns);
      const shown: 'false' | 'all' | number[] = requested ?? (parsed.kind === 'false' || parsed.kind === 'mismatch' ? 'false' : 'all');
      return {
        indices,
        keys: (i) => results.grid[i]!.key,
        build: (i) => gridRowOut(results, results.grid[i]!, labels, shown),
        render: (rows) => gridTable(rows as never, shown === 'false'),
      };
    }
    case 'exceptions': {
      if (view !== 'all') throw new ToolError(`"${view}" is not a view of exceptions. The only view is all.`);
      return { indices: pick(range(results.exceptions.length), (i) => results.exceptions[i]!.key), keys: (i) => results.exceptions[i]!.key, build: (i) => exceptionOut(results.exceptions[i]!, run.sources.reference.locations), render: (rows) => exceptionTable(rows as never) };
    }
    case 'duplicates': {
      const side = parseSideView(view, labels, 'duplicates');
      const all = duplicateOut(results, labels);
      const dupes = results.duplicates;
      const kept = range(all.length).filter((i) => side === null || dupes[i]!.repeatsOn.includes(side));
      return { indices: pick(kept, (i) => dupes[i]!.displayedKey), keys: (i) => dupes[i]!.displayedKey, build: (i) => all[i]!, render: (rows) => duplicateTable(rows as never) };
    }
    case 'data_issues': {
      if (search_ !== '') throw new ToolError('key does not apply to data_issues, which have no key. Use view type:<data issue type> or side:<side>.');
      const all = dataIssueOut(results, labels, locationsOf);
      let kept = range(all.length);
      if (view.startsWith('type:')) {
        const type = view.slice('type:'.length);
        if (!DATA_ISSUE_TYPES.includes(type as never)) throw new ToolError(`"${type}" is not a data issue type. Types: ${DATA_ISSUE_TYPES.join('; ')}.`);
        kept = kept.filter((i) => all[i]!.out.type === type);
      } else if (view !== 'all') {
        const side = parseSideView(view, labels, 'data_issues');
        kept = kept.filter((i) => all[i]!.side === side);
      }
      return { indices: kept, keys: () => '', build: (i) => all[i]!.out, render: (rows) => dataIssueTable(rows as never) };
    }
    case 'filtered_out': {
      const side = parseSideView(view, labels, 'filtered_out');
      const all = filteredOutRows(results, labels, locationsOf);
      const kept = range(all.length).filter((i) => side === null || all[i]!.side === side);
      return { indices: pick(kept, (i) => all[i]!.out.key), keys: (i) => all[i]!.out.key, build: (i) => all[i]!.out, render: (rows) => filteredOutTable(rows as never) };
    }
  }
}

/** The cursor of this call; a cursor of another run, or of other arguments, is refused with a message that says so. */
function startOf(cursor: string | undefined, runId: string, scope: string): number {
  if (cursor !== undefined && cursor !== '') {
    const payload = decodeCursor(cursor);
    if (payload.tool === 'get_results' && payload.stamp !== runId) {
      throw new ToolError(`That cursor belongs to another run. Use the next_cursor of a get_results result for run ${runId}, or leave cursor out to start again.`);
    }
  }
  return cursorPosition(cursor, 'get_results', scope, runId);
}

/** At most this many source rows of one side go into a key's detail. */
const DETAIL_ROWS_CAP = 50;

function capDetail(detail: DetailOut): DetailOut & { source_rows: (DetailOut['source_rows'][number] & { rows_total: number })[] } {
  return { ...detail, source_rows: detail.source_rows.map((side) => ({ ...side, rows_total: side.rows.length, rows: side.rows.slice(0, DETAIL_ROWS_CAP) })) };
}

export function getResults(args: GetResultsArgs, context: ToolContext, tools: ToolSet, store: RunStore): ToolOutput {
  const run = store.get(args.run_id);
  const section = args.section ?? 'grid';
  if (!SECTIONS.includes(section)) throw new ToolError(`"${section}" is not a section. Sections: ${SECTIONS.join(', ')}.`);
  const view = args.view ?? 'all';
  const sort = args.sort ?? 'source';
  const limit = args.limit ?? DEFAULT_LIMIT;
  const search = args.key ?? '';

  const lst = listing(run, args, section, view, sort, search);
  const scope = createHash('sha256').update(JSON.stringify([run.id, section, view, search, sort, args.columns ?? null])).digest('hex').slice(0, 24);
  const start = startOf(args.cursor, run.id, scope);

  // An exact key is that key in detail (SPEC §7.6): only on the first page, and only when the key is in the view.
  const exact = search !== '' ? lst.indices.filter((i) => lst.keys(i) === search) : [];
  const detail = exact.length > 0 ? keyDetail(run, search, context) : null;
  const indices = exact.length > 0 ? exact : lst.indices;
  const window = indices.slice(start, start + limit);
  const warning = sourcesChanged(run) ? SOURCE_CHANGED_WARNING : undefined;

  const build = (page: number[], limited: boolean): ToolOutput => {
    const rows = page.map((i) => lst.build(i));
    const more = start + page.length < indices.length;
    const next = more ? makeCursor('get_results', scope, start + page.length, run.id) : null;
    const step = getResultsNextStep(tools, section, more, detail !== null);
    const structured: GetResultsOutput = {
      run_id: run.id,
      section,
      view,
      sides: run.labels,
      rows,
      ...(detail ? { detail: capDetail(detail) as never } : {}),
      total: indices.length,
      returned: rows.length,
      next_cursor: next,
      budget_limited: limited,
      ...(warning ? { warning } : {}),
      next_step: step,
    };
    const lines: string[] = [];
    if (warning) lines.push(warning, '');
    lines.push(
      `Run ${run.id}, section ${section}, view ${cell(view)}${sort !== 'source' ? `, sorted by ${cell(sort)}` : ''}${search !== '' ? `, key search ${cell(search)}` : ''}: showing ${formatCount(rows.length)} of ${formatCount(indices.length)}${limited ? ' (cut to fit the response budget)' : ''}.`,
    );
    lines.push(lst.render(rows));
    if (detail) lines.push('', ...detailLines(capDetail(detail)));
    if (next !== null) lines.push('', `next_cursor: ${next}`);
    lines.push('', `Next: ${step}`);
    return { text: lines.join('\n'), structured: structured as unknown as Record<string, unknown> };
  };

  return fitPage(window, limit, context.config.maxResultChars, build).output;
}
