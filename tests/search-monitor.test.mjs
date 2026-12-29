import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, normalize, SCHEMA } from '../web/app/js/store.mjs';
import { projectForSync, projectFingerprint } from '../web/app/js/sync-project.mjs';
import {
  MAX_MONITORS, MAX_NOTICES, MonitorError, SEARCH_PAGE_LIMIT, SEARCH_PAGE_SIZE,
  acknowledgeMonitoring, clearMonitoring, readMonitoring, refreshMonitoring,
  searchSignature, searchSpec, sourceRecordURL, unreadNotices,
} from '../web/lib/search-monitor.mjs';

const now = () => '2026-01-05T12:00:00.000Z';
const instant = {now, pause:async () => {}};
function project(sources=['pubmed']) {
  const p = newProject('Generated project');
  p.searches = [{id:'watch-1',query:'NEVER STORE THIS QUERY',opts:{since:'2020',openOnly:true,sort:'date'},
    sources,lastCount:99,knownKeys:['MED:999'],totals:{PubMed:999},newSinceLast:7}];
  p.identified = {existing:{totals:{PubMed:1}}};
  p.papers = [{key:'MED:12',title:'Saved first',url:'https://pubmed.ncbi.nlm.nih.gov/12/'}];
  p.screening = {'MED:12':{decision:'include'}};
  return p;
}
const article = (n,fields={}) => ({key:'MED:'+n, title:'Study '+n, authors:'Generated author',
  year:'2025', pmid:String(n),journal:'Generated journal',doi:'10.1000/test'+n, type:'article',...fields});
const trial = (id,status) => ({key:'NCT:NCT'+String(id).padStart(8,'0'),title:'Trial '+id,type:'trial',
  extra:{status,conditions:['one','two'],enrollment:15}});
const rows = (n,start=1) => Array.from({length:n},(_,i)=>article(i+start));
const page = (records,total=records.length,next=null) => ({records,total,next});
const response = (...pages) => async () => {
  const next = pages.shift();
  if (next instanceof Error) throw next;
  assert.ok(next,'Unexpected request');
  return next;
};
async function run(p,clients,options=instant,id='watch-1') {
  const previous = structuredClone(p);
  const result = await refreshMonitoring(p,id,clients,options);
  assert.deepEqual(p,previous);
  p.searchMonitoring = result.state;
  return result;
}

test('first source observations are independent of legacy knownKeys and of other index rows', async () => {
  const p = project(['pubmed','europepmc','ctgov']);
  const initial = structuredClone(p), before = await projectFingerprint(p);
  const first = await run(p,{pubmed:response(page([article(12),article(13)])),
    europepmc:response(page([article(12)])), ctgov:response(page([trial(1,'RECRUITING')]))});
  assert.equal(first.added,0);
  const next = await run(p,{pubmed:response(page([article(12,{year:'2026'}),article(14)])),
    europepmc:response(page([article(12)])), ctgov:response(page([trial(1,'WITHDRAWN')]))});
  assert.equal(next.added,4);
  assert.deepEqual(next.watch.notices.map(n=>[n.source,n.key,n.kind]), [
    ['pubmed','MED:12','changed'],['pubmed','MED:14','new'],['pubmed','MED:13','absent'],
    ['ctgov','NCT:NCT00000001','withdrawn']]);
  assert.equal(next.watch.notices[3].previousStatus,'RECRUITING');
  assert.equal(unreadNotices(next.watch),4);
  assert.deepEqual(projectForSync(p),projectForSync(initial));
  assert.equal(await projectFingerprint(p),before);
  assert.deepEqual(normalize({schema:SCHEMA,projects:[p],activeProjectId:p.id}).projects[0].searchMonitoring,
    p.searchMonitoring);
  assert.deepEqual(Object.fromEntries(Object.entries(p).filter(([key]) => key !== 'searchMonitoring')),initial);
});

test('explicit withdrawal requires a trial registry change, including while results are limited', async () => {
  const p = project(['ctgov']);
  await run(p,{ctgov:response(page([trial(2,'SUSPENDED'),trial(1,'WITHDRAWN')]))});
  const records = Array.from({length:60},(_,i) => trial(i+1,'WITHDRAWN'));
  const cap = await run(p,{ctgov:response(page(records.slice(0,20),120,'p2'),
    page(records.slice(20,40),120,'p3'),page(records.slice(40),120,'p4'))});
  assert.equal(cap.watch.notices.filter(n=>n.kind === 'withdrawn').length,1);
  assert.equal(cap.watch.notices.find(n=>n.kind === 'withdrawn').key,'NCT:NCT00000002');
  assert.ok(cap.watch.notices.filter(n=>n.kind==='entered').every(n=>n.status==='WITHDRAWN'));
  const back = await run(p,{ctgov:response(page([trial(2,'WITHDRAWN')]))});
  assert.equal(back.added,1);
  assert.equal(back.watch.notices[0].kind,'absent');
  assert.equal(back.watch.notices[0].key,'NCT:NCT00000001');
});

test('an unknown earlier status supplies no evidence of a transition into withdrawal', async () => {
  const p=project(['ctgov']);
  await run(p,{ctgov:response(page([trial(1,undefined)]))});
  const result=await run(p,{ctgov:response(page([trial(1,'WITHDRAWN'),trial(2,'WITHDRAWN')]))});
  assert.deepEqual(result.watch.notices.map(n=>n.kind),['changed','new']);
  const altered=structuredClone(result.state);
  altered.watches[0].notices[0].kind='withdrawn';
  assert.throws(()=>readMonitoring({searchMonitoring:altered}),MonitorError);
});

test('malformed records, ambiguous empty responses, failed pages and drifting totals retain the last complete set', async () => {
  const p=project();
  const first=await run(p,{pubmed:response(page([article(1),article(12)]))});
  const prior = first.watch.sources[0].complete;
  for (const [expected,...pages] of [
    ['empty',page([])],['unavailable',new Error('LEAK-token')],['invalid',{total:3,records:[]}],
    ['invalid',page([article('undefined')])],['invalid',page([article(12)],-1)],
    ['invalid',page([article(12)],0)],['invalid',page([article(1,{title:{}})])],
    ['invalid',page(rows(21))],['invalid',page(new Array(3),3)],['duplicates',page([article(1),article(1)])],
    ['incomplete',page(rows(19),22,20)],['incomplete',page(rows(20),22,null)],
    ['incomplete',page(rows(20),22,30)],['missing-page',page(rows(20),22,20),new Error('LEAK-token')],
    ['unstable-total',page(rows(20),22,20),page(rows(3,21),23)],
    ['duplicates',page(rows(20),22,20),page([article(20),article(21)],22)],
  ]) {
    const result=await run(p,{pubmed:response(...pages)});
    assert.equal(result.added,0);
    assert.equal(result.watch.sources[0].status,expected);
    assert.deepEqual(result.watch.sources[0].complete,prior);
    assert.doesNotMatch(JSON.stringify(result),/LEAK/);
  }
  const complete = await run(p,{pubmed:response(page([article(1)]))});
  assert.equal(complete.watch.notices[0].kind,'absent');
  assert.equal(complete.watch.notices[0].key,'MED:12');
});

test('pagination uses only saved options and source-specific offsets, cursors and opaque tokens', async () => {
  const p=project(['europepmc','ctgov','pubmed']);
  const messages=[],seen=[],pauses=[];
  const client = source => async (query,options) => {
    const calls = seen.filter(e=>e.source === source).length;
    seen.push({source,query,options});
    const list=source==='ctgov'?Array.from({length:21},(_,i)=>trial(i+1,'OPEN')):rows(21);
    return calls ? page(list.slice(20),21) : page(list.slice(0,20),21,source==='pubmed'?20:'TOKEN-'+source);
  };
  const result=await run(p,Object.fromEntries(p.searches[0].sources.map(s=>[s,client(s)])),
    {now,progress:(source,n)=>messages.push([source,n]),pause:async ms=>pauses.push(ms)});
  assert.equal(result.added,0);
  assert.equal(seen.length,6);
  assert.deepEqual(pauses,[800]);
  for (const [i,{source,query,options}] of seen.entries()) {
    assert.equal(query,p.searches[0].query);
    assert.deepEqual(messages[i],[source,i%2+1]);
    const expected={...p.searches[0].opts,pageSize:20};
    if (i%2) expected[{pubmed:'start',europepmc:'cursor',ctgov:'token'}[source]]=source==='pubmed'?20:'TOKEN-'+source;
    assert.deepEqual(options,expected);
  }
  assert.doesNotMatch(JSON.stringify(result.state),/TOKEN-|NEVER STORE/);
  assert.ok(result.watch.sources.every(s=>s.status==='complete' && s.seen===21 && s.pages===2));
});

test('capped windows never lose a complete reference or imply removal, and a terminal cursor needs confirmation', async () => {
  const p=project(['europepmc']);
  const first=await run(p,{europepmc:response(page([article(999)],1,'extra'),page([],1))});
  assert.equal(first.watch.sources[0].status,'complete');
  const cap=()=>response(page(rows(20),200,'two'),page(rows(20,21),200,'three'),page(rows(20,41),200,'four'));
  const limited=await run(p,{europepmc:cap()});
  assert.equal(limited.watch.sources[0].seen,SEARCH_PAGE_SIZE*SEARCH_PAGE_LIMIT);
  assert.ok(limited.watch.notices.every(n=>n.kind==='entered'));
  assert.equal(limited.watch.sources[0].status,'window');
  assert.equal((await run(p,{europepmc:cap()})).added,0);
  const loop=await run(p,{europepmc:response(page(rows(20),100,'two'),page(rows(20,21),100,'two'))});
  assert.equal(loop.watch.sources[0].status,'incomplete');
  assert.equal(loop.added,0);
  const final=await run(p,{europepmc:response(page([article(1)]))});
  assert.equal(final.added,1);
  assert.equal(final.watch.notices[0].kind,'absent');
  assert.equal(final.watch.notices[0].key,'MED:999');
});

test('metadata excludes citation churn and normalizes whitespace but detects changes beyond the display title', async () => {
  const p=project(), title='A'.repeat(300);
  const one={title,doi:'10.1/ABC',url:'https://untrusted.invalid/TOKEN',abstract:'SECRET',authors:'Removed Author',
    extra:{pubTypes:['Trial','Report'],note:'INTERNAL'},citedBy:3};
  await run(p,{pubmed:response(page([article(42,one)]))});
  const two={...one,title:title+'  ',doi:'10.1/abc',extra:{pubTypes:['Report','Trial']},citedBy:400};
  assert.equal((await run(p,{pubmed:response(page([article(42,two)]))})).added,0);
  const result=await run(p,{pubmed:response(page([article(42,{...two,title:title+'!'} )]))});
  assert.equal(result.added,1);
  assert.equal(result.watch.notices[0].title.length,240);
  assert.doesNotMatch(JSON.stringify(result),/untrusted|TOKEN|Removed Author|SECRET|INTERNAL|NEVER STORE|10\.1\//);
});

test('mixed outages leave other sources usable and unread notices survive subsequent refresh and reload', async () => {
  const p=project(['pubmed','ctgov']);
  await run(p,{pubmed:response(page([article(1)])),ctgov:response(new Error())});
  const next=await run(p,{pubmed:response(page([article(1),article(2)])),ctgov:response(page([trial(1,'OPEN')]))});
  assert.equal(next.added,1);
  const retry=await run(p,{pubmed:response(new Error()),ctgov:response(page([trial(1,'OPEN')]))});
  assert.equal(retry.added,0);
  assert.equal(unreadNotices(retry.watch),1);
  p.searchMonitoring=acknowledgeMonitoring(p,'watch-1');
  assert.equal(unreadNotices(readMonitoring(p).watches[0]),0);
  assert.equal(readMonitoring(p).watches[0].notices.length,1);
  p.searchMonitoring=clearMonitoring(p,'watch-1');
  assert.deepEqual(readMonitoring(p).watches,[]);
  assert.equal(p.searches.length,1);
});

test('unknown clients, duplicate definitions, configuration drift and project switches never commit a response', async () => {
  const p=project(['pubmed','ctgov']);
  const before=await run(p,{pubmed:response(page([article(1)])),ctgov:response(page([]))});
  const s = p.searches[0];
  assert.equal(await searchSignature({...s,sources:[...s.sources].reverse()}),before.watch.signature);
  for (const value of [{...s,query:''},{...s,query:'x'.repeat(501)},{...s,opts:{...s.opts,custom:'token'}},
                       {...s,sources:['constructor']},{...s,sources:['pubmed','pubmed']},{...s,opts:{...s.opts,since:2025}}]) {
    assert.throws(()=>searchSpec(value),MonitorError);
  }
  let calls=0;
  const client=async ()=>{ calls++; return page([article(1)]); };
  s.query='Changed definition';
  await assert.rejects(refreshMonitoring(p,s.id,{pubmed:client,ctgov:client},instant),/changed/);
  assert.equal(calls,0);
  s.query='NEVER STORE THIS QUERY';
  p.searches.push({...s});
  await assert.rejects(refreshMonitoring(p,s.id,{pubmed:client,ctgov:client},instant),/unambiguous/);
  p.searches.pop();
  let active=true;
  await assert.rejects(refreshMonitoring(p,s.id,{pubmed:async()=>{active=false;return page(rows(20),22,20);},ctgov:client},
    {...instant,active:()=>active}),/discarded/);
  assert.equal(calls,0);
  assert.deepEqual(p.searchMonitoring,before.state);
});

test('bounded notice history reports older unread items and never silently discards another search', async () => {
  const p=project();
  const many = i => response(page(rows(20,i),60,20),page(rows(20,i+20),60,40),page(rows(20,i+40),60));
  for (const i of [1,101,201]) await run(p,{pubmed:many(i)});
  const w=readMonitoring(p).watches[0];
  assert.equal(w.notices.length,MAX_NOTICES);
  assert.equal(w.olderUnread,240-MAX_NOTICES);
  assert.equal(unreadNotices(w),240);
  p.searchMonitoring=acknowledgeMonitoring(p,'watch-1');
  assert.equal(unreadNotices(p.searchMonitoring.watches[0]),0);
  for (let i=2; i<=MAX_MONITORS+1; i++) {
    const id='watch-'+i;
    p.searches.push({...p.searches[0],id});
    if (i<=MAX_MONITORS) await run(p,{pubmed:response(page([article(1)]))},instant,id);
    else await assert.rejects(refreshMonitoring(p,id,{pubmed:response(page([]))},instant),/Clear/);
  }
  assert.equal(p.searchMonitoring.watches.length,MAX_MONITORS);
});

test('stored links are reconstructed only from supported identifiers and malformed backups are refused', async () => {
  assert.equal(sourceRecordURL('pubmed','MED:123'),'https://pubmed.ncbi.nlm.nih.gov/123/');
  assert.equal(sourceRecordURL('ctgov','NCT:NCT12345678'),'https://clinicaltrials.gov/study/NCT12345678');
  assert.equal(sourceRecordURL('europepmc','PPR:PPR123'),'https://europepmc.org/article/PPR/PPR123');
  for (const key of ['javascript:x','MED:../x','MED:user@example.invalid','MED:undefined','MED:1?key','MED:1"']) {
    assert.equal(sourceRecordURL('europepmc',key),null);
  }
  const p=project();
  await run(p,{pubmed:response(page([article(1)]))});
  for (const change of [s=>s.watches.push(s.watches[0]),s=>s.watches[0].url='dangerous',
    s=>s.watches[0].sources[0].complete.records[0].key='MED:../x',
    s=>s.watches[0].sources[0].complete.records[0].hash='unknown']) {
    const state=structuredClone(p.searchMonitoring);
    change(state);
    assert.throws(()=>readMonitoring({searchMonitoring:state}),MonitorError);
  }
});
