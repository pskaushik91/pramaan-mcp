/** The package version, put in by the build (scripts/build.mjs); a development run reports `0.0.0-dev`. */
declare const __PRAMAAN_MCP_VERSION__: string | undefined;

export const VERSION: string = typeof __PRAMAAN_MCP_VERSION__ === 'string' ? __PRAMAAN_MCP_VERSION__ : '0.0.0-dev';

/**
 * The Pramaan commit (short hash) the comparison rules come from: the pinned submodule `vendor/pramaan` (SPEC §7.9). A test
 * compares it with the commit the repository records, so moving the submodule without updating it fails.
 */
export const ENGINE_COMMIT = 'af37c9f';
