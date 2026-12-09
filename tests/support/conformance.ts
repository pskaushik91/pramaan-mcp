/**
 * Pramaan's scenario expectations (vendor/pramaan/test-data/expected/), compared with runs that go through this
 * server's own path (src/run.ts). The comparison itself reuses Pramaan's projections and failure checks from
 * tests/engine/harness.ts and tests/engine/expect-run.ts; only the run is ours (SPEC §13, Engine conformance).
 */
import path from 'node:path';
import { expect } from 'vitest';
import { expectFailures, expectedFiles } from '../../vendor/pramaan/tests/engine/expect-run';
import {
  TEST_DATA,
  expectedResultsShape,
  findRunExpectation,
  loadSetup,
  resultsShape,
  summaryShape,
} from '../../vendor/pramaan/tests/engine/harness';
import type { RunExpectation } from '../../vendor/pramaan/scripts/test-data/expected-schema';
import { setupOfFile } from '../../vendor/pramaan/src/setup/setup-file';
import { runSetup, type RunRoute, type ServerRun } from '../../src/run';

export { expectFailures, expectedFiles, TEST_DATA };

export const allRuns = expectedFiles.flatMap((file) => file.runs.map((run) => ({ id: file.id, name: run.run, run })));

/** A Pramaan run as the server does it: Setup from the setup file, files read from `test-data/`, the chosen route. */
export function serverRun(run: string, route: RunRoute): ServerRun {
  return runSetup(setupOfFile(loadSetup(run)), TEST_DATA, route);
}

/** Compares one expected run with the server's run. `sameResultsAs` follows its chain, by display text (C18). */
export function expectServerRun(route: RunRoute, expectation: RunExpectation, run = expectation.run, mode: 'typed' | 'display' = 'typed'): void {
  if (expectation.scope === 'sameResultsAs') {
    expectServerRun(route, findRunExpectation(expectation.sameResultsAs, expectedFiles), run, 'display');
    return;
  }
  const outcome = serverRun(run, route);
  if (expectation.scope === 'blocked') {
    expect(outcome.ok, `run ${run} should be blocked`).toBe(false);
    if (!outcome.ok) expectFailures(outcome.failures, expectation.validation);
    return;
  }
  expect(outcome.ok, `run ${run} should not be blocked: ${outcome.ok ? '' : outcome.failures.map((f) => f.message).join(' | ')}`).toBe(true);
  if (!outcome.ok) return;
  if (expectation.scope === 'summary') {
    expect(summaryShape(outcome.results), 'summary').toEqual(expectation.summary);
    return;
  }
  const actual = resultsShape(outcome.setup, outcome.results, mode);
  const expected = expectedResultsShape(expectation, mode);
  expect(actual.prepared.comparison, 'prepared Comparison side').toEqual(expected.prepared.comparison);
  expect(actual.prepared.reference, 'prepared Reference side').toEqual(expected.prepared.reference);
  expect(actual.dataIssues, 'data issues').toEqual(expected.dataIssues);
  expect(actual.duplicates, 'duplicates').toEqual(expected.duplicates);
  expect(actual.grid, 'grid').toEqual(expected.grid);
  expect(actual.exceptions, 'exceptions').toEqual(expected.exceptions);
  expect(actual.summary, 'summary').toEqual(expected.summary);
}

export const testDataFolder = path.resolve(TEST_DATA);
