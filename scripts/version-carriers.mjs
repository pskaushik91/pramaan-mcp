// Every place that carries the package version (SPEC §14.8): a release pull request raises them all together, the
// version-sync test and the release workflow compare them. Each carrier is { file, label, read(text) → version | undefined }.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const json = (pointer) => (text) => {
  let value = JSON.parse(text);
  for (const part of pointer) value = value?.[part];
  return typeof value === 'string' ? value : undefined;
};
const pinned = (text) => {
  const arg = JSON.parse(text)?.mcpServers?.pramaan?.args?.[1];
  return typeof arg === 'string' && arg.startsWith('pramaan-mcp@') ? arg.slice('pramaan-mcp@'.length) : undefined;
};
const dockerfile = (text) => /^ARG PRAMAAN_MCP_VERSION=(\S+)\s*$/m.exec(text)?.[1];

export const CARRIERS = [
  { file: 'package.json', label: 'version', read: json(['version']) },
  { file: 'server.json', label: 'version', read: json(['version']) },
  { file: 'server.json', label: 'packages[0].version', read: json(['packages', 0, 'version']) },
  { file: 'mcpb/manifest.json', label: 'version', read: json(['version']) },
  { file: 'plugin/.claude-plugin/plugin.json', label: 'version', read: json(['version']) },
  { file: 'plugin/.mcp.json', label: 'the pramaan-mcp@<version> argument', read: pinned },
  { file: 'Dockerfile', label: 'ARG PRAMAAN_MCP_VERSION', read: dockerfile },
];

/** @returns {{ file: string, label: string, found: string | undefined }[]} what each carrier holds. */
export function readCarriers(root) {
  return CARRIERS.map((carrier) => {
    let found;
    try {
      found = carrier.read(readFileSync(path.join(root, carrier.file), 'utf8'));
    } catch {
      found = undefined;
    }
    return { file: carrier.file, label: carrier.label, found };
  });
}
