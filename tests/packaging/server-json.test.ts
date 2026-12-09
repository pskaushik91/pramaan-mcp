/**
 * `server.json` for the official MCP Registry (SPEC §14.2, §18.4 Phase 6 criterion 2): it passes the published registry schema
 * (a copy, tests/data/registry/server.schema.json, so the test needs no network), and says what tests/expected/packaging/manifests.json
 * says: the registry name, the npm package, the stdio transport and the command-line options of SPEC §12.
 */
import { describe, expect, it } from 'vitest';
import Ajv from 'ajv';
import { expected, packageVersion, readJson } from '../support/packaging';

const manifests = expected('manifests');
const listing = expected('listing');
const spec = manifests.serverJson;
const server = readJson('server.json');

describe('server.json', () => {
  it('passes the published registry schema', () => {
    const schema = readJson('tests/data/registry/server.schema.json');
    const ajv = new Ajv({ strict: false, allErrors: true });
    const validate = ajv.compile(schema);
    expect(validate(server), JSON.stringify(validate.errors, null, 1)).toBe(true);
  });
  it('names the schema version its copy was taken from', () => {
    expect(server.$schema).toBe(spec.schema);
    expect(readJson('tests/data/registry/server.schema.json').$id).toBe(spec.schema);
  });
  it('has the registry name, which equals mcpName in package.json', () => {
    expect(server.name).toBe(spec.name);
    expect(readJson('package.json').mcpName).toBe(server.name);
    expect(server.name).toBe(listing.registryName);
  });
  it('uses the one-line description and the title Pramaan, each within the schema limit of 100', () => {
    expect(server.description).toBe(listing.oneLine);
    expect(server.description.length).toBe(listing.oneLineLength);
    expect(server.description.length).toBeLessThanOrEqual(listing.registrySchemaMaxLength);
    expect(server.title).toBe(spec.title);
    expect(server.title.length).toBeLessThanOrEqual(listing.registrySchemaMaxLength);
  });
  it('has the version, the website and the repository', () => {
    expect(server.version).toBe(packageVersion);
    expect(server.websiteUrl).toBe(spec.websiteUrl);
    expect(server.repository).toEqual(spec.repository);
  });
  it('lists one npm package: pramaan-mcp over stdio, at the same version', () => {
    expect(server.packages).toHaveLength(spec.packages.length);
    const [pkg] = server.packages;
    expect(pkg).toMatchObject({ registryType: spec.packages[0].registryType, identifier: spec.packages[0].identifier, version: packageVersion, transport: spec.packages[0].transport });
  });
  it('names the command-line options of SPEC §12, --root being repeatable, and no environment variable', () => {
    const [pkg] = server.packages;
    const named = (pkg.packageArguments as { type: string; name: string; isRepeated?: boolean; description: string }[]).filter((a) => a.type === 'named');
    expect(named.map((a) => a.name)).toEqual(spec.packages[0].namedArguments);
    expect(named.find((a) => a.name === '--root')!.isRepeated).toBe(spec.packages[0].rootIsRepeated);
    for (const argument of named) expect(argument.description.length).toBeGreaterThan(10);
    expect(pkg.environmentVariables ?? []).toEqual(spec.packages[0].environmentVariables);
  });
  it('is not a remote server (SPEC §17)', () => {
    expect(server.remotes).toBeUndefined();
  });
});
