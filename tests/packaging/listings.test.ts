/**
 * The listing tracker (SPEC §14.5, §18.4 Phase 7 criterion 4): docs/listings.md records where Pramaan MCP is listed, each with a status,
 * a date and a version, and why when a request is held, refused or not wanted. Expected: tests/expected/packaging/listings.json.
 */
import { describe, expect, it } from 'vitest';
import { exists, expected, read, wordCount } from '../support/packaging';

const spec = expected('listings');
const text = read(spec.file);
const section = (document: string, heading: string): string => {
  const start = document.indexOf(`${heading}\n`);
  if (start < 0) return '';
  const end = document.indexOf('\n## ', start + 1);
  return document.slice(start, end < 0 ? undefined : end);
};
const statusSection = section(text, spec.table.heading);
const rows = statusSection.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim())).filter((cells) => !/^-+$/.test(cells[0]!));
const header = rows[0]!;
const body = rows.slice(1);
const SERVED_BY_RELEASE = ['npm', 'mcp-registry', 'github-release', 'plugin-marketplace'];

describe('docs/listings.md', () => {
  it('has the status table with the expected columns', () => {
    expect(header).toEqual(spec.table.columns);
    for (const cells of body) expect(cells, cells[0]).toHaveLength(spec.table.columns.length);
  });
  it('has exactly one row for each directory of SPEC §14.5 and Phase 7, and no other', () => {
    expect(body.map((cells) => cells[0])).toEqual(spec.directories.map((d: { name: string }) => d.name));
  });
  it('uses only the statuses that are defined', () => {
    for (const cells of body) expect(spec.statuses, `${cells[0]}: ${cells[1]}`).toContain(cells[1]);
  });
  it('has `-` as date and version while not started, and a date and a version otherwise', () => {
    for (const cells of body) {
      const [name, status, date, version] = cells;
      if (status === 'not started') {
        expect([date, version], name).toEqual(['-', '-']);
      } else {
        expect(date, `${name} date`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(version, `${name} version`).toMatch(/^1\.\d+\.\d+$|^[2-9]\.\d+\.\d+$/);
      }
    }
  });
  it('gives a live listing its https URL, and a held, refused or not-wanted request its reason', () => {
    for (const cells of body) {
      const [name, status, , , note] = cells;
      if (status === 'live') expect(note, name).toMatch(/https:\/\/\S+/);
      if (['held', 'refused', 'not wanted'].includes(status!)) expect(wordCount(note!), `${name}: ${note}`).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('how each is done', () => {
  const how = section(text, spec.perDirectorySections.heading);
  it('has a part for each directory, with what it needs, who does it and the text submitted', () => {
    for (const directory of spec.directories as { name: string; id: string }[]) {
      const start = how.indexOf(`### ${directory.name}\n`);
      expect(start, directory.name).toBeGreaterThanOrEqual(0);
      const end = how.indexOf('\n### ', start + 1);
      const part = how.slice(start, end < 0 ? undefined : end);
      expect(part, directory.name).toContain('**What it needs:**');
      expect(part, directory.name).toContain('**Who does it:**');
      expect(part, directory.name).toContain('**The text submitted:**');
    }
  });
  it('names the date the directories were read', () => {
    expect(how).toMatch(/Read from each directory's own page on \d{4}-\d{2}-\d{2}/);
  });
  it('keeps the credential rule: the agent never types a password, token or code', () => {
    expect(how).toContain('the agent never types a password, token or code');
  });
  it('has the Pramaan pull request text in the file it points to', () => {
    expect(exists('docs/pramaan-link.md')).toBe(true);
    const link = read('docs/pramaan-link.md');
    for (const place of ['README.md', 'index.html', 'public/sitemap.xml', 'pramaan-mcp@1']) expect(link, place).toContain(place);
  });
});

describe('the README and the live listings', () => {
  const readme = read('README.md');
  const community = body.filter((cells) => !SERVED_BY_RELEASE.includes(spec.directories.find((d: { name: string }) => d.name === cells[0])!.id));
  const live = community.filter((cells) => cells[1] === 'live');
  it('has the `## Listings` section if and only if a community listing is live', () => {
    expect(/^## Listings$/m.test(readme)).toBe(live.length > 0);
  });
  it('links the URL of every live community listing in that section', () => {
    const listings = section(readme, '## Listings');
    for (const cells of live) for (const url of cells[4]!.match(/https:\/\/[^\s)|]+/g) ?? []) expect(listings, `${cells[0]}: ${url}`).toContain(url);
  });
});
