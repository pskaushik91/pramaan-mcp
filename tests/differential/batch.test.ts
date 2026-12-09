/**
 * Differential testing suite, `compare_batch` (SPEC §9.4, §13; Phase 5 criteria 2 and 4): pairing by name and by stem,
 * unpaired files, per-pair validation failures, the batch totals and verdict, the run store, the budget and paging, progress
 * and cancellation. Expectations: tests/expected/differential/batch.json, worked out by hand before the tool existed.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { sizeOf } from '../../src/budget';
import { BATCH_RUN_DROPPED_MESSAGE } from '../../src/runs';
import { compareBatchOutputFull, type BatchLineOut } from '../../src/schemas';
import type { CompareBatchArgs } from '../../src/tools/compare-batch';
import { differentialFolder, session, toolErrorOf } from '../support/session';
import { root } from '../support/tools';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/differential/batch.json'), 'utf8'));
const template = expected.template;
const scenarios = expected.scenarios as Record<string, any>;

const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pramaan-batch-')));
afterAll(() => rmSync(work, { recursive: true, force: true }));

function write(folder: string, name: string, text: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, name), text);
}

describe.each(Object.entries(scenarios))('compare_batch on %s', (_name, e) => {
  it('gives the verdict, totals and lines of the expectation, in order', async () => {
    const s = session();
    const progress: [number, number][] = [];
    const { structured, text } = await s.compareBatch({ ...e.args, setup: template }, { progress: (done, total) => progress.push([done, total]) });
    expect(compareBatchOutputFull.safeParse(structured).success, JSON.stringify(compareBatchOutputFull.safeParse(structured).error?.issues)).toBe(true);
    expect(structured.verdict).toEqual(e.verdict);
    expect(structured.totals).toEqual(e.totals);
    expect(structured.match).toBe(e.match);
    expect(structured.lines).toHaveLength(e.lines.length);
    e.lines.forEach((line: object, i: number) => expect(structured.lines[i], `line ${i + 1}`).toMatchObject(line));
    expect(structured.total).toBe(e.lines.length);
    expect(structured.returned).toBe(e.lines.length);
    expect(structured.next_cursor).toBeNull();
    expect(structured.budget_limited).toBe(false);
    expect(structured.runs_not_kept).toBe(0);
    expect(structured.folders.comparison).toBe(path.join(differentialFolder, e.args.comparison_folder));
    expect(structured.folders.reference).toBe(path.join(differentialFolder, e.args.reference_folder));
    if (e.storedRuns !== undefined) expect(s.store.size).toBe(e.storedRuns);
    if (e.progress !== undefined) expect(progress).toEqual(e.progress);
    if (e.textStartsWith !== undefined) expect(text.startsWith(e.textStartsWith)).toBe(true);
    for (const word of e.textMustContain ?? []) expect(text).toContain(word);
    for (const word of e.textMustNotContain ?? []) expect(text).not.toContain(word);
    for (const word of e.nextStepMentions ?? []) expect(structured.next_step).toContain(word);
    // The text carries the verdict reasons and every line, for clients that read the text only.
    for (const reason of e.verdict.reasons) expect(text).toContain(reason.text);
    for (const line of structured.lines) expect(text).toContain(line.kind === 'pair' ? line.name : line.file);
  });

  it('gives the same result for the template as a .pramaan-mcp.json file', async () => {
    const inline = (await session().compareBatch({ ...e.args, setup: template })).structured;
    const fromFile = (await session().compareBatch({ ...e.args, setup_file: path.join(differentialFolder, expected.templateFile) })).structured;
    const ids = (out: typeof inline) => ({ ...out, lines: out.lines.map((line) => (line.kind === 'pair' ? { ...line, run_id: line.run_id === undefined ? undefined : 'x' } : line)) });
    expect(ids(fromFile)).toEqual(ids(inline));
  });
});

describe('each line equals the compare of that pair', () => {
  it.each(['differential', 'names', 'stemsSameStem'])('%s', async (name) => {
    const e = scenarios[name];
    const s = session();
    const { structured } = await s.compareBatch({ ...e.args, setup: template });
    for (const line of structured.lines) {
      if (line.kind !== 'pair' || line.result === 'could_not_run' || line.result === 'stopped_for_duplicates') continue;
      const single = (
        await s.compare({
          setup: { comparison: { file: path.join(e.args.comparison_folder, line.comparison_file) }, reference: { file: path.join(e.args.reference_folder, line.reference_file) }, keyPairs: template.keyPairs },
        })
      ).structured;
      const sum = single.columns!.reduce((n, c) => n + c.mismatches, 0);
      expect({ result: line.result, found: line.found, c: line.only_in_comparison, r: line.only_in_reference, f: line.false_results, reasons: line.reasons }).toEqual({
        result: single.verdict!.result,
        found: single.summary!.found,
        c: single.summary!.only_in_comparison,
        r: single.summary!.only_in_reference,
        f: sum,
        reasons: single.verdict!.reasons.map((r) => r.text),
      });
      // The stored run is the run of the pair: its grid is the one compare gives.
      const stored = s.results({ run_id: line.run_id! });
      expect(stored.structured.total).toBe(single.sections!.grid);
    }
  });
});

describe('pairing rules', () => {
  const folder = path.join(work, 'rules');
  const base = path.join(folder, 'baseline');
  const cand = path.join(folder, 'candidate');
  write(base, 'Same.csv', 'id,v\nK1,1\n');
  write(cand, 'Same.csv', 'id,v\nK1,1\n');
  write(base, 'other.csv', 'id,v\nK1,1\n');
  write(cand, 'OTHER.csv', 'id,v\nK1,1\n');
  write(base, '~$lock.xlsx', 'x');
  write(base, '.hidden.csv', 'id,v\nK1,1\n');
  write(base, 'readme.md', 'x');
  const args: CompareBatchArgs = { comparison_folder: cand, reference_folder: base, setup: template };

  it('lists a file with a lock file name, a hidden file or an unreadable kind of file nowhere', async () => {
    const { text } = await session([folder]).compareBatch(args);
    for (const word of ['~$lock', '.hidden', 'readme.md']) expect(text).not.toContain(word);
  });

  it('pairs names exactly, after NFC normalisation: other.csv and OTHER.csv are two files with no partner', async () => {
    const { structured } = await session([folder]).compareBatch(args);
    expect(structured.totals.pairs).toBe(1);
    expect(structured.lines.filter((l) => l.kind === 'unpaired').map((l) => (l as { side: string; file: string }).side + ':' + (l as { file: string }).file)).toEqual(['Comparison:OTHER.csv', 'Reference:other.csv']);
  });

  it('matches include and exclude patterns without regard to case, * standing for any characters, on both folders', async () => {
    const s = session([folder]);
    const one = (await s.compareBatch({ ...args, include: ['SAME.*'] })).structured;
    expect(one.lines.map((l) => (l.kind === 'pair' ? l.name : l.file))).toEqual(['Same.csv']);
    const none = (await s.compareBatch({ ...args, include: ['*.csv'], exclude: ['*'] })).structured;
    expect(none.verdict.reasons.map((r) => r.code)).toEqual(['no_pairs']);
    const dotted = (await s.compareBatch({ ...args, include: ['s?me.csv'] })).structured;
    expect(dotted.totals.pairs).toBe(0);
  });

  it('pairs NFC-different spellings of one name', async () => {
    const dir = path.join(work, 'nfc');
    write(path.join(dir, 'b'), 'Café.csv', 'id,v\nK1,1\n');
    write(path.join(dir, 'c'), 'Café.csv', 'id,v\nK1,1\n');
    const { structured } = await session([dir]).compareBatch({ comparison_folder: path.join(dir, 'c'), reference_folder: path.join(dir, 'b'), setup: template });
    expect(structured.totals.pairs).toBe(1);
    expect(structured.lines[0]).toMatchObject({ kind: 'pair', name: 'Café.csv', result: 'same' });
  });
});

describe('batches that pair nothing', () => {
  it('is not the same when no file is paired (D2)', async () => {
    const dir = path.join(work, 'empty');
    write(path.join(dir, 'c'), 'note.md', 'x');
    write(path.join(dir, 'r'), 'note.md', 'x');
    const { structured, text } = await session([dir]).compareBatch({ comparison_folder: path.join(dir, 'c'), reference_folder: path.join(dir, 'r'), setup: template });
    expect(structured.verdict).toEqual(expected.empty.neitherSide.verdict);
    expect(structured.totals).toEqual(expected.empty.neitherSide.totals);
    expect(structured.lines).toEqual(expected.empty.neitherSide.lines);
    expect(text.startsWith('Batch verdict: different.')).toBe(true);
  });

  it('lists a file with no partner when nothing is paired', async () => {
    const dir = path.join(work, 'one');
    write(path.join(dir, 'c'), 'lonely.csv', 'id,v\nK1,1\n');
    mkdirSync(path.join(dir, 'r'), { recursive: true });
    const { structured } = await session([dir]).compareBatch({ comparison_folder: path.join(dir, 'c'), reference_folder: path.join(dir, 'r'), setup: template });
    expect(structured.verdict).toEqual(expected.empty.oneFile.verdict);
    expect(structured.lines).toMatchObject(expected.empty.oneFile.lines);
  });
});

describe('errors', () => {
  const args = { comparison_folder: 'candidate', reference_folder: 'baseline' };
  const mention = async (call: () => unknown, key: string) => {
    const message = await toolErrorOf(call);
    for (const word of expected.errors[key].mustMention) expect(message.toLowerCase(), key).toContain(word.toLowerCase());
  };

  it('refuses a template that names a file, on either side', async () => {
    await mention(() => session().compareBatch({ ...args, setup: { ...template, comparison: { file: 'clean.csv' } } }), 'templateNamesAFile');
    await mention(() => session().compareBatch({ ...args, setup: { ...template, reference: { file: 'clean.csv' } } }), 'templateNamesAFile');
    await mention(() => session().compareBatch({ ...args, setup_file: path.join(differentialFolder, expected.withFileTemplateFile) }), 'templateNamesAFile');
  });

  it('refuses a Pramaan web app setup file', async () => {
    const dir = path.join(work, 'pramaan-setup');
    write(dir, 'a.csv', 'id,v\nK1,1\n');
    write(dir, 'b.csv', 'id,v\nK1,1\n');
    const s = session([dir]);
    const saved = s.saveSetup({ setup: { comparison: { file: path.join(dir, 'a.csv') }, reference: { file: path.join(dir, 'b.csv') }, keyPairs: ['id'] } });
    expect(saved.structured.format).toBe('pramaan-setup');
    await mention(() => s.compareBatch({ comparison_folder: dir, reference_folder: dir, setup_file: saved.structured.path }), 'pramaanSetupFile');
  });

  it('needs exactly one of setup_file and setup, and a key', async () => {
    await mention(() => session().compareBatch(args), 'neitherSetupNorFile');
    await mention(() => session().compareBatch({ ...args, setup: template, setup_file: path.join(differentialFolder, expected.templateFile) }), 'neitherSetupNorFile');
    await mention(() => session().compareBatch({ ...args, setup: { ...template, keyPairs: [] } }), 'noKeyPairs');
  });

  it('refuses a folder that is a file, a missing folder and a folder outside the allowed folders', async () => {
    await mention(() => session().compareBatch({ ...args, comparison_folder: 'candidate/clean.csv', setup: template }), 'folderIsAFile');
    await mention(() => session().compareBatch({ ...args, reference_folder: 'nowhere', setup: template }), 'folderIsAFile');
    await mention(() => session().compareBatch({ ...args, reference_folder: path.join(root, 'tests'), setup: template }), 'outsideAllowedFolders');
    await mention(() => session().compareBatch({ ...args, comparison_folder: '..', setup: template }), 'outsideAllowedFolders');
  });

  it('refuses everything when no folder is allowed', async () => {
    await mention(() => session([]).compareBatch({ ...args, setup: template }), 'noAllowedFolder');
  });

  it('never leaves a run behind when the call is refused', async () => {
    const s = session();
    await toolErrorOf(() => s.compareBatch({ ...args, setup: { ...template, keyPairs: [] } }));
    expect(s.store.size).toBe(0);
  });
});

describe('the run store (SPEC §9.4)', () => {
  const e = expected.runStore;
  const dir = path.join(work, 'store');
  const name = (i: number) => `p${String(i).padStart(2, '0')}.csv`;
  for (let i = 1; i <= e.pairs; i++) {
    write(path.join(dir, 'b'), name(i), 'id,v\nK1,1\nK2,2\n');
    write(path.join(dir, 'c'), name(i), `id,v\nK1,1\nK2,${i % e.differentEvery === 0 ? 3 : 2}\n`);
  }
  const args: CompareBatchArgs = { comparison_folder: path.join(dir, 'c'), reference_folder: path.join(dir, 'b'), setup: template };

  it('drops the oldest runs and keeps every line', async () => {
    const s = session([dir], { maxRuns: e.maxRuns, maxResultChars: 100_000 });
    const { structured } = await s.compareBatch(args);
    const pairs = structured.lines.filter((l) => l.kind === 'pair') as Extract<BatchLineOut, { kind: 'pair' }>[];
    expect(pairs).toHaveLength(e.pairs);
    expect(structured.totals).toMatchObject({ pairs: e.pairs, different: e.differentTotal, same: e.sameTotal });
    expect(structured.runs_not_kept).toBe(e.runsNotKept);
    expect(s.store.size).toBe(e.maxRuns);
    for (const line of pairs) {
      const index = Number(line.name.slice(1, 3));
      expect(line.run_id, line.name).toMatch(/^run_[0-9a-f]{10}$/);
      expect(line.run_kept, line.name).toBe(index >= e.keptFrom);
    }
    expect(new Set(pairs.map((l) => l.run_id)).size).toBe(e.pairs);
  });

  it('answers get_results and export_results on a dropped run with the instruction to run the pair again, and on a kept run with its results', async () => {
    const s = session([dir], { maxRuns: e.maxRuns, maxResultChars: 100_000 });
    const { structured } = await s.compareBatch(args);
    const pairs = structured.lines.filter((l) => l.kind === 'pair') as Extract<BatchLineOut, { kind: 'pair' }>[];
    const dropped = pairs.find((l) => l.name === name(1))!;
    const kept = pairs.find((l) => l.name === name(e.pairs))!;
    const message = await toolErrorOf(() => s.results({ run_id: dropped.run_id! }));
    expect(message).toBe(BATCH_RUN_DROPPED_MESSAGE);
    for (const word of expected.errors.runDropped.mustMention) expect(message).toContain(word);
    expect(await toolErrorOf(() => s.exportResults({ run_id: dropped.run_id!, format: 'json' }))).toBe(BATCH_RUN_DROPPED_MESSAGE);
    expect(s.results({ run_id: kept.run_id! }).structured.total).toBe(2);
    // An id the server never made is still an unknown run, not a dropped one.
    expect(await toolErrorOf(() => s.results({ run_id: 'run_0000000000' }))).toContain('unknown or has expired');
  });

  it('shows in its text which runs were dropped', async () => {
    const s = session([dir], { maxRuns: e.maxRuns, maxResultChars: 100_000 });
    const { text, structured } = await s.compareBatch(args);
    expect(text).toContain(`${e.runsNotKept} runs were dropped from the run store`);
    expect(text).toContain(`${(structured.lines.find((l) => l.kind === 'pair' && l.name === name(1)) as { run_id: string }).run_id} (dropped)`);
    expect(structured.next_step).toContain('run those pairs again');
  });

  it('stores the runs of a batch like compare does: older runs make room for them', async () => {
    const s = session([dir], { maxRuns: e.maxRuns, maxResultChars: 100_000 });
    const before = (await s.compare({ setup: { comparison: { file: path.join(dir, 'c', name(1)) }, reference: { file: path.join(dir, 'b', name(1)) }, keyPairs: ['id'] } })).structured.run_id!;
    await s.compareBatch(args);
    expect(await toolErrorOf(() => s.results({ run_id: before }))).toContain('unknown or has expired');
  });
});

describe('the budget and paging (SPEC §8.1 to §8.3)', () => {
  const e = expected.paging;
  const dir = path.join(work, 'paging');
  const long = 'x'.repeat(60);
  const name = (i: number) => `pair-${String(i).padStart(2, '0')}-${long}.csv`;
  for (let i = 1; i <= e.pairs; i++) {
    write(path.join(dir, 'b'), name(i), 'id,v\nK1,1\nK2,2\n');
    write(path.join(dir, 'c'), name(i), `id,v\nK1,1\nK2,${i % e.differentEvery === 0 ? 3 : 2}\n`);
  }
  const args: CompareBatchArgs = { comparison_folder: path.join(dir, 'c'), reference_folder: path.join(dir, 'b'), setup: template };
  const order = [
    ...Array.from({ length: e.pairs }, (_, k) => k + 1).filter((i) => i % e.differentEvery === 0),
    ...Array.from({ length: e.pairs }, (_, k) => k + 1).filter((i) => i % e.differentEvery !== 0),
  ].map(name);

  it.each(e.budgets as number[])('every page is within %i characters, and following next_cursor gives every line once, in order', async (budget) => {
    const s = session([dir], { maxResultChars: budget });
    const first = await s.compareBatch(args);
    const storeSize = s.store.size;
    const pages = [first];
    while (pages[pages.length - 1]!.structured.next_cursor !== null) {
      pages.push(await s.compareBatch({ ...args, cursor: pages[pages.length - 1]!.structured.next_cursor! }));
      expect(pages.length).toBeLessThan(200);
    }
    for (const page of pages) {
      expect(sizeOf(page.output), `a page of ${page.structured.returned} lines`).toBeLessThanOrEqual(budget);
      expect(page.structured.verdict).toEqual(first.structured.verdict);
      expect(page.structured.totals).toEqual(first.structured.totals);
      expect(page.structured.total).toBe(e.pairs);
      expect(page.structured.returned).toBe(page.structured.lines.length);
      expect(page.structured.budget_limited).toBe(page.structured.next_cursor !== null);
      expect(compareBatchOutputFull.safeParse(page.structured).success).toBe(true);
    }
    const names = pages.flatMap((page) => page.structured.lines.map((l) => (l.kind === 'pair' ? l.name : l.file)));
    expect(names).toEqual(order);
    expect(pages.reduce((n, page) => n + page.structured.returned, 0)).toBe(e.pairs);
    expect(s.store.size, 'paging runs nothing').toBe(storeSize);
    if (budget === 4000) expect(pages.length).toBeGreaterThan(5);
    if (budget === 100000) expect(pages).toHaveLength(1);
  });

  it('refuses a cursor of another call, a cursor that is not one, and a batch that is gone', async () => {
    const s = session([dir], { maxResultChars: 4000 });
    const cursor = (await s.compareBatch(args)).structured.next_cursor!;
    expect(await toolErrorOf(() => s.compareBatch({ ...args, cursor: 'nonsense' }))).toContain('not valid');
    expect(await toolErrorOf(() => s.compareBatch({ ...args, include: ['*.csv'], cursor }))).toContain('does not belong');
    expect(await toolErrorOf(() => s.compareBatch({ ...args, match: 'same_stem', cursor }))).toContain('does not belong');
    expect(await toolErrorOf(() => session([dir], { maxResultChars: 4000 }).compareBatch({ ...args, cursor }))).toContain('no longer in memory');
  });

  it('gives every line in one result when told not to page (the command line)', async () => {
    const out = (await session([dir], { maxResultChars: 4000 }).compareBatch(args, { unpaged: true })).structured;
    expect(out.returned).toBe(e.pairs);
    expect(out.next_cursor).toBeNull();
  });
});

describe('cancellation (SPEC §10)', () => {
  const e = expected.cancellation;
  it('stops the batch and stores nothing', async () => {
    const dir = path.join(work, 'cancel');
    for (let i = 1; i <= e.pairs; i++) {
      write(path.join(dir, 'b'), `p${i}.csv`, 'id,v\nK1,1\n');
      write(path.join(dir, 'c'), `p${i}.csv`, 'id,v\nK1,1\n');
    }
    const s = session([dir]);
    const controller = new AbortController();
    const seen: number[] = [];
    await expect(
      s.compareBatch(
        { comparison_folder: path.join(dir, 'c'), reference_folder: path.join(dir, 'b'), setup: template },
        {
          signal: controller.signal,
          progress: (done) => {
            seen.push(done);
            if (done === e.abortAfterProgress) controller.abort();
          },
        },
      ),
    ).rejects.toThrow();
    expect(seen).toEqual([1, 2]);
    expect(s.store.size).toBe(0);
    expect(s.batches.size).toBe(0);
  });
});
