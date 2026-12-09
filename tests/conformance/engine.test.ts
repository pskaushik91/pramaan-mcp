/**
 * Engine conformance (SPEC §13): every Pramaan run goes through the server's own path (src/run.ts, the engine's
 * `startRun` and `finishRun`) and is compared with Pramaan's `test-data/expected/`. Expected results are never
 * changed to make a test pass.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { allRuns, expectFailures, expectServerRun, expectedFiles, serverRun } from '../support/conformance';

const expected = JSON.parse(readFileSync(new URL('../expected/conformance.json', import.meta.url), 'utf8'));

describe.each(allRuns)('$id run $name', ({ run }) => {
  it(`gives the expected ${run.scope === 'sameResultsAs' ? `results of ${run.sameResultsAs}` : `${run.scope} results`}`, () => {
    expectServerRun('start-run', run);
  });
});

const validations = expectedFiles.flatMap((file) =>
  (file.assertions ?? []).flatMap((assertion) => (assertion.type === 'validation' ? [{ id: file.id, ...assertion }] : [])),
);

describe('validation assertions (Pramaan SPEC §4.8)', () => {
  it('cover the six runs counted', () => {
    expect(validations.map((v) => v.run).sort()).toEqual(expected.validationAssertionRuns);
  });
  it.each(validations.map((v) => [v.id, v.run, v] as const))('%s run %s: blocked with exactly the expected failures', (_, run, assertion) => {
    const outcome = serverRun(run, 'start-run');
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expectFailures(outcome.failures, assertion.failures);
  });
});

const popups = expectedFiles.flatMap((file) =>
  (file.assertions ?? []).flatMap((assertion) => (assertion.type === 'duplicatePopup' ? [{ id: file.id, ...assertion }] : [])),
);

describe('duplicate pop-up counts (Pramaan SPEC §6.5)', () => {
  it('cover the three assertions counted', () => {
    expect(popups).toHaveLength(expected.duplicatePopupAssertions);
  });
  it.each(popups.map((p) => [p.id, p.run, p] as const))('%s run %s', (_, run, popup) => {
    const outcome = serverRun(run, 'start-run');
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    if (popup.text === null) {
      expect(outcome.duplicateCounts.total).toBe(0);
    } else {
      const [, total, comparison, reference] = /There are (\d+) duplicate keys \(.+?: (\d+), .+?: (\d+)\)/.exec(popup.text)!;
      expect(outcome.duplicateCounts).toEqual({ total: Number(total), comparison: Number(comparison), reference: Number(reference) });
    }
  });
});
