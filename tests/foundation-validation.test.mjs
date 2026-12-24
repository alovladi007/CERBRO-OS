import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { protocols, planWindow, compareTask, scoreTable } from '../web/lib/foundation-validation.mjs';
import { evidence as study } from '../web/lib/masked-eeg-evidence.mjs';
import { evidence as checks } from '../web/lib/masked-controls-evidence.mjs';
import { comparison, recovery } from '../web/app/js/views/foundation-validation.mjs';

test('only frozen local counts enter the table and no leaderboard equivalence is inferred',()=>{
  const rows=Object.keys(protocols).map(compareTask);
  assert.equal(rows.flatMap(r=>r.models).length,24);
  assert.deepEqual(rows.map(r=>r.participants),[43,9,50,null,78,78]);
  assert.ok(rows.every(r=>r.comparable===false));
  assert.deepEqual(rows.filter(r=>r.listed).map(r=>r.study),
    ['Schalk2004Bci2000','Tangermann2012Review','Cho2017Supporting']);
  assert.equal(compareTask('source').models[0].n,1918);
  assert.equal(compareTask('full').models[0].n,408916);
  assert.equal(compareTask('dreyer').models.length,0);
  assert.doesNotMatch(comparison('dreyer'),/<table/);
  assert.match(comparison('graz'),/65.08%/);
  assert.match(comparison('cho'),/Muscle after cue/);
  assert.match(comparison('sleepContext'),/72.08%/);
  assert.throws(()=>compareTask('__proto__'));
});

test('macro F1, pooled accuracy and mean recall use distinct denominators',()=>{
  const s=scoreTable([[4,2],[1,1]]);
  assert.equal(s.n,8);
  assert.equal(s.accuracy,5/8);
  assert.equal(s.balanced,(4/6+.5)/2);
  assert.equal(s.macroF1,(8/11+2/5)/2);
  for (const bad of [null,[],[[0,0],[1,1]],[[1,-1],[0,1]],[[1],[2]],[[.3,1],[1,1]],
    [[Number.MAX_SAFE_INTEGER,1],[1,0]]]) assert.throws(()=>scoreTable(bad));
});

test('physical inputs and temporal patches are distinct across five modalities',()=>{
  for (const [device,inputs,tokens,samples,width] of [
    ['EEG',10,160,1600,100],['MEG',10,160,1600,100],['iEEG',10,160,4000,250],
    ['fNIRS',20,80,80,10],['fMRI',null,80,16,2]]) {
    const p=planWindow(device,10);
    assert.deepEqual([p.inputChannels,p.tokens,p.samples,p.perPatch],[inputs,tokens,samples,width]);
  }
  for(const count of [0,-1,1.01,NaN,Infinity,'10',100001]) assert.throws(()=>planWindow('EEG',count));
  assert.throws(()=>planWindow('toString',10));
});

test('published reconstruction and misalignment reductions follow the frozen plans',()=>{
  assert.equal(study.training,checks.training);
  assert.deepEqual([study.people,study.folds],[60,5]);
  assert.equal(study.trials*study.targetsPerTrial*2*4,172288);
  for(const w of ['pre','post']){
    const base=study.windows[w], control=checks.windows[w];
    assert.ok(Math.abs(control.original.aligned.mse-base.sensors.mse)<1e-12);
    for(const row of Object.values(control)){
      for(const s of Object.values(row))
        assert.ok(Math.abs(s.reduction-(1-s.mse/row.mean.mse))<1e-12);
      assert.ok(row.rotated.mse>row.aligned.mse);
    }
    for(const s of Object.values(base)){
      assert.ok(Math.abs(s.reduction-(1-s.mse/base.mean.mse))<1e-12);
      assert.ok(s.foldRange[0]<=s.reduction && s.reduction<=s.foldRange[1]);
    }
  }
  assert.match(recovery('post'),/97.15%/);
  assert.match(recovery('post'),/56.02%/);
  assert.match(recovery('post'),/72.74%/);
  assert.match(recovery('pre'),/97.29%/);
});

test('registered route, offline shell and local-only view',()=>{
  const read=path=>readFileSync(new URL('../web/'+path,import.meta.url),'utf8');
  const view=read('app/js/views/foundation-validation.mjs');
  assert.doesNotMatch(view,/\b(fetch|localStorage|indexedDB|XMLHttpRequest|logRun)\b/);
  assert.match(read('app/js/views/research-labs.mjs'),/'foundation-validation': .*renderFoundation/);
  const shell=read('sw.js');
  for(const file of ['app/js/views/foundation-validation','lib/foundation-validation',
    'lib/masked-eeg-evidence','lib/masked-controls-evidence'])
    assert.ok(shell.includes('/'+file+'.mjs'));
});
