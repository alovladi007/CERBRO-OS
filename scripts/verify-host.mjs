#!/usr/bin/env node
// Check that a live deployment enforces the policy: npm run verify:host -- https://your-domain
import { securityHeaders } from '../web/app/js/policy.mjs';

const base = process.argv[2]?.replace(/\/?$/, '/');
if (!base || !URL.canParse(base)) { console.error('Usage: npm run verify:host -- https://your-domain'); process.exit(2); }
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const get = (path, headers = {}) => fetch(new URL(path, base), { redirect: 'manual', headers: { 'user-agent': BROWSER, ...headers } });
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` (${detail})`}`); };

for (const path of ['', 'app/', 'lib/science.mjs']) {
  const r = await get(path);
  check(`/${path} is served to browsers`, r.status === 200, `HTTP ${r.status}`);
}
const home = await get('');
for (const [name, value] of Object.entries(securityHeaders())) check(`header ${name}`, home.headers.get(name) === value, home.headers.get(name) ?? 'missing');
for (const agent of ['GPTBot/1.2', 'ChatGPT-User/1.0', 'OAI-SearchBot/1.0']) for (const path of ['', 'app/', 'lib/science.mjs']) {
  const r = await get(path, { 'user-agent': agent });
  check(`${agent} refused at /${path}`, r.status === 403, `HTTP ${r.status}`);
}
const ref = await get('', { referer: 'https://chatgpt.com/' });
check('visits sent from ChatGPT refused', ref.status === 403, `HTTP ${ref.status}`);
const robots = await fetch(new URL('/robots.txt', base));
check('robots.txt at the domain root disallows GPTBot', robots.ok && /User-agent: GPTBot/i.test(await robots.text()), `HTTP ${robots.status}`);
console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
