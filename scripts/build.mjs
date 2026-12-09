// The bundled build (SPEC §14.1): one file, dist/cli.js, with every runtime library inside it, so the published
// package has no dependencies. Also rewrites THIRD_PARTY_LICENSES from the packages that were bundled.
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

mkdirSync(path.join(root, 'dist'), { recursive: true });
const result = await build({
  entryPoints: [path.join(root, 'src/cli.ts')],
  outfile: path.join(root, 'dist/cli.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
  define: { __PRAMAAN_MCP_VERSION__: JSON.stringify(pkg.version) },
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);",
  },
});
chmodSync(path.join(root, 'dist/cli.js'), 0o755);

// Licence texts of every package that went into the bundle.
const bundled = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  const match = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input.replaceAll('\\', '/'));
  if (!match) continue;
  const dir = path.join(root, input.slice(0, input.replaceAll('\\', '/').indexOf(match[0]) + match[0].length));
  bundled.set(match[1], dir);
}
const sections = [];
for (const name of [...bundled.keys()].sort()) {
  const dir = bundled.get(name);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const licenceFile = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'LICENCE', 'License'].map((file) => path.join(dir, file)).find(existsSync);
  const text = licenceFile ? readFileSync(licenceFile, 'utf8').trim() : `(no licence file in the package; its package.json says ${manifest.license})`;
  sections.push(`${name} ${manifest.version} (${manifest.license})\n${'-'.repeat(40)}\n${text}`);
}
writeFileSync(
  path.join(root, 'THIRD_PARTY_LICENSES'),
  `Pramaan MCP bundles the libraries below. Their licence texts follow.\n\n${sections.join('\n\n\n')}\n`,
);
console.log(`build: dist/cli.js (${bundled.size} bundled packages)`);
