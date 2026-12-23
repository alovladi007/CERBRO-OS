import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encoder} from '../web/lib/encoder-results.mjs';
import {telemetry} from '../web/lib/sleep-telemetry-evidence.mjs';
import {evidence as cassette} from '../web/lib/sleep-evidence.mjs';

const sum=a=>a.reduce((s,v)=>s+v,0);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-12);
const hits=m=>sum(m.map((row,i)=>row[i]));
const fields=['bothCorrect','corrected','lost','bothWrong'];
function joint(row,n,a,b) {
  assert.deepEqual(Object.keys(row).sort(),fields.slice().sort());
  assert.ok(Object.values(row).every(x=>Number.isSafeInteger(x)&&x>=0));
  assert.equal(sum(Object.values(row)),n);
  assert.equal(row.bothCorrect+row.corrected,a);
  assert.equal(row.bothCorrect+row.lost,b);
}

test('Every trained encoder comparison accounts for the same trials',()=>{
  assert.equal(encoder.fits,100);
  assert.equal(encoder.pairs,50);
  assert.ok(encoder.maxAbsoluteError<=1e-12 && encoder.numpyError<=1e-6);
  for(const [name,n,total] of [['source',43,1918],['graz',9,2346],['cho',50,9676]]){
    const r=encoder.studies[name],m=r.models;
    assert.equal(r.participants,n);
    assert.equal(r.trials,total);
    for(const v of Object.values(m)){
      assert.equal(v.above+v.below+v.tied,n);
      assert.equal(sum(v.confusion.flat()),total);
      assert.deepEqual(v.confusion.map(sum),m.post.confusion.map(sum));
    }
    for(const key of ['pre','spatial']){
      const label='post-'+key;
      joint(encoder.joint[name][label],total,hits(m.post.confusion),hits(m[key].confusion));
      near(r.differences[label].change,m.post.balancedAccuracy-m[key].balancedAccuracy);
    }
  }
});

test('Telemetry counts independently reproduce pooled performance and paired direction',()=>{
  assert.equal(telemetry.people,22);
  assert.equal(telemetry.nights,44);
  assert.equal(telemetry.sourceFeatures,cassette.featuresSha256);
  assert.equal(telemetry.trailingSeconds,430);
  const a=telemetry.audit;
  assert.equal(a.epochs,45446);
  assert.equal(a.epochs-a.unknown-a.movement-a.amplitude,telemetry.scopes.full.paired.windows);
  assert.deepEqual(telemetry.bootstrap,{draws:10000,unit:'participant',seed:818});
  for(const name of ['full','sleepContext']){
    const {paired:p,models:m}=telemetry.scopes[name], n=p.windows;
    assert.equal(p.people,22);
    assert.equal(p.stages.length,5);
    assert.deepEqual(Object.keys(m).sort(),['combined','eeg','eog','progress']);
    for(const model of Object.values(m)){
      const c=model.confusion, truth=c.map(sum),called=c.map((_,i)=>sum(c.map(r=>r[i])));
      assert.equal(sum(truth),n);
      assert.deepEqual(truth,m.eeg.confusion.map(sum));
      const expected=sum(truth.map((v,i)=>v*called[i]))/(n*n);
      const recall=c.map((r,i)=>r[i]/truth[i]);
      recall.forEach((v,i)=>near(v,model.recall[i]));
      near(model.accuracy,hits(c)/n);
      near(model.kappa,(hits(c)/n-expected)/(1-expected));
      near(model.balanced,sum(recall)/5);
      near(model.macroF1,sum(c.map((r,i)=>2*r[i]/(truth[i]+called[i])))/5);
    }
    p.stages.forEach((r,i)=>joint(r,sum(m.eeg.confusion[i]),m.combined.confusion[i][i],m.eeg.confusion[i][i]));
    near(p.correctionRate.value,sum(p.stages.map(x=>x.corrected))/n);
    near(p.lossRate.value,sum(p.stages.map(x=>x.lost))/n);
    near(p.pooledChange.value,m.combined.accuracy-m.eeg.accuracy);
  }
});
