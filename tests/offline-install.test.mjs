import assert from 'node:assert/strict';
import test from 'node:test';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { shellInventory, withIntegrity } from '../scripts/shell-integrity.mjs';
import { withPinnedCandidate } from '../scripts/static-rollback.mjs';

const WEB=fileURLToPath(new URL('../web/',import.meta.url));
const CURRENT=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
const inventory=shellInventory(CURRENT,WEB);
const resolveFile=(root,path)=>readFileSync(join(root,path.endsWith('/') ? path+'index.html' : path));
const asBytes=async response=>Buffer.from(await response.arrayBuffer());

// This host executes the repository worker and, optionally, the reviewed historical worker.
// Response bodies, streams and Web Crypto are real. Storage, lifecycle and fetch are local mocks.
function host(scope='/lab/') {
  const base='https://example.org'+scope;
  const prefix='cerebro-shell:'+scope+':';
  const records=new Map(), requested=[], deleted=[];
  const opened=[], enumerated=[], matches=[];
  const registration={active:null,waiting:null};
  const network={root:WEB,online:true,override:null,quota:false,max:0,inflight:0};
  const urlOf=req=>typeof req==='string' ? req : req.url;
  async function fetch(req,options) {
    const url=urlOf(req);
    assert.ok(url.startsWith(base));
    const path=url.slice(base.length);
    requested.push(url);
    network.max=Math.max(network.max,++network.inflight);
    try {
      await Promise.resolve();
      if (!network.online) throw Error('offline');
      if (options) {
        assert.equal(options.cache,'no-store');
        assert.equal(options.mode,'same-origin');
        assert.equal(options.redirect,'error');
      }
      if (network.override) {
        const response=network.override(path);
        if (response) return response;
      }
      assert.ok(/^[a-zA-Z0-9_./-]+$/.test(path) && !path.includes('..'));
      try { return new Response(resolveFile(network.root,path)); }
      catch (error) {
        if (error.code==='ENOENT') return new Response(null,{status:404});
        throw error;
      }
    } finally { network.inflight--; }
  }
  const caches={
    keys:async()=>{ enumerated.push('keys'); return [...records.keys()]; },
    delete:async key=>{ deleted.push(key); return records.delete(key); },
    async match(req,{cacheName}={}) {
      const url=urlOf(req);
      matches.push({url,cacheName});
      const bytes=records.get(cacheName)?.get(url);
      if (bytes instanceof Error) throw bytes;
      if (bytes) return new Response(bytes);
    },
    open:async key=>{
      opened.push(key);
      if (!records.has(key)) records.set(key,new Map());
      const entries=records.get(key);
      return {
        async addAll(urls) { // Used only by the pinned historical snapshot.
          const batch=await Promise.all(urls.map(async url=>[url,await asBytes(await fetch(url))]));
          for (const [url,bytes] of batch) entries.set(url,bytes);
        },
        async put(req,response) {
          if (network.quota) throw Error('quota');
          entries.set(urlOf(req),await asBytes(response));
        },
        async match(req) {
          const bytes=entries.get(urlOf(req));
          if (bytes) return new Response(bytes);
        },
      };
    },
  };
  function worker(source=CURRENT) {
    const hooks={}, calls=[];
    const self={registration,location:new URL('sw.js',base),
      addEventListener(name,fn) { hooks[name]=fn; },
      async skipWaiting() { calls.push('skip'); },
      clients:{ async claim() { calls.push('claim'); } },
    };
    new Script(source,{filename:'sw.js'}).runInNewContext({
      self,caches,fetch,URL,TextEncoder,Response,crypto:webcrypto,
    },{timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
    function event(name) {
      let pending;
      hooks[name]({waitUntil(promise) { pending=promise; }});
      assert.ok(pending);
      return pending;
    }
    async function request(path,{mode='cors',method='GET'}={}) {
      let pending;
      hooks.fetch({request:{url:new URL(path,base).href,mode,method},respondWith(res) { pending=res; }});
      return pending;
    }
    async function message(data,{count=1,origin=new URL(base).origin}={}) {
      const pending=[], replies=[], closed=[];
      const ports=Array.from({length:count},(_,i)=>({
        postMessage(report) { replies.push(structuredClone(report)); },
        close() { closed.push(i); },
      }));
      hooks.message({data,ports,origin,waitUntil(work) { pending.push(work); }});
      await Promise.all(pending);
      return {waits:pending.length,replies,closed};
    }
    return {calls,event,request,message};
  }
  const keys=()=>[...records.keys()].filter(key=>key.startsWith(prefix));
  const current=()=>records.get(keys().find(key=>key.endsWith(':'+inventory.sha256)));
  return {base,prefix,registration,records,keys,current,network,worker,deleted,requested,opened,enumerated,matches};
}

test('offline shell checks ignore unrelated, cross-origin and incorrectly ported messages',async()=>{
  const h=host(), worker=h.worker(), check={type:'cerebro-check-shell-v1'};
  for (const [data,options] of [[null],[{type:'other'}],[check,{count:0}],[check,{count:2}],
    [check,{origin:'https://elsewhere.invalid'}]]) {
    assert.deepEqual(await worker.message(data,options),{waits:0,replies:[],closed:[]});
  }
  assert.deepEqual([...h.matches,...h.opened,...h.enumerated,...h.deleted,...h.requested,...worker.calls],[]);
});

test('offline shell checks share concurrent scans and only report counts from the pinned cache',async()=>{
  const h=host('/CERBRO-OS/web/'), worker=h.worker(), check={type:'cerebro-check-shell-v1'};
  h.network.online=false;
  const version=CURRENT.match(/const VERSION = CACHE_PREFIX \+ '([^']+)'/)[1];
  const cacheName=h.prefix+version+':'+inventory.sha256;
  const entries=new Map(Object.keys(inventory.map).map(path=>[h.base+path.slice(1),resolveFile(WEB,path.slice(1))]));
  const urls=[...entries.keys()], total=urls.length;
  // Keep a complete older cache to catch unscoped lookups and fallbacks.
  h.records.set(h.prefix+'previous',new Map(entries));
  h.records.set(cacheName,entries);
  entries.set(h.base+'uploads/private.edf',Buffer.from('unlisted'));
  async function scan({missing=0,rejected=0,unreadable=0}={},clients=1) {
    const report={type:'cerebro-shell-report-v1',version,digest:inventory.sha256,total,
      verified:total-missing-rejected-unreadable,missing,rejected,unreadable};
    const results=await Promise.all(Array.from({length:clients},()=>worker.message(check)));
    for (const result of results) assert.deepEqual(result,{waits:1,replies:[report],closed:[0]});
    assert.deepEqual(h.matches.splice(0).sort((a,b)=>a.url.localeCompare(b.url)),
      urls.map(url=>({url,cacheName})).sort((a,b)=>a.url.localeCompare(b.url)));
    assert.deepEqual([...h.opened,...h.enumerated,...h.deleted,...h.requested,...worker.calls],[]);
  }
  await scan({},2);
  entries.delete(urls[0]);
  const changed=Buffer.from(entries.get(urls[1]));
  changed[0]^=1; // A same-size change must fail the digest check.
  entries.set(urls[1],changed);
  entries.set(urls[2],Error('private storage detail'));
  entries.set(urls[3],entries.get(urls[3]).subarray(1));
  await scan({missing:1,rejected:2,unreadable:1});
  assert.ok(!entries.has(urls[0]));
  assert.equal(entries.get(urls[1]),changed);
  h.records.delete(cacheName);
  await scan({missing:total});
  assert.deepEqual([...h.records.keys()],[h.prefix+'previous']);
});

test('offline install bounds fetches, cleans partial caches, waits for active clients and retries all routes',async()=>{
  assert.ok(withIntegrity(CURRENT,WEB)===CURRENT,'Regenerate offline digests after changing shell files');
  const h=host(), {records,registration,network,requested}=h;
  const old=h.prefix+'active', other=['cerebro-shell:/other/:old','cerebro-models-local','cerebro-0.1.2'];
  for (const key of [old,...other]) records.set(key,new Map([['probe','keep']]));
  registration.active={};
  const next=h.worker();
  network.override=path=>{ if (path==='lib/continuity-review.mjs') throw Error('interrupted'); };
  await assert.rejects(next.event('install'),/interrupted/);
  assert.equal(network.inflight,0);
  assert.deepEqual(next.calls,[]);
  assert.deepEqual(h.keys(),[old]);
  assert.equal(h.deleted.length,1);
  assert.ok(h.deleted[0].endsWith(':'+inventory.sha256));
  network.override=null;
  requested.length=0;
  await next.event('install');
  assert.deepEqual(next.calls,[]);
  assert.equal(network.max,8);
  assert.equal(new Set(requested).size,requested.length);
  assert.equal(requested.length,Object.keys(inventory.map).length);
  assert.ok(requested.length>100);
  assert.equal(h.current().size,requested.length);
  assert.equal(records.get(old).get('probe'),'keep');
  for (const path of ['app/js/views/team-replays.mjs','lib/sleep-review.mjs','app/js/views/sleep-review.mjs','lib/brainvision-order.mjs',
    'lib/offline-check.mjs',
    'lib/lesion-masks.mjs',
    'lib/chb-signal-evidence.mjs',
    'lib/connectome-contrasts-evidence.mjs',
    'lib/models/installation.mjs',
    'lib/vascular-review-worker.mjs',
    'lib/continuity-review.mjs',
    'app/js/views/continuity-review.mjs',
    'lib/vascular-review.mjs',
    'app/js/views/vascular-review.mjs',
    'lib/oncology-review.mjs',
    'app/js/views/oncology-review.mjs',
    'lib/sleep-transitions.mjs',
    'lib/sleep-transitions-evidence.mjs',
    'app/js/views/sleep-transitions.mjs',
    'lib/table-replay.mjs',
    'lib/table-replay-worker.mjs',
    'app/js/views/lab/recipes.mjs',
    'lib/signed-review.mjs',
    'lib/review-project.mjs',
    'app/js/review-key.mjs',
    'app/js/views/paired-screening.mjs',
    'app/js/views/signed-review.mjs',
    'app/js/views/project-bundle.mjs',
    'lib/project-bundle.mjs',
    'lib/state-replay.mjs','app/js/views/state-replay.mjs',
    'lib/session-repeatability.mjs',
    'app/js/views/session-repeatability.mjs',
    'lib/pediatric-review.mjs',
    'app/js/views/pediatric-review.mjs',
    'lib/longitudinal-review.mjs',
    'lib/longitudinal-review-evidence.mjs',
    'app/js/views/longitudinal-review.mjs',
    'lib/event-review.mjs', 'app/js/views/event-review.mjs', 'lib/eeg-routing.mjs', 'lib/eeg-reliability-evidence.mjs','app/js/views/signal-audit.mjs']) {
    assert.ok(requested.includes('https://example.org/lab/' + path),path);
  }
  // No third cache while an earlier update waits for the last controlled window.
  registration.waiting={};
  const third=h.worker();
  requested.length=0;
  await assert.rejects(third.event('install'),/still waiting/);
  assert.equal(requested.length,0);
  assert.deepEqual(third.calls,[]);
  assert.equal(h.keys().length,2);
  registration.waiting=null;
  await next.event('activate');
  assert.deepEqual(next.calls,['claim']);
  assert.deepEqual(h.deleted.slice(1),[old]);
  for (const key of other) assert.equal(records.get(key).get('probe'),'keep');
});

test('bad inventory, failed writes and wrong 200 bodies never complete offline installation',async()=>{
  const h=host();
  const corrupt=CURRENT.replace(inventory.sha256,'0'.repeat(64));
  await assert.rejects(h.worker(corrupt).event('install'),/inventory/);
  assert.equal(h.requested.length,0);
  const bad=Buffer.from(resolveFile(WEB,'app/js/preload.mjs'));
  bad[0]^=1;
  for (const [body,status,err] of [[bad,200,/digest/],[bad.subarray(1),200,/digest/],
    [Buffer.concat([bad,bad]),200,/size/],[bad,206,/unavailable/],[bad,404,/unavailable/]]) {
    h.network.override=path=>path==='app/js/preload.mjs' && new Response(body,{status});
    const next=h.worker();
    await assert.rejects(next.event('install'),err);
    assert.deepEqual(next.calls,[]);
    assert.deepEqual(h.keys(),[]);
  }
  h.network.override=null;
  h.network.quota=true;
  await assert.rejects(h.worker().event('install'),/quota/);
  assert.deepEqual(h.keys(),[]);
});

test('pinned responses reject drift, repair bad cache bytes and leave unrelated requests alone',async()=>{
  const h=host(), current=h.worker();
  const path='app/js/main.mjs', body=resolveFile(WEB,path);
  await current.event('install');
  await current.event('activate');
  h.requested.length=0;
  h.network.override=()=>new Response('a different release');
  assert.deepEqual(await asBytes(await current.request(path+'?probe=1')),body);
  assert.deepEqual(h.requested,[]);
  // A failed reinstall with identical asset digests must not remove the active cache.
  await assert.rejects(h.worker().event('install'),/digest|size/);
  assert.deepEqual(h.current().get(h.base+path),body);
  h.current().set(h.base+path,Buffer.from('bad'));
  assert.equal((await current.request(path)).type,'error');
  h.network.override=null;
  assert.deepEqual(await asBytes(await current.request(path)),body);
  assert.deepEqual(h.current().get(h.base+path),body);
  h.network.online=false;
  assert.deepEqual(await asBytes(await current.request('app/no-file',{mode:'navigate'})),resolveFile(WEB,'app/'));
  for (const file of ['app/js/unknown.mjs','lib/new.mjs']) assert.equal((await current.request(file)).type,'error');
  assert.equal((await current.request('app/js/unknown.mjs',{mode:'navigate'})).type,'error');
  for (const file of ['api/status','vendor/inference.mjs','uploads/file.edf','https://elsewhere.invalid/app/','/app/'])
    assert.equal(await current.request(file),undefined);
  assert.equal(await current.request('app/',{method:'POST'}),undefined);
  h.current().delete(h.base+path);
  assert.equal((await current.request(path)).type,'error');
});

test('upgrade from the pinned 1.61.0 static tree rejects stale content and survives origin rollback',
  {skip:process.env.CEREBRO_STATIC_REHEARSAL==='1' ? false : 'Set CEREBRO_STATIC_REHEARSAL=1 with historical web trees'},async()=>{
    await withPinnedCandidate(async prior=>{
      const changed='app/js/views/research-labs.mjs', added='lib/sleep-transitions.mjs';
      assert.ok(!resolveFile(WEB,changed).equals(resolveFile(prior.dir,changed)));
      assert.ok(!prior.files.has(added));
      for (const scope of ['/','/CERBRO-OS/web/']) {
        const h=host(scope), {records,registration,network}=h;
        const old=h.worker(prior.worker), oldKey=h.prefix+prior.pin.version;
        network.root=prior.dir;
        await old.event('install');
        await old.event('activate');
        assert.deepEqual(old.calls,['skip','claim']);
        assert.equal(records.get(oldKey).size,prior.coverage.shell.size);
        registration.active={};
        network.root=WEB;
        network.override=path=>path===changed && new Response(resolveFile(prior.dir,path));
        await assert.rejects(h.worker().event('install'),/digest|size/);
        assert.deepEqual(h.keys(),[oldKey]);
        network.online=false;
        assert.deepEqual(await asBytes(await old.request(changed)),resolveFile(prior.dir,changed));
        network.online=true;
        network.override=null;
        const update=h.worker();
        await update.event('install');
        assert.deepEqual(update.calls,[]);
        assert.ok(records.has(oldKey));
        await update.event('activate');
        assert.deepEqual(update.calls,['claim']);
        assert.ok(!records.has(oldKey));
        // Roll the origin back first. The installed generation still serves its own verified content.
        network.root=prior.dir;
        h.requested.length=0;
        for (const file of [changed,added])
          assert.deepEqual(await asBytes(await update.request(file)),resolveFile(WEB,file));
        network.online=false;
        for (const url of Object.keys(inventory.map)) {
          const file=url.slice(1);
          assert.deepEqual(await asBytes(await update.request(file)),resolveFile(WEB,file));
        }
        assert.equal(h.requested.length,0);
      }
    });
  });
