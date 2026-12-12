import test from 'node:test';
import assert from 'node:assert/strict';
import { createProxyResolver } from '../server/proxy.mjs';
const req = (remoteAddress, headers = {}) => ({socket: {remoteAddress}, headers});
test('proxy trust must be configured explicitly, without universal prefixes', () => {
  assert.throws(() => createProxyResolver(true), /CIDRS/);
  assert.throws(() => createProxyResolver(true, '0.0.0.0/0'), /universal/);
  assert.throws(() => createProxyResolver(true, '::/0'), /universal/);
});
test('untrusted sockets cannot spoof forwarding or TLS', () => {
  const resolve = createProxyResolver(true, '10.0.0.1/32');
  assert.deepEqual(resolve(req('::ffff:192.0.2.2', {'x-forwarded-for':'8.8.8.8','x-forwarded-proto':'https'})), {ip:'192.0.2.2', tls:false, invalid:false});
});
test('trusted chain is walked right to left, canonicalizes addresses', () => {
  const resolve = createProxyResolver(true, '10.0.0.1/32,2001:db8::1/128');
  assert.equal(resolve(req('10.0.0.1', {'x-forwarded-for':'1.1.1.1, 192.0.2.9, 2001:db8::1'})).ip,'192.0.2.9');
  assert.equal(resolve(req('10.0.0.1', {'x-forwarded-for':'2001:db8:0:0::9','cf-connecting-ip':'8.8.8.8'})).ip,'2001:db8:0:0:0:0:0:9');
});
