/**
 * Replaces the network functions with functions that throw, for `npm run test:no-network` (gate G5). Any code path of
 * a scenario run that tried to reach the network would fail the test.
 */
import dgram from 'node:dgram';
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

const refuse = (what: string) => () => {
  throw new Error(`network access is not allowed in this run: ${what}`);
};
const replace = (target: object, names: string[], label: string) => {
  for (const name of names) Object.defineProperty(target, name, { value: refuse(`${label}.${name}`), configurable: true, writable: true });
};

replace(http, ['request', 'get'], 'http');
replace(https, ['request', 'get'], 'https');
replace(http2, ['connect'], 'http2');
replace(net, ['connect', 'createConnection'], 'net');
replace(tls, ['connect'], 'tls');
replace(dgram, ['createSocket'], 'dgram');
replace(dns, ['lookup', 'resolve', 'resolve4', 'resolve6', 'reverse'], 'dns');
replace(dnsPromises, ['lookup', 'resolve', 'resolve4', 'resolve6', 'reverse'], 'dns/promises');
net.Socket.prototype.connect = refuse('net.Socket.connect') as never;
globalThis.fetch = (async () => {
  throw new Error('network access is not allowed in this run: fetch');
}) as typeof fetch;
