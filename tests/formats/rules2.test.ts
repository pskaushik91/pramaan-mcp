/**
 * The rules resource and the README cover each new format (SPEC §18.4 Phase 8 criterion 7). Expectations:
 * tests/expected/formats/release2/rules2.json. Every statement of the resource still cites its section (tests/results/rules.test.ts).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RULES_TEXT } from '../../src/rules';
import { root } from '../support/tools';

const spec = JSON.parse(readFileSync(path.join(root, 'tests/expected/formats/release2/rules2.json'), 'utf8'));
const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
const body = RULES_TEXT.split(/^## /m).find((part) => part.toLowerCase().startsWith((spec.section as string).toLowerCase()))!;

describe('pramaan://rules says how each new format is read', () => {
  it('has the section', () => expect(body).toBeDefined());

  it.each(Object.entries(spec.rulesPhrases as Record<string, string[]>))('%s', (_format, phrases) => {
    for (const phrase of phrases) expect(body, phrase).toContain(phrase);
  });

  it('puts the statements of one format in lines that all cite a section of SPEC', () => {
    for (const line of body.split('\n').filter((l) => l.startsWith('- ') && /XML|YAML|Parquet|fixed-width/.test(l))) expect(line, line.slice(0, 60)).toMatch(/SPEC §6\.\d/);
  });
});

describe('the README covers each new format', () => {
  it.each(spec.readmePhrases as string[])('%s', (phrase) => expect(readme).toContain(phrase));
});
