// Explicit network trust boundary. Never accept a client-supplied CF header.
import { isIP } from 'node:net';
import { parseIP, parseCIDR, ipInCIDR } from './bot-policy.mjs';

function canonical(address) {
  if (typeof address !== 'string' || !isIP(address) || address.includes('%')) return null;
  const ip = parseIP(address);
  if (ip.family === 4) return [24n, 16n, 8n, 0n].map(n => Number((ip.value >> n) & 255n)).join('.');
  return Array.from({ length: 8 }, (_, i) => ((ip.value >> BigInt(112 - i * 16)) & 65535n).toString(16)).join(':');
}

export function createProxyResolver(enabled, cidrs = '') {
  const entries = Array.isArray(cidrs) ? cidrs : String(cidrs).split(',').map(s => s.trim()).filter(Boolean);
  const trusted = entries.map(cidr => {
    const address = String(cidr).split('/')[0];
    if (!canonical(address)) throw Error('Invalid TRUSTED_PROXY_CIDRS address.');
    const parsed = parseCIDR(cidr);
    if (parsed.bits === 0) throw Error('A universal trusted proxy CIDR is not permitted.');
    return parsed;
  });
  if (enabled && !trusted.length) throw Error('TRUST_PROXY requires explicit TRUSTED_PROXY_CIDRS.');
  const isTrusted = ip => enabled && trusted.some(c => ipInCIDR(ip, c));
  return req => {
    const peer = canonical(req.socket.remoteAddress) || 'unknown';
    const directTLS = Boolean(req.socket.encrypted);
    if (!isTrusted(peer)) return { ip: peer, tls: directTLS, invalid: false };
    const header = req.headers['x-forwarded-for'];
    // Trusted edge proxies must append the real peer or replace the entire chain.
    // Walk from the socket towards the client, stopping at the first untrusted hop.
    if (typeof header !== 'string' || !header) return { ip: peer, tls: directTLS, invalid: false };
    const chain = header.split(',').map(s => canonical(s.trim()));
    if (chain.length > 32 || chain.some(s => !s)) return { ip: peer, tls: directTLS, invalid: true };
    let ip = peer;
    for (let i = chain.length - 1; i >= 0 && isTrusted(ip); i--) ip = chain[i];
    return { ip, tls: directTLS || req.headers['x-forwarded-proto'] === 'https', invalid: false };
  };
}
