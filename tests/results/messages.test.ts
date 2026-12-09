/**
 * Messages suite (SPEC §13, Phase 2 criterion 3): what the tools say equals Pramaan's own strings, from Pramaan's
 * `test-data/expected/` assertions: validation failures, the live key check lines, the duplicate pop-up, the row filter
 * lines and the side labels. The tools add nothing to these texts and drop only the pop-up's closing question.
 */
import { rmSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectFailures, expectedFiles } from '../support/conformance';
import { copyScenarioFolder, setupFileOf } from '../support/scenario-folder';
import { session, toolErrorOf } from '../support/session';
import type { ValidationFailure } from '../../vendor/pramaan/src/engine/index';

let work: string;
beforeAll(() => {
  work = copyScenarioFolder();
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

const assertions = expectedFiles.flatMap((file) => (file.assertions ?? []).map((assertion) => ({ id: file.id, ...assertion })));
const ofType = <T extends string>(type: T) => assertions.filter((a): a is Extract<(typeof assertions)[number], { type: T }> => a.type === type);

describe('validation failures (Pramaan §4.8)', () => {
  it.each(ofType('validation').map((a) => [a.id, a.run, a] as const))('%s run %s: check_setup lists exactly the failures, with Pramaan\'s messages', async (_id, run, assertion) => {
    const out = (await session([work]).check({ setup_file: setupFileOf(work, run) })).structured;
    expect(out.ready).toBe(false);
    expectFailures(out.problems as unknown as ValidationFailure[], assertion.failures);
  });

  it.each(ofType('validation').map((a) => [a.id, a.run, a] as const))('%s run %s: compare is a tool error that carries every message', async (_id, run, assertion) => {
    const message = await toolErrorOf(() => session([work]).compare({ setup_file: setupFileOf(work, run) }));
    const out = (await session([work]).check({ setup_file: setupFileOf(work, run) })).structured;
    for (const problem of out.problems) expect(message).toContain(problem.message);
    expect(assertion.failures.length).toBeGreaterThan(0);
    expect(message).toContain('check_setup');
  });
});

describe('the live key check (Pramaan §6.4)', () => {
  it.each(ofType('liveKeyCheck').map((a) => [a.id, a.run, a] as const))('%s run %s: the expected lines are in key_check', async (_id, run, assertion) => {
    const out = (await session([work]).check({ setup_file: setupFileOf(work, run) })).structured;
    for (const line of assertion.lines) expect(out.key_check, line).toContain(line);
  });
});

describe('the duplicate pop-up (Pramaan §6.5)', () => {
  it.each(ofType('duplicatePopup').map((a) => [a.id, a.run, a] as const))('%s run %s', async (_id, run, assertion) => {
    const s = session([work]);
    if (assertion.text === null) {
      const out = (await s.compare({ setup_file: setupFileOf(work, run) })).structured;
      expect(out.duplicates_notice).toBeUndefined();
      return;
    }
    const stopped = (await s.compare({ setup_file: setupFileOf(work, run), on_duplicates: 'stop' })).structured;
    expect(stopped.status).toBe('stopped_for_duplicates');
    expect(stopped.stopped!.text).toBe(assertion.text);
    const proceeded = (await s.compare({ setup_file: setupFileOf(work, run) })).structured;
    expect(`${proceeded.duplicates_notice!.text} Do you want to proceed?`).toBe(assertion.text);
  });
});

describe('the row filter lines (Pramaan §4.2a, F31)', () => {
  it.each(ofType('filterLines').map((a) => [a.id, a.run, a.side, a] as const))('%s run %s, %s side', async (_id, run, side, assertion) => {
    const out = (await session([work]).check({ setup_file: setupFileOf(work, run) })).structured;
    const block = out.row_filters.find((f) => f.side === side);
    expect(block, `a ${side} filters block`).toBeDefined();
    expect(block!.total).toBe(assertion.total);
    expect(block!.lines).toEqual(assertion.lines);
  });
});

describe('the side labels (Pramaan §2, F26)', () => {
  it.each(ofType('sideLabels').map((a) => [a.id, a.run, a] as const))('%s run %s', async (_id, run, assertion) => {
    const out = (await session([work]).check({ setup_file: setupFileOf(work, run) })).structured;
    expect(out.sides).toEqual({ comparison: assertion.comparison, reference: assertion.reference });
  });
});

describe('the Summary lines (Pramaan §9.1)', () => {
  it('the text of compare carries Pramaan\'s Summary labels and counts for a run with duplicates and filters', async () => {
    const { text, structured } = await session([work]).compare({ setup_file: setupFileOf(work, 'RF-08') });
    expect(text).toContain('Summary:');
    for (const label of ['Source rows', 'Rows compared', 'Duplicate keys', 'Duplicate rows', 'Found', 'Data issues']) expect(text).toContain(label);
    expect(text).toContain(`Found ${structured.summary!.found}`);
  });
});
