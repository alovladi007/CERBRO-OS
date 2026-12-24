// Sign-in through an identity provider the operator chooses (OpenID Connect, authorization code + PKCE).
// Off unless OIDC_ISSUER is set. This is the only server module that makes outbound requests, and it
// contacts only that provider. Works with self-hosted providers such as Keycloak.
import { createCipheriv, createDecipheriv, createHash, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { isOpenAIHost } from '../web/app/js/policy.mjs';

const b64 = value => Buffer.from(value).toString('base64url');
const isLoopback = u => ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
const MAX_RESPONSE = 256 * 1024, FLOW_MS = 10 * 60000, SKEW_S = 60;

export function oidcConfig(env) {
  if (!env.OIDC_ISSUER) return null;
  if (!env.OIDC_CLIENT_ID || !env.OIDC_CLIENT_SECRET) throw Error('Set OIDC_CLIENT_ID and OIDC_CLIENT_SECRET with OIDC_ISSUER.');
  return { issuer: env.OIDC_ISSUER, clientId: env.OIDC_CLIENT_ID, clientSecret: env.OIDC_CLIENT_SECRET, label: env.OIDC_LABEL || 'your organisation' };
}

export function createOIDC(config, { origin, key, now = Date.now, fetchImpl = globalThis.fetch }) {
  const redirectUri = origin + '/api/sync/oidc/callback';
  const sealKey = Buffer.from(hkdfSync('sha256', Buffer.from(key, 'hex'), '', 'cerebro-oidc-flow-v1', 32));
  function endpoint(value) {
    const url = new URL(value);
    if (url.username || url.password || isOpenAIHost(url.hostname) || (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url)))) throw Error('Identity provider address is not permitted.');
    return url;
  }
  endpoint(config.issuer);
  async function json(url, options = {}) {
    const res = await fetchImpl(endpoint(url), { redirect: 'error', signal: AbortSignal.timeout(10000), ...options, headers: { accept: 'application/json', ...options.headers } });
    const text = await res.text();
    if (!res.ok || text.length > MAX_RESPONSE) throw Error(`Identity provider returned HTTP ${res.status}.`);
    return JSON.parse(text);
  }
  let metadata, keys;
  async function discover() {
    if (metadata?.until > now()) return metadata.value;
    const value = await json(config.issuer.replace(/\/$/, '') + '/.well-known/openid-configuration');
    if (value.issuer !== config.issuer) throw Error('Identity provider issuer does not match OIDC_ISSUER.');
    for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) endpoint(value[k]);
    metadata = { value, until: now() + 3600000 };
    return value;
  }
  async function signingKey(kid, alg) {
    const find = () => keys?.list.find(k => k.kid === kid && (!k.use || k.use === 'sig') && (alg === 'RS256' ? k.kty === 'RSA' : k.kty === 'EC' && k.crv === 'P-256'));
    // Fetch again for an unknown key (rotation), but no more than once a minute.
    if (!find() && (!keys || now() - keys.at > 60000)) keys = { list: (await json((await discover()).jwks_uri)).keys || [], at: now() };
    const jwk = find();
    if (!jwk) throw Error('Unknown signing key.');
    return createPublicKey({ key: jwk, format: 'jwk' });
  }
  async function verifyToken(token, nonce) {
    const [head, body, signature, extra] = String(token).split('.');
    if (!signature || extra !== undefined) throw Error('Malformed ID token.');
    const header = JSON.parse(Buffer.from(head, 'base64url')), claims = JSON.parse(Buffer.from(body, 'base64url'));
    if (!['RS256', 'ES256'].includes(header.alg)) throw Error('Unsupported ID token signature.');
    const publicKey = await signingKey(header.kid, header.alg);
    if (!verify('sha256', Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))) throw Error('ID token signature is invalid.');
    const seconds = now() / 1000, audience = [claims.aud].flat();
    if (claims.iss !== config.issuer || !audience.includes(config.clientId) || (audience.length > 1 && claims.azp !== config.clientId)) throw Error('ID token was issued for another application.');
    if (!(claims.exp > seconds - SKEW_S) || claims.iat > seconds + SKEW_S || claims.nonce !== nonce) throw Error('ID token has expired or was replayed.');
    if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw Error('ID token has no subject.');
    return claims;
  }
  function seal(value) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', sealKey, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return b64(Buffer.concat([iv, cipher.getAuthTag(), data]));
  }
  function open(text) {
    const raw = Buffer.from(text, 'base64url'), cipher = createDecipheriv('aes-256-gcm', sealKey, raw.subarray(0, 12));
    cipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString());
  }
  return {
    label: config.label, issuer: config.issuer,
    /** Returns the provider URL to visit and the sealed value to keep in a short-lived cookie. */
    async start() {
      const flow = { state: b64(randomBytes(32)), nonce: b64(randomBytes(32)), verifier: b64(randomBytes(32)), until: now() + FLOW_MS };
      const url = endpoint((await discover()).authorization_endpoint);
      for (const [k, v] of Object.entries({ response_type: 'code', client_id: config.clientId, redirect_uri: redirectUri, scope: 'openid profile',
        state: flow.state, nonce: flow.nonce, code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'), code_challenge_method: 'S256' })) url.searchParams.set(k, v);
      return { location: url.href, cookie: seal(flow) };
    },
    async finish(query, sealed) {
      const flow = open(sealed);
      if (!(flow.until > now()) || !query.get('state') || query.get('state') !== flow.state || !query.get('code')) throw Error('Sign-in expired or was started elsewhere.');
      const basic = Buffer.from(`${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`).toString('base64');
      const token = await json((await discover()).token_endpoint, { method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${basic}` },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: query.get('code'), redirect_uri: redirectUri, code_verifier: flow.verifier }).toString() });
      const claims = await verifyToken(token.id_token, flow.nonce);
      return { subject: claims.sub, name: typeof claims.preferred_username === 'string' ? claims.preferred_username : '' };
    },
  };
}
