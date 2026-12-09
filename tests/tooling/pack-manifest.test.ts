/**
 * The prepack step rewrites package.json while other processes may be reading it (the first CI run of Phase 1 failed with
 * "Invalid package config" when a protocol test started the server during `npm pack`). The rewrite must never expose a
 * partly written file. Run on a copy, so the repository's own manifest is untouched.
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');

describe('scripts/pack-manifest.mjs', () => {
  it('strips devDependencies for the pack and restores the manifest afterwards, byte for byte', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-manifest-'));
    try {
      mkdirSync(path.join(dir, 'scripts'));
      copyFileSync(path.join(root, 'scripts/pack-manifest.mjs'), path.join(dir, 'scripts/pack-manifest.mjs'));
      const original = readFileSync(path.join(root, 'package.json'), 'utf8');
      writeFileSync(path.join(dir, 'package.json'), original);
      const run = (mode: string) => spawnSync(process.execPath, [path.join(dir, 'scripts/pack-manifest.mjs'), mode], { encoding: 'utf8' });
      expect(run('prepack').status).toBe(0);
      const stripped = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
      expect(stripped.devDependencies).toBeUndefined();
      expect(stripped.name).toBe('pramaan-mcp');
      expect(run('postpack').status).toBe(0);
      expect(readFileSync(path.join(dir, 'package.json'), 'utf8')).toBe(original);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('never lets a reader see a half-written package.json while it is rewritten', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pramaan-mcp-manifest-race-'));
    try {
      mkdirSync(path.join(dir, 'scripts'));
      copyFileSync(path.join(root, 'scripts/pack-manifest.mjs'), path.join(dir, 'scripts/pack-manifest.mjs'));
      writeFileSync(path.join(dir, 'package.json'), readFileSync(path.join(root, 'package.json'), 'utf8'));
      const reader = spawn(
        process.execPath,
        ['-e', `const fs=require('fs');let bad=0,n=0;const end=Date.now()+2500;while(Date.now()<end){n++;try{JSON.parse(fs.readFileSync(process.argv[1],'utf8'))}catch{bad++}}console.log(JSON.stringify({n,bad}))`, path.join(dir, 'package.json')],
        { stdio: ['ignore', 'pipe', 'inherit'] },
      );
      let out = '';
      reader.stdout.on('data', (chunk) => (out += chunk));
      const done = new Promise((resolve) => reader.on('close', resolve));
      const end = Date.now() + 2200;
      while (Date.now() < end) {
        spawnSync(process.execPath, [path.join(dir, 'scripts/pack-manifest.mjs'), 'prepack']);
        spawnSync(process.execPath, [path.join(dir, 'scripts/pack-manifest.mjs'), 'postpack']);
      }
      await done;
      const { n, bad } = JSON.parse(out) as { n: number; bad: number };
      expect(n).toBeGreaterThan(100);
      expect(bad).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
