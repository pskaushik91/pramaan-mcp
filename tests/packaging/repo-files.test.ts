/**
 * The listing content and the repository files of SPEC §14.9, §14.1 and §7.11 (Phase 6): the files exist and say what
 * tests/expected/packaging/files.json and listing.json say, and the text that several files carry agrees.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ICON_DATA_URI } from '../../src/icon';
import { SERVER_INFO } from '../../src/server';
import { exists, expected, packageVersion, read, readJson, root, wordCount } from '../support/packaging';

const files = expected('files');
const listing = expected('listing');
const pkg = readJson('package.json');

describe('the repository files', () => {
  it.each(files.repositoryFiles as string[])('%s exists and is not empty', (file) => {
    expect(exists(file), file).toBe(true);
    expect(read(file).trim().length, file).toBeGreaterThan(0);
  });
});

describe('package.json (SPEC §14.1)', () => {
  const spec = files.packageJson;
  it('names the package, its command, its licence and the Node version', () => {
    expect(pkg).toMatchObject({ name: spec.name, license: spec.license, type: spec.type, bin: spec.bin, engines: { node: spec.enginesNode } });
  });
  it('has every field a listing needs', () => {
    for (const field of spec.required) expect(pkg[field], field).toBeTruthy();
    expect(pkg.bugs).toBe(spec.bugs);
    expect(pkg.homepage).toBe(spec.homepage);
    expect(pkg.repository).toEqual({ type: 'git', url: listing.gitUrl });
  });
  it('uses the one-line description, the keywords and the registry name of the listing', () => {
    expect(pkg.description).toBe(listing.oneLine);
    expect(pkg.keywords).toEqual(listing.keywords);
    expect(pkg.mcpName).toBe(listing.registryName);
  });
  it('publishes only the built server, README, LICENSE, THIRD_PARTY_LICENSES and CHANGELOG', () => {
    expect(pkg.files).toEqual(spec.files);
  });
});

describe('listing text (SPEC §14.9)', () => {
  const doc = read('docs/listing.md');
  const section = (heading: string) => new RegExp(`## ${heading}\\n\\n([\\s\\S]*?)\\n\\n## `).exec(doc)?.[1] ?? '';
  it('has the one line, of the expected length, in docs/listing.md and in every file that carries it', () => {
    expect(listing.oneLine.length).toBe(listing.oneLineLength);
    expect(section('One line')).toContain(listing.oneLine);
    for (const file of ['package.json', 'server.json', 'mcpb/manifest.json']) expect(read(file), file).toContain(listing.oneLine);
  });
  it('has a short description of about 50 words', () => {
    const words = wordCount(section('Short description'));
    expect(words).toBeGreaterThanOrEqual(listing.shortDescriptionWords.min);
    expect(words).toBeLessThanOrEqual(listing.shortDescriptionWords.max);
  });
  it("names the README's opening as the long description, and the README opens with it", () => {
    expect(doc).toContain(`## ${'Long description'}`);
    const readme = read('README.md');
    const opening = readme.split('\n')[2]!;
    expect(opening).toContain('compare a **Reference** table with a **Comparison** table');
    expect(wordCount(opening)).toBeGreaterThan(listing.shortDescriptionWords.min);
    for (const word of ['Excel', 'CSV', 'JSON', 'Pramaan', 'Reference', 'Comparison']) expect(opening).toContain(word);
  });
  it('lists the keywords and the categories', () => {
    for (const keyword of listing.keywords) expect(doc).toContain(keyword);
    for (const category of listing.categories) expect(doc).toContain(category);
  });
});

describe('the icon', () => {
  it('is the Pramaan favicon, byte for byte, as SVG and as a 512 × 512 PNG', () => {
    expect(readFileSync(path.join(root, listing.icon.svg))).toEqual(readFileSync(path.join(root, listing.icon.svgIsByteEqualTo)));
    const png = readFileSync(path.join(root, listing.icon.png));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.readUInt32BE(16)).toBe(listing.icon.pngWidth);
    expect(png.readUInt32BE(20)).toBe(listing.icon.pngHeight);
  });
  it("is the icon in the server's identity (SPEC §7.11): a data URI of the SVG", () => {
    const [icon] = SERVER_INFO.icons;
    expect(icon.mimeType).toBe(listing.serverIdentity.iconMimeType);
    expect(icon.src.startsWith(listing.serverIdentity.iconSrcStartsWith)).toBe(true);
    expect(icon.src).toBe(ICON_DATA_URI);
    expect(Buffer.from(icon.src.slice(listing.serverIdentity.iconSrcStartsWith.length), 'base64')).toEqual(readFileSync(path.join(root, listing.icon.svg)));
  });
});

describe('issue templates and the pull request template', () => {
  for (const [name, spec] of Object.entries(files.issueTemplates as Record<string, any>)) {
    it(`${name} is valid and has the fields it should`, () => {
      const form = parse(read(`.github/ISSUE_TEMPLATE/${name}`));
      if (spec.fieldLabels !== undefined) {
        expect(form.name).toBeTruthy();
        const labels = (form.body as any[]).filter((b) => b.attributes?.label !== undefined).map((b) => b.attributes.label);
        for (const label of spec.fieldLabels) expect(labels, label).toContain(label);
        const ids = (form.body as any[]).filter((b) => b.id).map((b) => b.id);
        expect(new Set(ids).size).toBe(ids.length);
      } else {
        expect(form.blank_issues_enabled).toBe(spec.blankIssuesEnabled);
        expect(JSON.stringify(form.contact_links)).toContain('security/advisories/new');
      }
    });
  }
  it('the bug report asks for the client, the OS, the Node version and the server version, each required', () => {
    const form = parse(read('.github/ISSUE_TEMPLATE/bug_report.yml'));
    for (const label of files.issueTemplates['bug_report.yml'].fieldLabels) {
      const field = (form.body as any[]).find((b) => b.attributes?.label === label);
      expect(field.validations.required, label).toBe(true);
    }
  });
  it('both templates state the rule of SPEC §2.1: comparison rules change in Pramaan first', () => {
    for (const name of ['bug_report.yml', 'feature_request.yml']) expect(read(`.github/ISSUE_TEMPLATE/${name}`), name).toMatch(/Pramaan\]\(https:\/\/github\.com\/pskaushik91\/Pramaan\)/);
  });
});

describe('glama.json and the Dockerfile', () => {
  it('glama.json names the maintainer', () => {
    expect(readJson('glama.json').maintainers).toEqual(files.glamaJson.maintainers);
  });
  it('the Dockerfile installs the released package from npm and runs it over stdio', () => {
    const text = read('Dockerfile');
    for (const phrase of files.dockerfile.mustContain) expect(text, phrase).toContain(phrase);
    for (const phrase of files.dockerfile.mustNotContain) expect(text, phrase).not.toContain(phrase);
    expect(text).toContain(`ARG ${files.dockerfile.versionArgument}=${packageVersion}`);
    expect(text).toMatch(/npm install -g pramaan-mcp@\$\{PRAMAAN_MCP_VERSION\}/);
    expect(text).toMatch(/^FROM node:(22|24)/m);
    expect(text).toMatch(/^ENTRYPOINT \["pramaan-mcp"\]$/m);
  });
  it('.dockerignore leaves the build context empty (nothing of the repository is copied)', () => {
    expect(read('.dockerignore').trim()).toBe('*');
  });
});

describe('PRIVACY.md, SECURITY.md and CONTRIBUTING.md', () => {
  for (const [name, phrases] of Object.entries(files.documents as Record<string, string[]>)) {
    it.each(phrases)(`${name} says "%s"`, (phrase) => {
      expect(read(name).toLowerCase()).toContain(phrase.toLowerCase());
    });
  }
  it('SECURITY.md links GitHub private vulnerability reporting', () => {
    expect(read('SECURITY.md')).toContain('https://github.com/pskaushik91/pramaan-mcp/security/advisories/new');
  });
  it('PRIVACY.md says what Appendix B.6 says: local only, nothing kept, only the files you ask for', () => {
    const text = read('PRIVACY.md');
    for (const phrase of ['runs on your computer', 'never changes, renames or deletes your source files', 'It keeps nothing', 'no telemetry']) expect(text, phrase).toContain(phrase);
  });
});

describe('the files that go to npm', () => {
  it('the README, LICENSE, THIRD_PARTY_LICENSES and CHANGELOG exist, and the licence is MIT', () => {
    for (const file of ['README.md', 'LICENSE', 'THIRD_PARTY_LICENSES', 'CHANGELOG.md']) expect(exists(file), file).toBe(true);
    expect(read('LICENSE')).toMatch(/^MIT License/);
  });
  it('THIRD_PARTY_LICENSES lists SheetJS, ExcelJS and Zod, which the bundle holds', () => {
    const text = read('THIRD_PARTY_LICENSES');
    for (const name of ['xlsx ', 'exceljs ', 'zod ']) expect(text, name).toContain(name);
  });
});
