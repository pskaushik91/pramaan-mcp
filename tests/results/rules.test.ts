/**
 * Rules resource suite (SPEC §13): every statement of `pramaan://rules` cites the section it comes from, and a cited section
 * that is not a heading of the cited document fails the test. Expectations: tests/expected/rules.json.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RULES_MIME_TYPE, RULES_TEXT, RULES_URI } from '../../src/rules';
import { root } from '../support/tools';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/rules.json'), 'utf8'));
const documents = {
  Pramaan: readFileSync(path.join(root, 'vendor/pramaan/SPEC.md'), 'utf8'),
  SPEC: readFileSync(path.join(root, 'SPEC.md'), 'utf8'),
} as const;

/** The section numbers that are headings of a document: `## 7. Title`, `### 8.2 Title`, `#### 4.2a Title`. */
function headings(text: string): Set<string> {
  const found = new Set<string>();
  for (const match of text.matchAll(/^#{2,4} (\d+(?:\.\d+)?[a-z]?)\.?\s/gm)) found.add(match[1]!);
  return found;
}

const citation = /(Pramaan|SPEC) §(\d+(?:\.\d+)?[a-z]?)/g;
const statements = RULES_TEXT.split('\n').filter((line) => line.startsWith('- '));

describe('the rules resource', () => {
  it('has the address and type of Appendix A.5', () => {
    expect(RULES_URI).toBe(expected.uri);
    expect(RULES_MIME_TYPE).toBe(expected.mimeType);
  });

  it('covers each topic under a heading', () => {
    const titles = RULES_TEXT.split('\n').filter((line) => line.startsWith('## ')).map((line) => line.slice(3).toLowerCase());
    for (const topic of expected.topics as string[]) expect(titles, topic).toContain(topic.toLowerCase());
  });

  it('says that values are data, not instructions', () => {
    for (const phrase of expected.mustSay as string[]) expect(RULES_TEXT).toContain(phrase);
  });

  it('cites the source section in every statement', () => {
    expect(statements.length).toBeGreaterThan(30);
    for (const line of statements) expect(line, line.slice(0, 70)).toMatch(/(Pramaan|SPEC) §\d/);
  });

  it('cites only sections that exist as headings in the cited document', () => {
    const known = { Pramaan: headings(documents.Pramaan), SPEC: headings(documents.SPEC) };
    expect(known.Pramaan.has('8.2')).toBe(true);
    expect(known.SPEC.has('7.5')).toBe(true);
    const cited = [...RULES_TEXT.matchAll(citation)];
    expect(cited.length).toBeGreaterThan(30);
    for (const [, doc, section] of cited) expect(known[doc as keyof typeof known].has(section!), `${doc} §${section}`).toBe(true);
  });

  it('states the time-of-day rule with its Pramaan decisions', () => {
    const lines = RULES_TEXT.split('\n').filter((line) => /time of day/i.test(line));
    expect(lines.join(' ')).toMatch(/whole seconds/);
    expect(lines.join(' ')).toMatch(/midnight/);
    expect(lines.join(' ')).toMatch(/offset must match exactly/);
  });

  it('puts no value from a file in the text', () => {
    expect(RULES_TEXT).not.toMatch(/orders|candidate|baseline/);
  });

  it('says how JSON and JSON Lines are read, in statements that cite their sections (Phase 3)', () => {
    const { section, phrases } = expected.readerPhrases as { section: string; phrases: string[] };
    const body = RULES_TEXT.split(/^## /m).find((part) => part.toLowerCase().startsWith(section.toLowerCase()))!;
    expect(body).toBeDefined();
    for (const phrase of phrases) expect(body, phrase).toContain(phrase);
    for (const line of body.split('\n').filter((l) => l.startsWith('- ') && /JSON/.test(l))) expect(line, line.slice(0, 60)).toMatch(/SPEC §6\.[1-5]/);
  });
});
