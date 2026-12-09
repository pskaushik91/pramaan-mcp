import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/**
 * Pramaan import rule (SPEC §2.2). Only these modules of `vendor/pramaan` may be imported by `src/`; every other path
 * under it is forbidden. Written as one regular expression so that a path under an allowed folder is not allowed by
 * accident (`src/engine` is allowed only through its index, `src/export/` as a whole, the rest file by file).
 */
const SRC_ALLOWED = [
  '/src/engine(/index(\\.ts)?)?$',
  '/src/setup/setup-file(\\.ts)?$',
  '/src/export(/|$)',
  '/src/ui/state/(labels|results|messages)(\\.ts)?$',
  '/src/folder/classify(\\.ts)?$',
];
/** Tests may also use Pramaan's own test helpers and the scenario data schemas (SPEC §13: expect-run.ts, read-export.ts). */
const TEST_ALLOWED = [...SRC_ALLOWED, '/tests/engine/[^/]+$', '/tests/export/read-export(\\.ts)?$', '/scripts/test-data/[^/]+$'];

const vendorPattern = (allowed) => ({
  regex: `vendor/pramaan(?!${allowed.join('|')})`,
  message: 'Only the modules of SPEC §2.2 may be imported from vendor/pramaan. Pramaan MCP adds no comparison logic, and nothing under vendor/ is patched.',
});

/** Network modules (SPEC §11.3): the server makes no network requests. */
const NETWORK_MODULES = ['http', 'https', 'http2', 'net', 'tls', 'dgram', 'dns', 'dns/promises'];
const networkPaths = NETWORK_MODULES.flatMap((name) => [name, `node:${name}`]).map((name) => ({
  name,
  message: 'The server makes no network requests (SPEC §11.3): no network modules in src/.',
}));
const NETWORK_GLOBALS = ['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource'];
const NETWORK_REQUIRE = `^(node:)?(${NETWORK_MODULES.map((name) => name.replace('/', '\\/')).join('|')})$`;

/** Syntax the server never uses (SPEC §11.3). */
const NETWORK_SYNTAX = [
  {
    selector: `MemberExpression[object.name='globalThis'][property.name=/^(${NETWORK_GLOBALS.join('|')})$/]`,
    message: 'The server makes no network requests (SPEC §11.3).',
  },
  {
    selector: `ImportExpression[source.value=/^(node:)?(${NETWORK_MODULES.map((name) => name.replace('/', '\\/')).join('|')})$/]`,
    message: 'The server makes no network requests (SPEC §11.3): no network modules in src/.',
  },
  {
    selector: 'ImportExpression[source.value=/vendor\\/pramaan/]',
    message: 'Import vendor/pramaan modules statically, so the allowed list of SPEC §2.2 can be checked.',
  },
  {
    selector: "ImportExpression:not([source.type='Literal'])",
    message: 'Dynamic import needs a literal module name, so the Pramaan and network rules can be checked.',
  },
  {
    selector: `CallExpression[callee.name='require'][arguments.0.value=/${NETWORK_REQUIRE}/]`,
    message: 'The server makes no network requests (SPEC §11.3): no network modules in src/.',
  },
];
const networkGlobals = NETWORK_GLOBALS.map((name) => ({ name, message: 'The server makes no network requests (SPEC §11.3).' }));

/**
 * Readers (SPEC §6.1 rule 3, Pramaan's technical rules): dates are never read with JS `Date`, `Date.parse`, `toLocaleString`
 * or `Intl`, which depend on the machine's time zone and locale; a reader's output must be identical on every run and system.
 */
const READER_MESSAGE = 'Readers never use Date, Date.parse, toLocaleString or Intl (SPEC §6.1 rule 3): their output must not depend on the time zone or locale.';
const READER_GLOBALS = ['Date', 'Intl'].map((name) => ({ name, message: READER_MESSAGE }));
const READER_SYNTAX = [
  { selector: "MemberExpression[object.name='globalThis'][property.name=/^(Date|Intl)$/]", message: READER_MESSAGE },
  { selector: "CallExpression[callee.property.name=/^toLocale/]", message: READER_MESSAGE },
];

export default defineConfig([
  globalIgnores(['node_modules/', 'dist/', 'vendor/', 'coverage/', '.venv/']),
  tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: networkPaths, patterns: [vendorPattern(SRC_ALLOWED)] }],
      'no-restricted-globals': ['error', ...networkGlobals],
      'no-restricted-syntax': ['error', ...NETWORK_SYNTAX],
    },
  },
  {
    // `no-restricted-*` options replace, not merge, so the network rules are repeated beside the reader rules.
    files: ['src/readers/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', ...networkGlobals, ...READER_GLOBALS],
      'no-restricted-syntax': ['error', ...NETWORK_SYNTAX, ...READER_SYNTAX],
    },
  },
  {
    files: ['tests/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [vendorPattern(TEST_ALLOWED)] }],
      // Tests read hand-written expectation files (tests/expected/**) whose shapes are checked by the assertions, not by types.
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
]);
