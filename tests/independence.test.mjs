// No company gets a way in: no third-party code, no hidden network calls, no contact with OpenAI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONNECT_ALLOWLIST, metaContentSecurityPolicy } from '../web/app/js/policy.mjs';
import { preloadRoute } from '../web/app/js/preload.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true, recursive: true })
  .filter(e => e.isFile()).map(e => path.relative(ROOT, path.join(e.parentPath ?? e.path, e.name)))
  .filter(f => !f.includes('node_modules') && !f.includes('web/vendor/'));
const read = f => readFileSync(path.join(ROOT, f), 'utf8');
const code = [...files('web'), ...files('server'), ...files('scripts'), ...files('netlify'), ...files('deploy')].filter(f => /\.(m?js|py)$/.test(f));
const pages = files('web').filter(f => f.endsWith('.html'));

test('no code builds a request to OpenAI', () => {
  // Two mentions exist, and both test the block: Settings asks the policy whether a call would be refused,
  // and verify-host sends your own site a request that claims to come from ChatGPT.
  const allowed = { 'web/app/js/views/settings.mjs': url => `egressDecision('${url}'`, 'scripts/verify-host.mjs': url => `referer: '${url}'` };
  for (const f of code) for (const [url] of read(f).matchAll(/https?:\/\/[^\s'"`)]*(?:openai|chatgpt|oaistatic|oaiusercontent|sora)\.[^\s'"`)]*/gi))
    assert.ok(allowed[f] && read(f).includes(allowed[f](url)), `${f}: ${url}`);
});

test('the server contacts nothing except a database and sign-in provider the operator configures', () => {
  for (const f of files('server').filter(f => f.endsWith('.mjs'))) {
    if (f !== 'server/oidc.mjs') assert.doesNotMatch(read(f), /\bfetch\s*\(/, f);
    assert.doesNotMatch(read(f), /from 'node:(https|tls|dgram|http2)'|\b(http|net)\.(request|get|connect|createConnection)\(/, f);
    if (f !== 'server/sync-postgres.mjs') assert.doesNotMatch(read(f), /import\('pg'\)/, f);
  }
});

test('pages load scripts, styles, images and frames from this site only', () => {
  for (const f of pages) {
    const html = read(f);
    assert.doesNotMatch(html, /<(script|img|iframe|embed|object|source|video|audio)\b[^>]*\b(src|data)="(https?:)?\/\//i, f);
    assert.doesNotMatch(html, /<link\b(?=[^>]*rel="(stylesheet|preload|modulepreload|preconnect|dns-prefetch|icon)")[^>]*href="(https?:)?\/\//i, f);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/i, f + ' has an inline script');
    assert.ok(html.includes(`http-equiv="Content-Security-Policy" content="${metaContentSecurityPolicy()}"`), f);
    assert.ok(html.indexOf('Content-Security-Policy') < html.search(/<(script|link)\b/), f + ' must set its policy before loading anything');
  }
});

test('no code runs text as code', () => {
  for (const f of code.filter(f => /\.m?js$/.test(f))) assert.doesNotMatch(read(f).replace(/^\s*(\/\/|\*).*$/gm, ''), /(?<![.\w])eval\s*\(|new Function\s*\(/, f);
});

test('the browser allowlist holds only the reviewed public research services', () => {
  assert.deepEqual([...CONNECT_ALLOWLIST].map(u => new URL(u).hostname).sort(), ['api.dandiarchive.org', 'api.gdc.cancer.gov', 'api.platform.opentargets.org',
    'civicdb.org', 'clinicaltrials.gov', 'eutils.ncbi.nlm.nih.gov', 'openneuro.org', 'www.cbioportal.org', 'www.ebi.ac.uk']);
});

test('route preloading adds each module once and ignores unknown routes', () => {
  const added = [];
  globalThis.document = { createElement: () => ({}), head: { append: l => added.push(l.href) } };
  try {
    preloadRoute('#research-labs/cross-task'); const n = added.length;
    assert.ok(added.some(h => h.endsWith('/views/cross-task.mjs')) && added.some(h => h.endsWith('/views/research-labs.mjs')));
    assert.ok(!added.some(h => h.endsWith('/views/connectome.mjs')));
    preloadRoute('#research-labs/cross-task'); preloadRoute('#constructor'); preloadRoute('#nope/x');
    assert.equal(added.length, n);
    assert.equal(new Set(added).size, n);
  } finally { delete globalThis.document; }
});
