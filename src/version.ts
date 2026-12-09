/** The package version, put in by the build (scripts/build.mjs); a development run reports `0.0.0-dev`. */
declare const __PRAMAAN_MCP_VERSION__: string | undefined;

export const VERSION: string = typeof __PRAMAAN_MCP_VERSION__ === 'string' ? __PRAMAAN_MCP_VERSION__ : '0.0.0-dev';
