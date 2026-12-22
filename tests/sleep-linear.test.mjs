import test from 'node:test';
import assert from 'node:assert/strict';
import { evidence } from '../web/lib/sleep-linear-evidence.mjs';
import { evidence as forest } from '../web/lib/sleep-evidence.mjs';
import { linearResults } from '../web/app/js/views/sleep-linear.mjs';
import { scoreTable } from '../web/lib/foundation-validation.mjs';
import { pairs,scopes,outcomes,inspectSleepPairs } from '../web/lib/sleep-overlap.mjs';

const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-12);
const sum=xs=>xs.reduce((a,b)=>a+b,0);
test('linear classifiers reuse the same class counts and remain separate from forest reports',()=>{
  assert.equal(evidence.featuresSha256,forest.featuresSha256);
  assert.equal(evidence.plan,'6e7c2a53bf95fabc8c7da67ff9d9a997cce20ab7');
  assert.throws(()=>inspectSleepPairs(evidence));
  for(const scope of ['full','sleepContext']){
    for(const [key,model] of Object.entries(evidence.scopes[scope].models)){
      const scores=scoreTable(model.confusion);
      for(const k of ['accuracy','macroF1','balanced']) close(scores[k],model[k]);
      assert.equal(scores.n,forest[scope].epochs);
      assert.deepEqual(model.confusion.map(sum),forest[scope].models[key].confusion.map(sum));
    }
  }
});

test('all nine measured linear contrasts reproduce the margins and recombine across scopes',()=>{
  for(const [key,[a,b]] of Object.entries(pairs)){
    for(const scope of scopes){
      const group=evidence.scopes[scope], r=group.pairs[key];
      assert.equal(r.people,78);
      assert.equal(r.windows,sum(r.stages.flatMap(row=>Object.values(row))));
      let net=0;
      r.stages.forEach((row,i)=>{
        assert.deepEqual(Object.keys(row),outcomes);
        assert.ok(Object.values(row).every(x=>Number.isSafeInteger(x)&&x>=0));
        if(group.models){
          assert.equal(group.models[a].confusion[i][i],row.bothCorrect+row.lost);
          assert.equal(group.models[b].confusion[i][i],row.bothCorrect+row.corrected);
          assert.equal(sum(group.models[a].confusion[i]),sum(Object.values(row)));
        }else if(i)assert.equal(sum(Object.values(row)),0);
        if(scope==='full')for(const k of outcomes)assert.equal(row[k],
          evidence.scopes.sleepContext.pairs[key].stages[i][k]+evidence.scopes.outside.pairs[key].stages[i][k]);
        net+=row.corrected-row.lost;
      });
      close(net/r.windows,r.pooledChange.value);
      close(r.correctionRate.value-r.lossRate.value,r.pooledChange.value);
      for(const k of ['correctionRate','lossRate','pooledChange','personMeanChange']){
        const [lo,hi]=r[k].bootstrap95;
        assert.ok(-1<=lo && lo<=hi && hi<=1);
      }
      assert.match(linearResults(scope,key).html,/10,000/);
    }
  }
});

test('report labels distinguish corrected and lost windows, wake-only and uncertainty',()=>{
  const full=linearResults('full','combined-eeg');
  assert.match(full.status,/17,752.*9,177/);
  assert.match(full.html,/2.04% \(1.49% to 2.59%\)/);
  assert.match(linearResults('sleepContext','combined-eeg').status,/14,702.*7,588/);
  assert.match(linearResults('outside','combined-eeg').html,/undefined in this subset/);
  assert.throws(()=>linearResults('all','combined-eeg'));
  assert.throws(()=>linearResults('full','toString'));
});

import { evidence as stageData } from '../web/lib/sleep-linear-stages-evidence.mjs';
import { stageTable } from '../web/app/js/views/sleep-linear.mjs';

test('seven stage estimates use stage-specific participants and reproduce observed pairs',()=>{
  assert.equal(stageData.sourcePlan,evidence.plan);
  assert.deepEqual(stageData.scopes.full.map(x=>x.people),[78,78,78,72,78]);
  for(const s of scopes){
    const cells=evidence.scopes[s].pairs['combined-eeg'].stages;
    assert.equal(stageData.scopes[s].length,s==='full'?5:1);
    stageData.scopes[s].forEach((row,i)=>{
      assert.equal(row.epochs,sum(Object.values(cells[i])));
      assert.equal(row.corrected,cells[i].corrected);
      assert.equal(row.lost,cells[i].lost);
      close(row.pooled.value,(row.corrected-row.lost)/row.epochs);
      for(const k of ['pooled','equalPerson']){
        const [lo,hi]=row[k].bootstrap95;
        assert.ok(-1<=lo && lo<=row[k].value && row[k].value<=hi && hi<=1);
      }
    });
  }
  assert.ok(stageTable('full').includes('+6.76 [+4.78, +8.82]'));
  assert.ok(stageTable('outside').includes('+0.74 [+0.16, +1.38]'));
  assert.ok(stageTable('sleepContext').includes('-1.02 [-2.43, +0.51]'));
  assert.doesNotMatch(linearResults('full','eeg-eog').html,/Recall change within reference/);
  assert.throws(()=>stageTable('toString'));
});
