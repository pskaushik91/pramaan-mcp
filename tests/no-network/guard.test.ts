/**
 * Gate G5 (SPEC §13, Security): the scenario suite passes with the network modules replaced by functions that
 * throw. This test proves the replacement is in place under `npm run test:no-network`, so a pass means something.
 */
import dgram from 'node:dgram';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { describe, expect, it } from 'vitest';

describe('network functions under test:no-network', () => {
  it('throw when called', async () => {
    expect(() => http.request('http://localhost:9')).toThrow(/network/i);
    expect(() => http.get('http://localhost:9')).toThrow(/network/i);
    expect(() => https.request('https://localhost:9')).toThrow(/network/i);
    expect(() => net.connect(9)).toThrow(/network/i);
    expect(() => net.createConnection(9)).toThrow(/network/i);
    expect(() => tls.connect(9)).toThrow(/network/i);
    expect(() => dgram.createSocket('udp4')).toThrow(/network/i);
    expect(() => dns.lookup('example.com', () => undefined)).toThrow(/network/i);
    expect(() => dns.resolve('example.com', () => undefined)).toThrow(/network/i);
    await expect(fetch('http://localhost:9')).rejects.toThrow(/network/i);
  });
});
