import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {checkedCohortAudit,compareCallMatrices,auditDigest} from '../web/lib/encoder-cohort-audit.mjs';
import {checkedRebuild} from '../web/lib/encoder-rebuild.mjs';
import {encoder} from '../web/lib/encoder-results.mjs';
import {evaluation} from '../web/lib/encoder-evaluation.mjs';
import {renderBounds} from '../web/app/js/views/encoder-rebuild.mjs';

const file=name=>readFileSync(new URL('../'+name,import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

test('recalculate all released counts and reproduce the exact Python audit for offline export',async()=>{
  const {report,text}=await checkedCohortAudit(await checkedRebuild());
  const original=file('docs/EEG-COHORT-AUDIT.json');
  assert.equal(sha(original),auditDigest);
  assert.deepEqual(Buffer.from(text),original);
  assert.deepEqual(report,JSON.parse(original));
  assert.equal(sha(file('web/lib/encoder-results.mjs')),report.workbenchModuleSha256);
  assert.equal(sha(file('web/lib/encoder-evaluation.mjs')),report.mainModuleSha256);
  assert.deepEqual(report.rebuildMissing,['graz','cho']);
  assert.deepEqual(report.historical.cohorts.cho.post.disagreements,[58,5464]);
  assert.deepEqual(report.sourceThreeRuns.post.disagreements,[5,1794]);
  assert.deepEqual(report.sourceRepeat.post.disagreements,[0,1194]);
});

test('verify two and three runs by enumerating every prediction for four binary trials',()=>{
  const patterns=Array.from({length:16},(_,v)=>Array.from({length:4},(_,i)=>(v>>i)&1));
  const total=items=>items.reduce((a,b)=>a+b,0);
  for (const count of [2,3]) {
    const limits=new Map();
    for (const a of patterns) for (const b of patterns) for (const c of count===3?patterns:[null]) {
      const rows=c?[a,b,c]:[a,b];
      const hits=rows.map(total);
      const discordant=a.filter((_,i)=>new Set(rows.map(r=>r[i])).size>1).length;
      const entry=limits.get(hits.join())??{hits,low:4,high:0};
      entry.low=Math.min(entry.low,discordant);
      entry.high=Math.max(entry.high,discordant);
      limits.set(hits.join(),entry);
    }
    assert.equal(limits.size,5**count);
    for (const {hits,low,high} of limits.values()) {
      const row=compareCallMatrices(hits.map(h=>[[h,4-h],[4-h,h]]));
      assert.deepEqual(row.left,{trials:4,correct:hits,disagreements:[low,high]});
      assert.deepEqual(row.right,row.left);
      assert.deepEqual(row.disagreements,[2*low,2*high]);
    }
  }
});

test('reject incompatible populations and invalid inputs before enumerating overlaps',()=>{
  const m=[[1,2],[2,1]];
  for (const input of [[m],[m,m,m,m],[m,m,[[2,1],[3,1]]],[m,[[3.1,-.1],[2,1]]],
    [m,[[2,1],[2,-1]]],[m,[[1,1],[1,1]]],[m,[[1,1,1],[1,1,1],[1,1,1]]],
    [[[10000,0],[1,0]],[[10000,0],[1,0]]]])
    assert.throws(()=>compareCallMatrices(input));
});

test('withhold the whole cross-run report on changed history, linked results or coverage',async()=>{
  const checked=await checkedRebuild();
  for (const change of [
    r=>r.sourceDigest='changed',
    r=>r.inspection.studies.source.study.starts.pre.mean+=.01,
    r=>r.inspection.studies.source.joint['post-pre'].lost++,
    r=>r.inspection.missing.pop(),
    r=>r.inspection.studies.cho=r.inspection.studies.source
  ]){
    const copy=structuredClone(checked);
    change(copy);
    await assert.rejects(checkedCohortAudit(copy));
  }
  const earlier=structuredClone(encoder),later=structuredClone(evaluation);
  earlier.studies.graz.trials++;
  await assert.rejects(checkedCohortAudit(checked,earlier));
  later.studies.cho.models.post.confusion[0][0]--;
  later.studies.cho.models.post.confusion[0][1]++;
  await assert.rejects(checkedCohortAudit(checked,encoder,later));
  const metadata=structuredClone(evaluation);
  metadata.attribution+=' ';
  await assert.rejects(checkedCohortAudit(checked,encoder,metadata));
});

test('all ten views keep cue denominators and exact limits visible beside proportional bars',async()=>{
  const {report}=await checkedCohortAudit(await checkedRebuild());
  for (const choice of ['source','graz','cho','sourceRepeat','sourceThreeRuns']) {
    const study=report.historical.cohorts[choice]??report[choice];
    for (const window of ['pre','post']) {
      const html=renderBounds(report,choice,window).chart;
      const current=study[window];
      const items=[['all',current,current.left.trials+current.right.trials],
        ['left',current.left,current.left.trials],['right',current.right,current.right.trials]];
      for(const [key,row,n] of items){
        const [low,high]=row.disagreements;
        const fmt=x=>x.toLocaleString('en-US');
        assert.ok(html.includes(fmt(low)+' to '+fmt(high)+' of '+fmt(n)));
        assert.ok(html.includes('data-range="'+key+'" x1="'+100*low/n+'%" x2="'+100*high/n+'%"'));
      }
    }
  }
  assert.match(renderBounds(report,'cho','post').reading,/2 more trials.*at least <strong>58/);
  assert.match(renderBounds(report,'sourceRepeat','post').reading,/allow up to <strong>1,194/);
  assert.match(renderBounds(report,'sourceThreeRuns','post').reading,/once if any/);
  assert.throws(()=>renderBounds(report,'constructor','post'));
  assert.throws(()=>renderBounds(report,'cho','other'));
});
