import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connectivity } from '../web/lib/connectivity.mjs';
import { reviewSessions, SESSION_HEADER, SESSION_LIMITS } from '../web/lib/session-review.mjs';
import { sessionPanel, sessionSummary } from '../web/app/js/views/session-review.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
const bytes=s=>new TextEncoder().encode(s);
const almost=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,String(a)+' differs from '+b);
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;

function scan(id,s,uniform=false) {
  const wave=['roi_hiddenone,roi_hiddentwo,roi_hiddenthree,confound_physio_secret,keep'];
  for(let j=0;j<80;j++) {
    const a=Math.cos((id+.9)*.11*j+s*.15);
    const b=Math.sin((id+2)*.07*j+s);
    const c=Math.sin(j*.61+s*.7);
    const keep=uniform?1:Number((j+s)%(6+id%4)!==0);
    wave.push([a+b*.1,b+a*.2,c+(s%2?-.85:.85)*a,Math.cos(.31*j),keep].join(','));
  }
  return wave.join('\n');
}

function fixture(sizes=[2,3,2,2,3,1],group=0,uniform=false) {
  const records=[];
  for(const [i,n] of sizes.entries()) for(let j=0;j<n;j++) {
    const id=i+group*10;
    const file='privatefile_'+id+'_'+j+'.csv',raw=scan(id,j,uniform);
    const item={person:'subject_'+id,session:'visit_'+j,site:'privatesite'+group,scanner:'magnet'+group,file,
      sha256:sha(raw),recordingSha256:sha('acquisition-'+file),atlasSha256:sha('atlas'),
      processingSha256:sha('processing'),censorSha256:sha('censor'),trMs:2100,physiology:'columns'};
    records.push({raw,item});
  }
  return records;
}

const manifest=records=>bytes([SESSION_HEADER,...records.map(r=>SESSION_HEADER.split(',').map(k=>r.item[k]).join(','))].join('\n')+'\n');
const files=records=>records.map(({raw,item})=>new File([raw],item.file));
const run=(records,opts)=>reviewSessions(manifest(records),files(records).reverse(),opts);
function replace(rec,text) {
  rec.raw=text;
  rec.item.sha256=sha(text);
}

// Direct session-pair enumeration, without using the production centroid formula.
function brute(records,matched=false) {
  const groups=new Map();
  for(const r of records) {
    if(!groups.has(r.item.person)) groups.set(r.item.person,[]);
    groups.get(r.item.person).push(r.raw);
  }
  const repeated=[...groups.values()].filter(x=>x.length>1);
  const halves=repeated.flat().map(x=>connectivity(x).halves);
  const minima=[0,1].map(i=>Math.min(...halves.map(row=>row[i])));
  const data=repeated.map(ss=>ss.map(text=>{
    if(!matched) return connectivity(text).values;
    const [header,...rows]=text.split('\n'),selected=[];
    for(const half of [0,1]) {
      const retained=rows.map((_,i)=>i).filter(i=>Math.floor(2*i/rows.length)===half&&rows[i].endsWith('1'));
      for(let j=0;j<minima[half];j++) selected.push(retained[Math.floor((2*j+1)*retained.length/(2*minima[half]))]);
    }
    const reduced=[header,...rows.map((v,i)=>v.slice(0,-1)+Number(selected.includes(i)))].join('\n');
    return connectivity(reduced).values;
  }));
  const mse=(a,b)=>avg(a.map((x,j)=>(x-b[j])**2));
  const within=data.map(person=>avg(person.flatMap((a,i)=>person.slice(0,i).map(b=>mse(a,b)))));
  const between=data.map(person=>data.map(other=>avg(person.flatMap(a=>other.map(b=>mse(a,b))))));
  return ids=>{
    const w=avg(ids.map(i=>within[i]));
    const b=avg(ids.flatMap((i,k)=>ids.slice(0,k).filter(j=>j!==i).map(j=>between[i][j])));
    return {w,b,contrast:1-w/b};
  };
}

function interval(xs) {
  const sorted=xs.slice().sort((a,b)=>a-b);
  return [.025,.975].map(q=>{
    const k=q*(xs.length-1),i=Math.floor(k);
    return sorted[i]*(1+i-k)+sorted[i+1]*(k-i);
  });
}

test('Variable session counts agree with explicit within and cross-person loops and all paired resamples',async()=>{
  const data=fixture(),progress=[];
  const r=await run(data,{onProgress:(i,n)=>progress.push([i,n])});
  assert.deepEqual(progress.at(-1),[25,25]);
  assert.equal(r.analyzedPeople,5);
  assert.equal(r.repeatedPeople,5);
  assert.equal(r.people,6);
  assert.equal(r.analyzedScans,12);
  assert.equal(r.frames,80);
  assert.equal(r.regions,3);
  assert.equal(r.physiologicalColumns,1);
  assert.equal(r.trMs,2100);
  const g=r.strata[0];
  assert.equal(g.withinPairs,9);
  assert.equal(g.personPairs,10);
  assert.equal(g.crossPersonScanPairs,57);
  assert.equal(g.matchedResidualDf,g.matchedPerHalf[0]+g.matchedPerHalf[1]-3);
  assert.deepEqual(g.estimates,r.pooled);
  const all=brute(data),matched=brute(data,true);
  const original=[0,1,2,3,4];
  for(const [computed,fn] of [[r.pooled.allRetained,all],[r.pooled.matchedCount,matched]]) {
    const point=fn(original);
    almost(computed.withinMse,point.w);
    almost(computed.betweenMse,point.b);
    almost(computed.contrast,point.contrast);
  }
  assert.ok(r.pooled.allRetained.contrast<0);
  const a=[],b=[];
  let x=420713;
  while(a.length<2000) {
    const sample=[];
    for(let j=0;j<5;j++) {
      x^=x<<13; x^=x>>>17; x^=x<<5;
      sample.push(((x>>>0)-1)%5);
    }
    if(new Set(sample).size===1) continue;
    a.push(all(sample).contrast);
    b.push(matched(sample).contrast);
  }
  const difference=a.map((v,i)=>b[i]-v);
  for(const [computed,values] of [[r.pooled.allRetained,a],[r.pooled.matchedCount,b],[r.pooled.matchedMinusAll,difference]])
    interval(values).forEach((x,i)=>almost(x,computed.conditional95[i]));
  assert.deepEqual(await run(data.slice().reverse()),r);
  assert.match(sessionPanel(r),/larger than between-person/);
  assert.match(sessionPanel(r,'group-1'),/9 within-person scan pairs/);
  assert.match(sessionSummary(r),/All eligible groups/);
  assert.throws(()=>sessionPanel(r,'group-2'));
  assert.throws(()=>sessionPanel(r,'__proto__'));
});

test('Groups are isolated and receive equal weights on MSE before calculating the ratio',async()=>{
  const r=await run([...fixture(),...fixture([3,2,2,2,2,2,2],1),...fixture([2,1],2)]);
  assert.equal(r.groups,3);
  assert.equal(r.eligibleGroups,2);
  assert.equal(r.analyzedPeople,12);
  assert.equal(r.repeatedPeople,13);
  assert.equal(r.strata[2].eligible,false);
  assert.ok(!Object.hasOwn(r.strata[2],'estimates'));
  assert.throws(()=>sessionPanel(r,'group-3'));
  for(const branch of ['allRetained','matchedCount']) {
    const rows=r.strata.slice(0,2).map(g=>g.estimates[branch]);
    const w=avg(rows.map(x=>x.withinMse)),b=avg(rows.map(x=>x.betweenMse));
    almost(r.pooled[branch].withinMse,w);
    almost(r.pooled[branch].betweenMse,b);
    almost(r.pooled[branch].contrast,1-w/b);
  }
});

test('No censor loss gives the same matched estimates and preserves format-independent support',async()=>{
  const records=fixture([2,2,2,2,2],0,true);
  const baseline=await run(records);
  assert.deepEqual(baseline.pooled.allRetained,baseline.pooled.matchedCount);
  assert.deepEqual(baseline.pooled.matchedMinusAll,{contrast:0,conditional95:[0,0]});
  const first=records[0];
  first.item.file='changed.tsv';
  replace(first,first.raw.replaceAll(',','\t').replaceAll('\n','\r\n'));
  assert.deepEqual(await run(records),baseline);
});

test('Sparse groups retain coverage only and do not release any fingerprints, identifiers or raw data',async()=>{
  const records=fixture([2,1,2,1]),r=await run(records);
  assert.equal(r.pooled,null);
  assert.equal(r.bootstrap.draws,0);
  assert.equal(r.eligibleGroups,0);
  assert.equal(r.analyzedScans,0);
  assert.equal(r.strata[0].repeatScans,4);
  assert.match(sessionSummary(r),/Coverage only/);
  const complete=await run(fixture());
  const publicData=JSON.stringify([r,complete,sessionSummary(complete),sessionPanel(complete)]);
  assert.doesNotMatch(publicData,/subject_|visit_|privatefile|privatesite|magnet|hiddenone|secret|[a-f0-9]{64}|\.csv|recordingSha256/);
  for(const name of ['web/lib/session-review.mjs','web/lib/session-review-worker.mjs','web/app/js/views/session-review.mjs'])
    assert.doesNotMatch(readFileSync(new URL('../'+name,import.meta.url),'utf8'),/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB|logRun/);
});

test('Repeated file, original acquisition, canonical numeric data and equivalent residual matrix all fail',async()=>{
  for(const [mutate,pattern] of [
    [(r,s)=>replace(s,r.raw),/file digest/],
    [(r,s)=>{s.item.recordingSha256=r.item.recordingSha256;},/recording digest/],
    [(r,s)=>replace(s,r.raw.replaceAll('\n','\r\n')),/samples were repeated/],
    [(r,s)=>replace(s,r.raw.split('\n').map((row,i)=>i?row.slice(0,-1)+(i%9===0?'0':'1'):row).join('\n')),/samples were repeated/],
    [(r,s)=>replace(s,r.raw.split('\n').map((row,i)=>i?row.split(',').map((v,j)=>j<3?2*Number(v)+1:v).join(','):row).join('\n')),/matrices coincide/]
  ]) {
    const records=fixture([2,1]);
    mutate(records[0],records[2]);
    await assert.rejects(run(records),pattern);
  }
});

test('Missingness, identity, comparability, order and measurement failures stop the entire review',async()=>{
  for(const [k,value] of Object.entries({atlasSha256:sha('other'),processingSha256:sha('x'),censorSha256:sha('z'),
    trMs:1800,physiology:'none',person:'SUBJECT_0',site:'elsewhere',scanner:'new',session:'visit_0',
    file:'bad name.csv',sha256:'x'.repeat(64),recordingSha256:'empty'})) {
    const data=fixture([2]);
    data[1].item[k]=value;
    await assert.rejects(run(data));
  }
  for(const change of [
    x=>x.replace('roi_hiddenone,roi_hiddentwo','roi_hiddentwo,roi_hiddenone'),
    x=>x.replace('confound_physio_secret','confound_physio_next'),
    x=>x.replace('confound_physio_secret','confound_motion'),
    x=>x.replace('roi_hiddentwo','roi_HIDDENONE'),
    x=>x.replace(',keep',',drop'), x=>x.split('\n').slice(0,-1).join('\n'),
    x=>x.replace('\n','\n,,,,\n'), x=>x.replace('\n','\n\n'),
    x=>x.replace('\n','\nNaN'), x=>x.replace(/,[01]\n/g,',0\n')
  ]) {
    const data=fixture([2]);
    replace(data[1],change(data[1].raw));
    await assert.rejects(run(data));
  }
  const records=fixture([2]);
  for(const r of records) r.item.physiology='upstream';
  await assert.rejects(run(records),/physiological/);
  const mismatch=fixture([2]);
  mismatch[1].raw+='\n';
  await assert.rejects(run(mismatch),/fingerprint/);
  await assert.rejects(reviewSessions(manifest(mismatch),[]),/every declared/);
  await assert.rejects(reviewSessions(new Uint8Array(SESSION_LIMITS.manifestBytes+1),[]),/128 KiB/);
  await assert.rejects(reviewSessions(bytes(SESSION_HEADER+',extra\n'),[]),/header/);
});

test('Cancellation interrupts evaluation before any aggregate result becomes available',async()=>{
  const ctrl=new AbortController(),data=fixture();
  let progress=0;
  await assert.rejects(run(data,{signal:ctrl.signal,onProgress:i=>{progress=i;ctrl.abort();}}),{name:'AbortError'});
  assert.equal(progress,1);
});

test('A changed file during count matching is rejected even after successful verification',async()=>{
  const records=fixture(),selected=files(records);
  const original=selected.map(f=>f.arrayBuffer.bind(f));
  const reads=records.map(()=>0);
  for(const [i,file] of selected.entries()) {
    file.arrayBuffer=async()=>{
      const b=await original[i]();
      if(++reads[i]>1) new Uint8Array(b)[0]^=1;
      return b;
    };
  }
  await assert.rejects(reviewSessions(manifest(records),selected),/matched support.+fingerprint/);
});

test('An explicit absence of physiological adjustment remains visible and differs from upstream regression',async()=>{
  const records=fixture([2,1]);
  for(const {item} of records) item.physiology='none';
  for(const record of records) replace(record,record.raw.replace('confound_physio_secret','confound_motion'));
  const none=await run(records);
  assert.equal(none.physiologicalColumns,0);
  assert.match(sessionSummary(none),/No physiological regression/);
  for(const {item} of records) item.physiology='upstream';
  assert.match(sessionSummary(await run(records)),/Physiology handled upstream/);
});
