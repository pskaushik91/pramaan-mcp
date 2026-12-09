/**
 * Phase 0 criterion 2: the built server starts over stdio, answers the protocol under the oldest and the newest
 * supported revisions, lists the tools built so far and exits cleanly when stdin closes. Expected values are in
 * tests/expected/protocol.json (SPEC §7.11); the instructions are the text of SPEC Appendix A.1.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { modernMeta, openLegacy, root, startBuiltServer } from '../support/server-process';

const expected = JSON.parse(readFileSync(path.join(root, 'tests/expected/protocol.json'), 'utf8'));
/** Phase 0 listed none; Phase 1 adds the three discovery tools (SPEC §18.4). Each later phase adds its own here. */
const PHASE_TOOLS = ['list_files', 'describe_sheet', 'suggest_setup', 'check_setup', 'compare', 'compare_batch', 'get_results', 'export_results', 'save_setup'];
const version: string = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;

/** The text block under "A.1 Server instructions" in SPEC.md. */
function specInstructions(): string {
  const spec = readFileSync(path.join(root, 'SPEC.md'), 'utf8');
  const section = spec.slice(spec.indexOf('### A.1 Server instructions'));
  const match = /```text\n([\s\S]*?)\n```/.exec(section);
  if (!match) throw new Error('SPEC.md has no text block under A.1');
  return match[1]!;
}

describe.each(expected.legacyRevisions as string[])('revision %s (initialize)', (revision) => {
  it('answers initialize with that revision, the server identity and the instructions of Appendix A.1', async () => {
    const client = startBuiltServer();
    const reply = await openLegacy(client, revision);
    expect(reply.error).toBeUndefined();
    expect(reply.result).toMatchObject({ protocolVersion: revision, instructions: specInstructions() });
    expect((reply.result as { serverInfo: unknown }).serverInfo).toMatchObject({ ...expected.serverInfo, version });
    expect((reply.result as { capabilities: Record<string, unknown> }).capabilities).toHaveProperty('tools');
    const tools = await client.request('tools/list', {});
    expect((tools.result!.tools as { name: string }[]).map((t) => t.name)).toEqual(PHASE_TOOLS);
    expect(await client.closeStdin()).toEqual({ code: expected.exitCodeWhenStdinCloses, signal: null });
  });
});

describe(`revision ${expected.modernRevision} (server/discover)`, () => {
  it('answers server/discover with the revision, the instructions of Appendix A.1 and the server identity in _meta', async () => {
    const client = startBuiltServer();
    const reply = await client.request('server/discover', { _meta: modernMeta() });
    expect(reply.error).toBeUndefined();
    expect(reply.result!.supportedVersions).toContain(expected.modernRevision);
    expect(reply.result!.instructions).toBe(specInstructions());
    expect(reply.result!.capabilities).toHaveProperty('tools');
    expect(reply.result!._meta?.['io.modelcontextprotocol/serverInfo']).toMatchObject({ ...expected.serverInfo, version });
    expect(await client.closeStdin()).toEqual({ code: expected.exitCodeWhenStdinCloses, signal: null });
  });

  it('lists the tools of the phases built so far', async () => {
    const client = startBuiltServer();
    const tools = await client.request('tools/list', { _meta: modernMeta() });
    expect(tools.error).toBeUndefined();
    expect((tools.result!.tools as { name: string }[]).map((t) => t.name)).toEqual(PHASE_TOOLS);
    expect(tools.result!._meta?.['io.modelcontextprotocol/serverInfo']).toMatchObject({ name: expected.serverInfo.name });
    await client.closeStdin();
  });

  it('refuses, once a connection has opened with the envelope, a request without it or without client capabilities (-32602)', async () => {
    const client = startBuiltServer();
    expect((await client.request('tools/list', { _meta: modernMeta() })).error).toBeUndefined();
    expect((await client.request('tools/list', {})).error?.code).toBe(-32602);
    const withoutCapabilities = modernMeta();
    delete withoutCapabilities['io.modelcontextprotocol/clientCapabilities'];
    expect((await client.request('tools/list', { _meta: withoutCapabilities })).error?.code).toBe(-32602);
    await client.closeStdin();
  });

  it('answers a revision it does not support with UnsupportedProtocolVersion (-32022) naming the supported ones', async () => {
    const client = startBuiltServer();
    const reply = await client.request('tools/list', { _meta: { ...modernMeta(), 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } });
    expect(reply.error?.code).toBe(-32022);
    expect(reply.error?.data).toMatchObject({ supported: [expected.modernRevision], requested: '2099-01-01' });
    await client.closeStdin();
  });
});

describe('stdout and stderr', () => {
  it('writes nothing but MCP messages to stdout (SPEC §11.3)', async () => {
    const client = startBuiltServer();
    await openLegacy(client, expected.legacyRevisions.at(-1));
    await client.request('tools/list', {});
    await client.closeStdin();
    expect(client.stdoutLines.length).toBeGreaterThan(0);
    for (const line of client.stdoutLines) expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
  });

  it('exits cleanly when stdin closes before any message', async () => {
    const client = startBuiltServer();
    expect(await client.closeStdin()).toEqual({ code: 0, signal: null });
  });
});
