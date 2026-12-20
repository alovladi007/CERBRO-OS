import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evidence as sleep} from '../web/lib/sleep-evidence.mjs';
import {windowBreakdown,inspectSleepPairs,pairs,outcomes,scopes} from '../web/lib/sleep-overlap.mjs';
import {sleepReport,sleepModels} from '../web/lib/eeg-sensitivity.mjs';
import {wakeTable,wireSleepPairs,sleepDetails} from '../web/app/js/views/sleep-overlap.mjs';

test('Disjoint wake counts account for the observed direction reversal',()=>{
  const {full,inside,outside,refined}=windowBreakdown('eeg','combined');
  assert.equal(outside.support,214542);
  assert.equal(inside.rows[0].support,65005);
  assert.equal(inside.rows[0].net,-617);
  assert.equal(outside.net,2768);
  assert.equal(inside.net,4491);
  assert.equal(full.net,7259);
  assert.deepEqual(full.corrected,[7375,62669]);
  assert.deepEqual(refined.corrected,[7992,62669]);
  assert.deepEqual(refined.lost,[733,55410]);
  const html=wakeTable(sleepReport('full','eeg','combined'));
  for(const text of ['2,768','-617','7,992','733','reverses'])assert.ok(html.includes(text));
});

test('Each ordered pair partitions trials identically regardless of scenario controls',()=>{
  for(const a of Object.keys(sleepModels))for(const b of Object.keys(sleepModels))if(a!==b){
    const d=windowBreakdown(a,b);
    const reverse=windowBreakdown(b,a);
    assert.deepEqual(d.refined.corrected,reverse.refined.lost);
    assert.equal(d.full.n,d.inside.n+d.outside.support);
    assert.deepEqual(d,sleepReport('sleepContext',a,b,'wake',.33).windowComparison);
    for(const key of outcomes){
      assert.ok(d.refined[key][0]>=d.full[key][0]);
      assert.ok(d.refined[key][1]<=d.full[key][1]);
    }
  }
  assert.throws(()=>windowBreakdown('eeg','eeg'));
  assert.throws(()=>windowBreakdown('constructor','eeg'));
});

// Artificial joint cells at an endpoint of the feasible interval. Never study results.
function hypothetical(){
  const row=b=>Object.fromEntries(outcomes.map((k,i)=>[k,b?b[k][[1,0,0,1][i]]:0]));
  function summary(stages) {
    const windows=stages.flatMap(Object.values).reduce((s,v)=>s+v,0);
    const fraction=k=>stages.reduce((s,r)=>s+r[k],0)/windows;
    const stat=value=>({value,bootstrap95:[value,value]});
    const x=fraction('corrected'),y=fraction('lost');
    return {people:78,windows,stages,correctionRate:stat(x),lossRate:stat(y),
      pooledChange:stat(x-y),personMeanChange:stat(x-y)};
  }
  const result=Object.fromEntries(scopes.map(s=>[s,{}]));
  for(const [key,methods] of Object.entries(pairs)){
    const {inside,outside}=windowBreakdown(...methods);
    const a=inside.rows.map(row),b=[outside,null,null,null,null].map(row);
    const full=a.map((r,i)=>Object.fromEntries(outcomes.map(k=>[k,r[k]+b[i][k]])));
    result.full[key]=summary(full);
    result.outside[key]=summary(b);
    result.sleepContext[key]=summary(a);
  }
  const {protocol,featuresSha256,attribution,doi,license,stages}=sleep;
  return {schema:'cerbro-sleep-pairs-v1',protocol,featuresSha256,attribution,doi,license,
    stages:[...stages],bootstrap:{unit:'participant',seed:818,draws:10000},scopes:result};
}

test('Local report gate rejects leaked fields, drifting counts and inconsistent partitions',()=>{
  const data=hypothetical();
  const result=inspectSleepPairs(data);
  assert.deepEqual(result,data.scopes);
  assert.ok(JSON.stringify(data).length<49152);
  assert.ok(sleepDetails(result,'outside','combined-eeg').includes('214,542'));
  for(const edit of [
    x=>x.fake=true,x=>x.bootstrap.seed++,x=>x.protocol='x',x=>x.stages.reverse(),
    x=>x.scopes.full['combined-eeg'].people--,
    x=>x.scopes.outside['combined-eeg'].stages[2].lost++,
    x=>x.scopes.sleepContext['combined-eeg'].personMeanChange.value=NaN,
    x=>x.scopes.outside['combined-eeg'].personMeanChange.bootstrap95=[.2,.1],
    x=>x.scopes.full['combined-eeg'].stages[0].name='private',
    x=>x.scopes.full['eeg-eog'].pooledChange.value+=.0001,
    x=>x.scopes.full['eeg-progress'].stages[0].bothCorrect--,
    x=>{ // Preserve both margins and net change but disagree with the component scopes.
      const r=x.scopes.full['combined-eeg'],c=r.stages[0];
      c.bothCorrect--;c.bothWrong--;c.corrected++;c.lost++;
      r.correctionRate.value+=1/r.windows;r.lossRate.value+=1/r.windows;
    }
  ]) {
    const copy=structuredClone(data);edit(copy);
    assert.throws(()=>inspectSleepPairs(copy));
  }
});

test('Local review clears stale content, checks size before reading and handles malformed files',async()=>{
  const state={},get=k=>state[k]??={isConnected:true,textContent:'',value:'',focus(){}};
  const file=get('pairs-file'),clear=get('pairs-clear'),view=get('pairs-view'),status=get('pairs-status');
  get('pairs-scope').value='full';get('pairs-key').value='combined-eeg';
  wireSleepPairs(get);
  const load=async(size,text)=>{file.files=[{size,text}];await file.onchange();};
  let read=false;
  await load(49153,()=>{read=true;});
  assert.equal(read,false);
  assert.match(status.textContent,/rejected/);
  const raw=JSON.stringify(hypothetical());
  let finish;
  const old=load(raw.length,()=>new Promise(ok=>{finish=ok;}));
  clear.onclick();
  finish(raw);
  await old;
  assert.equal(view.innerHTML,'');
  await load(raw.length,async()=>raw);
  assert.match(status.textContent,/unverified/);
  assert.match(get('pairs-results').innerHTML,/408,916/);
  await load(3,async()=>'bad');
  assert.equal(view.innerHTML,'');
  assert.match(status.textContent,/rejected/);
});

test('Both new modules are present in the offline app',()=>{
  const sw=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const p of ['lib/sleep-overlap.mjs','app/js/views/sleep-overlap.mjs'])
    assert.ok(sw.includes("'/"+p+"'"));
});
