/**
 * Phase 1 criterion 3: folders the client offers as MCP roots work (SPEC §11.1). Before 2026-07-28 the server asks with
 * roots/list; on 2026-07-28 it asks inside the tool call (input required) and the client retries with the answer.
 */
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { modernMeta, openLegacy, root, startBuiltServer } from '../support/server-process';

const args = { file: 'vendor/pramaan/test-data/Comparison.csv' };
// roots/list requires file: URIs, so the older revisions' client SDK checks them; the 2026-07-28 answer is not checked by the SDK, so it also carries one that is not a file.
const rootsAnswer = { roots: [{ uri: pathToFileURL(root).href, name: 'project' }] };
const rootsAnswerWithOther = { roots: [{ uri: 'https://example.com/not-a-file', name: 'ignored' }, ...rootsAnswer.roots] };

describe('MCP roots, before 2026-07-28 (roots/list)', () => {
  it('asks the client for its roots once and allows them', async () => {
    const client = startBuiltServer([], { PRAMAAN_MCP_ROOTS: '', CLAUDE_PROJECT_DIR: '' });
    client.serverRequestHandlers.set('roots/list', () => rootsAnswer);
    await openLegacy(client, '2025-11-25', { roots: {} });
    const first = await client.request('tools/call', { name: 'describe_sheet', arguments: args });
    expect((first.result as { isError?: boolean }).isError, JSON.stringify(first) + client.describe()).toBeFalsy();
    await client.request('tools/call', { name: 'describe_sheet', arguments: args });
    expect(client.serverRequests.filter((m) => m === 'roots/list')).toHaveLength(1);
    await client.closeStdin();
  });

  it('does not ask a client that has no roots capability, and then refuses with the no-folder message', async () => {
    const client = startBuiltServer([], { PRAMAAN_MCP_ROOTS: '', CLAUDE_PROJECT_DIR: '' });
    await openLegacy(client, '2025-11-25', {});
    const reply = await client.request('tools/call', { name: 'describe_sheet', arguments: args });
    expect(client.serverRequests).toEqual([]);
    expect((reply.result as { isError?: boolean }).isError).toBe(true);
    await client.closeStdin();
  });

  it('keeps working when the client cannot answer roots/list', async () => {
    const client = startBuiltServer(['--root', root], { PRAMAAN_MCP_ROOTS: '', CLAUDE_PROJECT_DIR: '' });
    await openLegacy(client, '2025-11-25', { roots: {} });
    const reply = await client.request('tools/call', { name: 'describe_sheet', arguments: args });
    expect((reply.result as { isError?: boolean }).isError).toBeFalsy();
    await client.closeStdin();
  });
});

describe('MCP roots, 2026-07-28 (asked inside the call)', () => {
  it('answers a call with an input request for the roots, and runs it when the client retries with them', async () => {
    const client = startBuiltServer([], { PRAMAAN_MCP_ROOTS: '', CLAUDE_PROJECT_DIR: '' });
    const meta = modernMeta({ roots: {} });
    const first = await client.request('tools/call', { name: 'describe_sheet', arguments: args, _meta: meta });
    expect(first.error).toBeUndefined();
    const result = first.result as { resultType?: string; inputRequests?: Record<string, { method: string }> };
    expect(JSON.stringify(result)).toContain('roots/list');
    const key = Object.keys(result.inputRequests ?? {})[0]!;
    expect(result.inputRequests![key]!.method).toBe('roots/list');
    const second = await client.request('tools/call', { name: 'describe_sheet', arguments: args, _meta: meta, inputResponses: { [key]: rootsAnswerWithOther } });
    expect(second.error).toBeUndefined();
    expect((second.result as { isError?: boolean }).isError).toBeFalsy();
    expect(JSON.stringify(second.result)).toContain('Trade ID');
    await client.closeStdin();
  });

  it('does not ask when the client offers no roots', async () => {
    const client = startBuiltServer(['--root', root], { PRAMAAN_MCP_ROOTS: '', CLAUDE_PROJECT_DIR: '' });
    const reply = await client.request('tools/call', { name: 'describe_sheet', arguments: args, _meta: modernMeta() });
    expect(JSON.stringify(reply.result)).not.toContain('roots/list');
    expect((reply.result as { isError?: boolean }).isError).toBeFalsy();
    await client.closeStdin();
  });
});
