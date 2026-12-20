import test from 'node:test';
import assert from 'node:assert/strict';
import {cohorts,modelNames,sleepModels,sleepScopes,sleepReport,motorReport} from '../web/lib/eeg-sensitivity.mjs';
import {evidence as sleep} from '../web/lib/sleep-evidence.mjs';
import {readFileSync} from 'node:fs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-12);
test('Every displayed motor comparison preserves provenance, sample size and accuracy identity',()=>{
  for(const [key,[,group]] of Object.entries(cohorts)){
    for(const a of Object.keys(group.models))for(const b of Object.keys(group.models))if(a!==b){
      assert.ok(modelNames[a]&&modelNames[b]);
      for(const p of [0,.125,.5,.82,1]){
        const r=motorReport(key,a,b,p);
        assert.equal(r.comparison.n,group.trials);
        assert.match(r.protocol,/^[a-f0-9]{40}$/);
        assert.ok(r.attribution);
        const [l,h]=r.comparison.rows;
        near(r.delta,l.recallChange*(1-p)+h.recallChange*p);
        near(r.personMeanBalancedChange,group.models[b].balancedAccuracy-group.models[a].balancedAccuracy);
        assert.deepEqual(JSON.parse(JSON.stringify(r)),r);
      }
    }
  }
});

test('All study arms separate observed changes from the class mix scenario',()=>{
  for(const scope of Object.keys(sleepScopes)){
    for(const a of Object.keys(sleepModels))for(const b of Object.keys(sleepModels))if(a!==b){
      const d=sleep[scope], r=sleepReport(scope,a,b);
      near(r.delta,d.models[b].accuracy-d.models[a].accuracy);
      near(r.macroF1Change,d.models[b].macroF1-d.models[a].macroF1);
      const q=sleepReport(scope,a,b,'equal');
      near(q.delta,d.models[b].balanced-d.models[a].balanced);
      for(const w of [.01,.12,.8,.99]){
        const s=sleepReport(scope,a,b,'wake',w);
        assert.deepEqual(s.comparison,r.comparison);
        near(s.baseline.shares[0],w);
        for(let i=1;i<=4;i++)near(s.baseline.shares[i]/s.baseline.shares[1],s.observed[i]/s.observed[1]);
        near(s.baseline.predicted.reduce((x,y)=>x+y),1);
        assert.deepEqual(JSON.parse(JSON.stringify(s)),s);
      }
    }
  }
});

test('EEG and eye channel gains are not uniform across technician ratings',()=>{
  const r=sleepReport('full','eeg','combined');
  assert.equal(r.comparison.n,408916);
  assert.deepEqual(r.comparison.rows.map(x=>x.net),[2151,1933,1792,-116,1499]);
  assert.equal(r.comparison.net,7259);
  assert.equal(r.comparison.lost[0],116);
  assert.equal(sleepReport('sleepContext','eeg','combined').comparison.rows[0].net,-617);
});

test('Reject invalid combinations and scenarios',()=>{
  for(const k of ['bad','__proto__','constructor','toString']){
    assert.throws(()=>motorReport(k,'post','spatial',.5));
    assert.throws(()=>motorReport('cho','post',k,.5));
    assert.throws(()=>sleepReport(k,'eeg','combined'));
    assert.throws(()=>sleepReport('full','eeg','combined',k));
  }
  for(const k of [0,1,null,NaN,'0.4',2])assert.throws(()=>sleepReport('full','eeg','combined','wake',k));
  assert.throws(()=>motorReport('cho','post','post',.5));
  assert.throws(()=>motorReport('cho','post','sequence',.5));
  assert.throws(()=>sleepReport('full','combined','combined'));
});

test('Both views are linked and available offline',()=>{
  const read=path=>readFileSync(new URL('../web/'+path,import.meta.url),'utf8');
  const sw=read('sw.js'),router=read('app/js/views/research-labs.mjs');
  for(const file of ['lib/paired-errors.mjs','lib/eeg-sensitivity.mjs','app/js/views/eeg-sensitivity.mjs'])
    assert.ok(sw.includes("'/"+file+"'"));
  for(const [arm,page] of [['cue','eeg-transfer'],['sleep','sleep-validation']]){
    const path=arm+'-sensitivity';
    assert.ok(router.includes('#research-labs/'+path));
    assert.ok(router.includes("params[0]==='"+path+"'"));
    assert.ok(read('app/js/views/'+page+'.mjs').includes('#research-labs/'+path));
  }
});

test('Nearest accuracy tie depends on the study and the pair, independently of the slider',()=>{
  for(const [scope,expected] of [['full',.43179510739588],['sleepContext',.331672412507799]]) {
    const s=sleepReport(scope,'eeg','combined');
    const t=s.observedAccuracyTie;
    near(t.distance,expected);
    assert.deepEqual(sleepReport(scope,'combined','eeg','wake',.77).observedAccuracyTie,t);
    assert.equal(t.canReverse,true);
  }
  for(const [key,[,group]] of Object.entries(cohorts)){
    for(const a of Object.keys(group.models))for(const b of Object.keys(group.models))if(a!==b){
      const r=motorReport(key,a,b,.25);
      const t=r.observedAccuracyTie;
      if(r.equalAtRight!==null){
        near(t.distance,Math.abs(r.comparison.rows[1].support/r.comparison.n-r.equalAtRight));
        near(t.shares[1],r.equalAtRight);
        assert.ok(t.canReverse);
      }
    }
  }
  assert.equal(motorReport('graz','post','spatial',.5).observedAccuracyTie.distance,null);
});
