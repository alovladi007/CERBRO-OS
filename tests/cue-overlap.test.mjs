import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cuePairs,stratifiedOverlap} from '../web/lib/cue-overlap.mjs';
import {measured} from '../web/lib/imagery-pairs-evidence.mjs';
import {transferPairs} from '../web/lib/transfer-pairs-evidence.mjs';
import {cohorts,motorReport} from '../web/lib/eeg-sensitivity.mjs';
import {cueEvidence,focusTables} from '../web/app/js/views/eeg-sensitivity.mjs';

test('All ordered pair counts and inferred limits agree on reversal and stay within margins',()=>{
  let measured=0,narrower=0;
  for(const key of ['source','graz']){
    const names=Object.keys(cohorts[key][1].models);
    for(const a of names)for(const b of names)if(a!==b){
      const report=motorReport(key,a,b,0), other=motorReport(key,b,a,1);
      const x=report.overlap,y=other.overlap;
      assert.deepEqual(x,motorReport(key,a,b,.98).overlap);
      assert.equal(x.kind,y.kind);
      const direct=x.kind==='measured';
      if(direct)measured++;
      const html=cueEvidence(report);
      assert.equal(html.includes('Measured on the same trials'),direct);
      assert.doesNotMatch(html,/undefined|NaN/);
      for(let i=0;i<3;i++){
        const [row,reverse,bounds]=i===2?[x.total,y.total,report.comparison]:
          [x.rows[i],y.rows[i],report.comparison.rows[i]];
        assert.deepEqual(row.corrected,reverse.lost);
        assert.deepEqual(row.lost,reverse.corrected);
        for(const k of ['bothWrong','bothCorrect'])assert.deepEqual(row[k],reverse[k]);
        for(const k of ['bothCorrect','bothWrong','corrected','lost']){
          const [low,high]=direct?[row[k],row[k]]:row[k];
          assert.ok(bounds[k][0]<=low && low<=high && high<=bounds[k][1]);
        }
        if(i===2 && !direct && (row.corrected[0]>bounds.corrected[0] || row.corrected[1]<bounds.corrected[1]))narrower++;
      }
    }
  }
  assert.equal(measured,18);
  assert.equal(narrower,14);
});

test('Same hand and trial provenance is required for both sources',()=>{
  for(const edit of [x=>x.scope.order.pop(),x=>x.sides.reverse(),x=>x.protocol='unrelated',
    x=>x.pairs.order[0].lost++,x=>x.contrasts.timing.reverse(),
    x=>{const r=x.pairs.timing[0];r.bothCorrect++;r.bothWrong++;r.lost--;r.corrected--;}]){
    const bad=structuredClone(measured);edit(bad);
    assert.throws(()=>cuePairs('source',transferPairs,bad));
  }
  for(const edit of [x=>x.indexSha256='',x=>x.cohorts.external.trials--,
    x=>x.cohorts.external.comparisons['spatial-post'].rows[1].lost++,
    x=>x.cohorts.external.comparisons['spatial-post'].rows[1].extra=3]){
    const bad=structuredClone(transferPairs);edit(bad);
    assert.throws(()=>cuePairs('graz',bad));
  }
  for(const k of ['T','E','calibrated','cho','sensitivity']){
    const report=motorReport(k,'post','spatial',.5);
    assert.deepEqual(report.overlap,{kind:'margins'});
    assert.match(cueEvidence(report),/Only separate class counts/);
  }
});

test('Integer bounds match enumeration on small binary triples including empty strata',()=>{
  const groups=new Map();
  for(let bits=0;bits<4096;bits++){
    const margins=[0,0,0,0,0];let both=0;
    for(let j=0;j<4;j++){
      const a=bits>>(3*j)&1,b=bits>>(3*j+1)&1,c=bits>>(3*j+2)&1;
      margins[0]+=c;margins[1]+=a*c;margins[2]+=b*c;
      margins[3]+=a*(1-c);margins[4]+=b*(1-c);both+=a*b;
    }
    const key=margins.join(',');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(both);
  }
  for(const [k,values] of groups){
    const [n,a,b,c,d]=k.split(',').map(Number);
    const row=(u,v)=>({bothCorrect:u,lost:n-u,corrected:v,bothWrong:4-n-v});
    assert.deepEqual(stratifiedOverlap(row(a,c),row(b,d)),[Math.min(...values),Math.max(...values)]);
  }
});

test('Third-step path improves the PhysioNet right-hand lower bound by seven',()=>{
  const r=motorReport('source','pre','earlySpatial',.5);
  assert.deepEqual(r.comparison.rows[1].bothCorrect,[0,465]);
  assert.deepEqual(r.overlap.rows[1].bothCorrect,[7,465]);
  assert.match(cueEvidence(r),/narrow by 7 trials/);
  assert.match(cueEvidence(motorReport('source','pre','spatial',.5)),/narrow by 263 trials/);
  const box={setAttribute(k,v){this[k]=v;},querySelector(){return {textContent:'Cue'};}};
  focusTables({querySelectorAll(){return [box];}},'Comparison');
  assert.equal(box.tabIndex,0);
  assert.equal(box.role,'region');
  assert.match(box['aria-label'],/Comparison.*Cue/);
  assert.ok(readFileSync(new URL('../web/sw.js',import.meta.url),'utf8').includes("'/lib/cue-overlap.mjs'"));
});
