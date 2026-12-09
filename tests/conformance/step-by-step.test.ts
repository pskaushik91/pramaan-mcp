/**
 * Step-by-step path (SPEC §2.2, §13; Phase 0 criterion 3): every Pramaan scenario run through `startRun` and through
 * Pramaan's reader followed by `validateSetup`, `prepare`, `duplicateCounts` and `finishRun` gives identical results.
 * It also meets Pramaan's expectation, so the two routes cannot drift together.
 */
import { describe, expect, it } from 'vitest';
import { allRuns, expectServerRun, serverRun } from '../support/conformance';

describe.each(allRuns)('$id run $name', ({ name, run }) => {
  it('gives identical results through startRun and through the step-by-step path', () => {
    const viaStartRun = serverRun(name, 'start-run');
    const viaSteps = serverRun(name, 'step-by-step');
    expect(viaSteps.ok).toBe(viaStartRun.ok);
    expect(viaSteps).toEqual(viaStartRun);
  });
  it('meets Pramaan\'s expectation through the step-by-step path', () => {
    expectServerRun('step-by-step', run);
  });
});
