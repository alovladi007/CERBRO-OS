import test from 'node:test';
import assert from 'node:assert/strict';
import { expectedHeaders,verifyHost } from '../scripts/verify-host.mjs';
import { securityHeaders } from '../web/app/js/policy.mjs';

test('only loopback HTTP omits the upgrade directive, and all other directives are required',()=>{
  const expected=securityHeaders();
  for(const name of ['127.0.0.1','[::1]','localhost','node.localhost']) {
    const local=expectedHeaders('http://'+name+':4700/');
    local['Content-Security-Policy']+='; upgrade-insecure-requests';
    assert.deepEqual(local,expected);
    assert.deepEqual(expectedHeaders('https://'+name),expected);
  }
  for(const name of ['localhost.example.org','127.0.0.1.example.org','my-localhost','example.org'])
    assert.deepEqual(expectedHeaders('http://'+name),expected);
});

test('each served route gets a full policy check, and the robots denial must be at the domain root',async()=>{
  const base='https://example.org/review';
  const bad='private-response-header';
  for(const changed of [false,true]) {
    const checks=await verifyHost(base,async(url,{redirect,headers})=>{
      assert.equal(redirect,'manual');
      if(url.pathname==='/robots.txt') return new Response(changed?'# User-agent: GPTBot\nAllow: /':'User-agent: GPTBot\nDisallow: /\n');
      assert.ok(url.pathname.startsWith('/review/'));
      const h=securityHeaders();
      if(changed && url.pathname==='/review/app/')h['Content-Security-Policy']=bad;
      return new Response('',{headers:h,status:headers.referer || !headers['user-agent'].startsWith('Mozilla/')?403:200});
    });
    assert.deepEqual(checks.filter(x=>!x.ok).map(x=>x.name),
      changed?['/app/ header Content-Security-Policy','robots.txt at the domain root disallows GPTBot']:[]);
    assert.ok(!JSON.stringify(checks).includes(bad));
  }
  for(const url of ['file:///not-a-host','https://user@example.org','https://example.org/?token=example','https://example.org/#view'])
    await assert.rejects(verifyHost(url),/plain HTTP/);
});
