/** Helpers of the Packaging suite (Phase 6): the expected results of tests/expected/packaging/ and the files they describe. */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { root } from './tools';

export { root };

export type Json = any;

export const expected = (name: string): Json => JSON.parse(readFileSync(path.join(root, 'tests/expected/packaging', `${name}.json`), 'utf8'));
export const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
export const readJson = (file: string): Json => JSON.parse(read(file));
export const exists = (file: string): boolean => existsSync(path.join(root, file));
export const packageVersion: string = readJson('package.json').version;

/** Every file and folder below a folder, relative to it, with `/` separators; links are listed and not followed. */
export function walk(folder: string): { path: string; kind: 'file' | 'dir' | 'symlink' | 'other' }[] {
  const out: { path: string; kind: 'file' | 'dir' | 'symlink' | 'other' }[] = [];
  const visit = (dir: string, prefix: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const stat = lstatSync(full);
      const kind = stat.isSymbolicLink() ? 'symlink' : stat.isDirectory() ? 'dir' : stat.isFile() ? 'file' : 'other';
      out.push({ path: `${prefix}${name}`, kind });
      if (kind === 'dir') visit(full, `${prefix}${name}/`);
    }
  };
  visit(folder, '');
  return out;
}

/** The text of a markdown document without its fenced code blocks. */
export const withoutCode = (markdown: string): string => markdown.replace(/```[\s\S]*?```/g, ' ');
export const wordCount = (text: string): number => (text.match(/[\p{L}\p{N}'’_-]+/gu) ?? []).length;

/** The fenced code blocks of a markdown document: { language, text }. */
export function codeBlocks(markdown: string): { language: string; text: string }[] {
  return [...markdown.matchAll(/```([A-Za-z]*)\n([\s\S]*?)```/g)].map((m) => ({ language: m[1]!, text: m[2]!.replace(/\n$/, '') }));
}

/** `value` at a dotted path (`packages.0.version`). */
export function at(value: Json, dotted: string): Json {
  return dotted.split('.').reduce((v, key) => v?.[key], value);
}

/** The tools of a pinned validator installed by `npm ci --prefix tools/validators`; a clear failure when it is not. */
export function validatorBin(name: 'mcpb' | 'claude'): string {
  const bin = path.join(root, 'tools/validators/node_modules/.bin', process.platform === 'win32' ? `${name}.cmd` : name);
  if (!existsSync(bin)) throw new Error(`${name} is not installed. Run: npm ci --prefix tools/validators`);
  return bin;
}

export function runValidator(name: 'mcpb' | 'claude', args: string[], cwd = root): { status: number; output: string } {
  try {
    const output = execFileSync(validatorBin(name), args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', timeout: 120_000 });
    return { status: 0, output };
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string };
    return { status: e.status ?? 1, output: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}
