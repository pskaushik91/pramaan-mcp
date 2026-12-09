// Builds the .mcpb bundle for Claude Desktop (SPEC §14.3): stages mcpb/manifest.json, the icon, the built server
// (dist/cli.js as server/cli.js), LICENSE and THIRD_PARTY_LICENSES in a folder, validates the manifest and packs it
// with `mcpb pack` (@anthropic-ai/mcpb, installed from tools/validators/package-lock.json: `npm ci --prefix tools/validators`).
// Usage: node scripts/make-mcpb.mjs [output folder]   (default: dist/mcpb, file pramaan-mcp.mcpb)
// Run `npm run build` first: the bundle holds dist/cli.js as it is.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFolder = path.resolve(process.argv[2] ?? path.join(root, 'dist', 'mcpb'));
const mcpbCli = path.join(root, 'tools/validators/node_modules/@anthropic-ai/mcpb/dist/cli/cli.js');
if (!existsSync(mcpbCli)) {
  console.error('make-mcpb: @anthropic-ai/mcpb is not installed. Run: npm ci --prefix tools/validators');
  process.exit(1);
}
for (const file of ['dist/cli.js', 'THIRD_PARTY_LICENSES']) {
  if (!existsSync(path.join(root, file))) {
    console.error(`make-mcpb: ${file} does not exist. Run: npm run build`);
    process.exit(1);
  }
}

const stage = mkdtempSync(path.join(tmpdir(), 'pramaan-mcpb-'));
try {
  mkdirSync(path.join(stage, 'server'));
  copyFileSync(path.join(root, 'mcpb/manifest.json'), path.join(stage, 'manifest.json'));
  copyFileSync(path.join(root, 'assets/icon-512.png'), path.join(stage, 'icon.png'));
  copyFileSync(path.join(root, 'dist/cli.js'), path.join(stage, 'server/cli.js'));
  copyFileSync(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'));
  copyFileSync(path.join(root, 'THIRD_PARTY_LICENSES'), path.join(stage, 'THIRD_PARTY_LICENSES'));
  mkdirSync(outFolder, { recursive: true });
  const output = path.join(outFolder, 'pramaan-mcp.mcpb');
  rmSync(output, { force: true });
  const mcpb = (...args) => execFileSync(process.execPath, [mcpbCli, ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
  mcpb('validate', path.join(stage, 'manifest.json'));
  mcpb('pack', stage, output);
  console.log(`make-mcpb: ${output} (${statSync(output).size} bytes)`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
