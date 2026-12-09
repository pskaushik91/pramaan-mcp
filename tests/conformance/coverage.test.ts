/**
 * Which of Pramaan's scenarios the conformance suites cover, and which only the web app's own suites can check.
 * The numbers are in tests/expected/conformance.json and are re-counted when the submodule moves (G3).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allRuns, expectedFiles } from '../support/conformance';

const expected = JSON.parse(readFileSync(new URL('../expected/conformance.json', import.meta.url), 'utf8'));

describe('Pramaan scenarios at the pinned commit', () => {
  it('has 174 expected files and 170 runs', () => {
    expect(expectedFiles).toHaveLength(expected.scenarioFiles);
    expect(allRuns).toHaveLength(expected.runs);
  });

  it('has the expected number of runs of each scope', () => {
    const counts: Record<string, number> = {};
    for (const { run } of allRuns) counts[run.scope] = (counts[run.scope] ?? 0) + 1;
    expect(counts).toEqual(expected.runsByScope);
  });

  it('has exactly the scenarios without a run that were counted', () => {
    expect(expectedFiles.filter((file) => file.runs.length === 0).map((file) => file.id).sort()).toEqual(expected.scenariosWithoutRuns);
  });

  it('puts every scenario without a run under assertions the engine path covers or the web app alone checks', () => {
    const covered = new Set(['validation', 'duplicatePopup', ...expected.webAppOnlyAssertionTypes]);
    for (const file of expectedFiles) {
      for (const assertion of file.assertions ?? []) expect(covered.has(assertion.type), `${file.id}: ${assertion.type}`).toBe(true);
    }
  });
});
