/**
 * `export_results` (SPEC §7.7): writes a stored run's full results to a new file, never over an existing one. `xlsx` is the
 * workbook Pramaan's own export code builds (Pramaan §9.4) from the stored run and the time `compare` ran; `json` is the
 * results file of src/results-file.ts. The folder must be an allowed folder; the default is the Comparison file's folder.
 */
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { buildExportWorkbook, SHEET_NAMES } from '../../vendor/pramaan/src/export/workbook';
import { exportBaseName } from '../../vendor/pramaan/src/export/file-name';
import { formatCount } from '../../vendor/pramaan/src/ui/state/messages';
import type { ToolOutput } from '../budget';
import type { ToolContext } from '../context';
import { resolveAllowedPath } from '../paths';
import { buildResultsFile, serialiseResultsFile } from '../results-file';
import { SOURCE_CHANGED_WARNING, sourcesChanged, type RunStore } from '../runs';
import type { ExportResultsOutput } from '../schemas';
import { ENGINE_COMMIT, VERSION } from '../version';
import { createNumberedFile } from '../writes';

export interface ExportResultsArgs {
  run_id: string;
  format?: 'xlsx' | 'json' | undefined;
  folder?: string | undefined;
}

const MIME = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', json: 'application/json' } as const;

/** The local date and time `compare` ran, as Pramaan's file name rule takes it (Pramaan §9.4). */
function localTime(ranAt: number) {
  const date = new Date(ranAt);
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hours: date.getHours(), minutes: date.getMinutes() };
}

export async function exportResults(args: ExportResultsArgs, context: ToolContext, _tools: ReadonlySet<string>, store: RunStore): Promise<ToolOutput> {
  const format = args.format ?? 'xlsx';
  const run = store.get(args.run_id);
  const pathContext = { folders: context.folders, ...(context.homeFolder !== undefined ? { homeFolder: context.homeFolder } : {}) };
  // The folder is checked before anything is built: an export that cannot be written costs nothing.
  const folder = resolveAllowedPath(args.folder ?? path.dirname(run.sources.comparison.path), 'folder', pathContext);
  const base = exportBaseName(run.setup.comparison.file, run.setup.reference.file, localTime(run.ranAt));

  let bytes: Uint8Array;
  let written: ExportResultsOutput['written'];
  let summary: string;
  if (format === 'xlsx') {
    bytes = await buildExportWorkbook({ results: run.results, ranAt: run.ranAt, sheets: run.sheets });
    const aggregated = run.results.comparison.aggregated;
    const sheets = [SHEET_NAMES.summary, SHEET_NAMES.results, ...(aggregated ? [] : [SHEET_NAMES.annotated]), SHEET_NAMES.duplicates, SHEET_NAMES.exceptions, SHEET_NAMES.dataIssues];
    written = { sheets };
    summary = `Sheets: ${sheets.join(', ')}.`;
  } else {
    const file = buildResultsFile(run);
    bytes = new TextEncoder().encode(serialiseResultsFile(file));
    const c = file.counts;
    written = { counts: { ...c } };
    summary = `${formatCount(c.all_match_false)} keys with FALSE results, ${formatCount(c.only_in_comparison)} only in the Comparison, ${formatCount(c.only_in_reference)} only in the Reference, ${formatCount(c.duplicate_keys)} duplicate keys, ${formatCount(c.data_issues)} data issues, ${formatCount(c.filtered_out)} filtered-out rows; ${formatCount(c.all_match_true)} keys match and are counted, not listed.`;
  }

  const name = createNumberedFile(folder.path, base, format, bytes);
  const target = path.join(folder.path, name);
  const warning = sourcesChanged(run) ? SOURCE_CHANGED_WARNING : undefined;
  const next =
    format === 'xlsx'
      ? 'Tell the user the path of the workbook. It has the Summary, the Results grid, the Annotated Comparison, the Duplicates, the Exceptions and the Data Issues, highlighted as the Pramaan app highlights them.'
      : 'Tell the user the path of the results file. It lists every difference of the run (differences) and counts the keys that match (counts), for programs and CI.';
  const structured: ExportResultsOutput = {
    run_id: run.id,
    path: target,
    format,
    bytes: bytes.length,
    written,
    engine: { pramaan: ENGINE_COMMIT, pramaan_mcp: VERSION },
    ...(warning ? { warning } : {}),
    next_step: next,
  };
  const lines = [...(warning ? [warning, ''] : []), `Wrote ${target} (${format === 'xlsx' ? 'Excel workbook' : 'JSON results file'}, ${formatCount(bytes.length)} bytes).`, summary, `Engine: Pramaan ${ENGINE_COMMIT}, pramaan-mcp ${VERSION}.`, '', `Next: ${next}`];
  return { text: lines.join('\n'), structured: structured as unknown as Record<string, unknown>, links: [{ uri: pathToFileURL(target).href, name, mimeType: MIME[format] }] };
}
