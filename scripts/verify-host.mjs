#!/usr/bin/env node
// Compare a running deployment with the policy and the documented local HTTP exception.
import { pathToFileURL } from 'node:url';
import { securityHeaders } from '../web/app/js/policy.mjs';

const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
export function expectedHeaders(base) {
  const { protocol, hostname: host } = new URL(base);
  const local = host === '127.0.0.1' || host === '[::1]' || host === 'localhost' || host.endsWith('.localhost');
  const headers = securityHeaders();
  if (protocol === 'http:' && local) {
    headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace(/; upgrade-insecure-requests$/, '');
  }
  return headers;
}

export async function verifyHost(input, request=fetch) {
  const base = new URL(input);
  if (!['https:','http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash)
    throw Error('Expected a plain HTTP or HTTPS base URL');
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const get = (path, headers = {}) => request(new URL(path, base), {
    redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { 'user-agent': BROWSER, ...headers }
  });
  const checks = [];
  const check = (name, ok) => checks.push({name, ok});
  const paths = ['', 'app/', 'lib/science.mjs'];
  const expected = expectedHeaders(base);
  for (const path of paths) {
    const response = await get(path);
    check('/'+path+' is served to browsers', response.status === 200);
    for (const [name, value] of Object.entries(expected))
      check('/'+path+' header '+name, response.headers.get(name) === value);
    await response.body?.cancel();
  }
  for (const agent of ['GPTBot/1.2', 'ChatGPT-User/1.0', 'OAI-SearchBot/1.0']) for (const path of paths) {
    const response = await get(path, { 'user-agent': agent });
    check(agent+' refused at /'+path, response.status === 403);
    await response.body?.cancel();
  }
  const ref = await get('', { referer: 'https://chatgpt.com/' });
  check('visits sent from ChatGPT refused', ref.status === 403);
  await ref.body?.cancel();
  const robots = await get('/robots.txt');
  const rules = (await robots.text()).replace(/#[^\n]*/g,'');
  check('robots.txt at the domain root disallows GPTBot', robots.status === 200 &&
    /^\s*User-agent:\s*GPTBot\s*\n\s*Disallow:\s*\/\s*$/im.test(rules));
  return checks;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length !== 3) throw Error();
    const checks = await verifyHost(process.argv[2]);
    for (const {name,ok} of checks) console.log((ok ? 'PASS  ' : 'FAIL  ')+name);
    const failed = checks.filter(x=>!x.ok).length;
    console.log(failed ? failed+' check(s) failed.' : 'All checks passed.');
    process.exitCode = failed ? 1 : 0;
  } catch {
    console.error('Could not verify the host. Check reachability and supply a base URL without credentials, query or fragment.');
    process.exitCode = 2;
  }
}
