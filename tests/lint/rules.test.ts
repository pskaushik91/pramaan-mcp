/**
 * The ESLint rules of SPEC §2.2 (only the listed Pramaan modules may be imported) and §11.3 (no network in `src/`):
 * Phase 0 criterion 4 requires a test that proves the rule fires. Cases are in tests/expected/lint.json.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
interface Case {
  file?: string;
  specifier?: string;
  name?: string;
  code?: string;
  rule: string | null;
}
const cases = JSON.parse(readFileSync(path.join(root, 'tests/expected/lint.json'), 'utf8')) as {
  vendorImports: (Case & { file: string; specifier: string })[];
  vendorImportForms: (Case & { name: string; code: string })[];
  networkImports: { file: string; forbidden: string[]; allowed: string[] };
  networkCode: (Case & { name: string; code: string })[];
  testsMayUseNetworkModules: Case & { file: string; code: string };
  readerDateRule: { file: string; forbidden: (Case & { name: string; code: string })[]; allowed: (Case & { name: string; code: string })[]; notAppliedOutsideReaders: (Case & { name: string; file: string; code: string })[] };
};
const eslint = new ESLint({ cwd: root });

async function rulesFor(code: string, file: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  const fatal = result!.messages.filter((message) => message.fatal);
  expect(fatal, 'the probe parses').toEqual([]);
  return [...new Set(result!.messages.map((message) => message.ruleId ?? 'parse'))];
}

function expectRule(found: string[], rule: string | null): void {
  if (rule === null) expect(found).toEqual([]);
  else expect(found).toContain(rule);
}

describe('Pramaan import rule (SPEC §2.2)', () => {
  it.each(cases.vendorImports)('$file imports $specifier: $rule', async ({ file, specifier, rule }) => {
    const code = `import * as probe from '${specifier}';\nexport { probe };\n`;
    expectRule(await rulesFor(code, file), rule);
  });

  it.each(cases.vendorImportForms)('$name', async ({ code, rule }) => {
    expectRule(await rulesFor(`${code}\n`, 'src/probe.ts'), rule);
  });
});

describe('network rule (SPEC §11.3)', () => {
  const { file, forbidden, allowed } = cases.networkImports;
  it.each(forbidden)('src/ may not import %s', async (specifier) => {
    expectRule(await rulesFor(`import * as probe from '${specifier}';\nexport { probe };\n`, file), 'no-restricted-imports');
  });
  it.each(allowed)('src/ may import %s', async (specifier) => {
    expectRule(await rulesFor(`import * as probe from '${specifier}';\nexport { probe };\n`, file), null);
  });
  it.each(cases.networkCode)('$name', async ({ code, rule }) => {
    expectRule(await rulesFor(`${code}\n`, 'src/probe.ts'), rule);
  });
  it('does not apply to tests/', async () => {
    const { file: testFile, code, rule } = cases.testsMayUseNetworkModules;
    expectRule(await rulesFor(`${code}\n`, testFile), rule);
  });
});

describe('reader rule (SPEC §6.1 rule 3): readers never use Date, Date.parse, toLocaleString or Intl', () => {
  const { file, forbidden, allowed, notAppliedOutsideReaders } = cases.readerDateRule;
  it.each(forbidden)('src/readers/ may not use: $name', async ({ code, rule }) => {
    expectRule(await rulesFor(`${code}\n`, file), rule);
  });
  it.each(allowed)('src/readers/ may use: $name', async ({ code, rule }) => {
    expectRule(await rulesFor(`${code}\n`, file), rule);
  });
  it.each(notAppliedOutsideReaders)('$name', async ({ file: other, code, rule }) => {
    expectRule(await rulesFor(`${code}\n`, other), rule);
  });
  it('the network rule still applies inside src/readers/', async () => {
    expectRule(await rulesFor(`export const get = () => fetch('https://example.com');\n`, file), 'no-restricted-globals');
    expectRule(await rulesFor(`export const get = () => globalThis.fetch('https://example.com');\n`, file), 'no-restricted-syntax');
  });
});
