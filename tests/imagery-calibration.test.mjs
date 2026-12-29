import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {imageryCalibration as evidence} from '../web/lib/imagery-calibration-evidence.mjs';
import {calibrationComparison,calibrationPairs,imageryCalibrationDigest,
  reconcileImageryCalibration,verifiedImageryCalibration} from '../web/lib/imagery-calibration.mjs';

const sum=xs=>xs.reduce((a,b)=>a+b,0);
const percent=x=>(x*100).toFixed(2);

test('verified calibration report preserves the development-only split, release and primary outcome',async ()=>{
  const r=await verifiedImageryCalibration();
  assert.deepEqual(r,evidence);
  assert.notEqual(r,evidence);
  assert.equal(createHash('sha256').update(JSON.stringify(r)).digest('hex'),imageryCalibrationDigest);
  assert.doesNotMatch(JSON.stringify(r),/\.edf|\.npz|S\d{3}R\d{2}|"ids"|predictionRows|weights/);
  assert.equal(r.acquisition.retained,2692);
  assert.equal(r.acquisition.keptRecordings,180);
  assert.equal(r.acquisition.screened,192);
  assert.equal(r.donors,20);
  assert.equal(r.targets,40);
  assert.equal(r.testTrials,600);
  assert.deepEqual(r.support.target['12'],[300,300]);
  const {paired,first,second}=calibrationComparison(r,'post','blend-personal');
  assert.deepEqual([first.value,second.value,paired.value,...paired.bootstrap95].map(percent),
    ['61.09','56.32','4.78','1.58','8.10']);
  assert.deepEqual([paired.improved,paired.tied,paired.declined],[21,8,11]);
  assert.equal(sum(paired.corrected),66);
  assert.equal(sum(paired.lost),38);
  assert.equal(percent(r.models.post.donor.value),'61.50');
  assert.equal(percent(r.contrasts.post['blend-donor'].value),'-0.40');
  assert.equal(percent(r.contrasts.post['blendTwo-donor'].value),'0.02');
});

test('all comparisons reconcile each paired decision by side, keeping permutations separate',()=>{
  let tested=0;
  for(const [scope,keys] of Object.entries(calibrationPairs)) for(const key of keys) {
    const {bySide,first,second,paired,shuffled}=calibrationComparison(evidence,scope,key);
    assert.equal(paired.repeats,shuffled?32:1);
    assert.ok(Math.abs(first.value-second.value-paired.value)<1e-14);
    assert.equal(bySide.length,2);
    for(const [i,{bothCorrect,bothWrong,corrected,lost,total}] of bySide.entries()) {
      assert.equal(total,300*paired.repeats);
      assert.equal(total,bothCorrect+bothWrong+corrected+lost);
      assert.equal(first.confusion[i][i]*paired.repeats,bothCorrect+corrected);
      assert.equal(second.confusion[i][i],bothCorrect+lost);
    }
    tested++;
  }
  assert.equal(tested,17);
  const shuffled=calibrationComparison(evidence,'realMinusShuffled','blend');
  assert.equal(shuffled.bySide[0].total+shuffled.bySide[1].total,19200);
  assert.equal(percent(shuffled.first.value),'61.09');
  assert.equal(percent(shuffled.second.value),'56.46');
  assert.equal(percent(evidence.models.shuffled.personal.value),'50.56');
  assert.equal(percent(evidence.models.anterior.personal.value),'55.42');
  assert.equal(percent(evidence.models.pre.blend.value),'51.83');
});

test('unreported pairs cannot be constructed by mixing groups, windows or budgets',()=>{
  for(const [scope,key] of [['post','donor-personal'],['pre','blendTwo-donor'],['anterior','personalTwo-personal'],
    ['realMinusShuffled','donor'],['shuffled','blend'],['constructor','prototype'],['post','__proto__'],['post',null]]) {
    assert.throws(()=>calibrationComparison(evidence,scope,key));
  }
});

test('integrity checks reject imbalance, impossible paired cells and stale provenance',()=>{
  for(const change of [
    r=>r.protocol='0'.repeat(40),r=>r.index='a'.repeat(64),r=>r.tensors='a'.repeat(64),r=>r.license='unknown',
    r=>r.support.target['12'].reverse().splice(0,2,301,299),r=>r.support.target['4'][0]++,
    r=>r.support.donor['8'][0]=null,r=>r.acquisition.cues++,r=>r.acquisition.invalidRecordings=15,
    r=>r.acquisition.candidates=65,r=>r.acquisition.screened=180,r=>r.acquisition.eligible++,
    r=>r.donors--,r=>r.targets++,r=>r.testTrials=19200,r=>r.bootstrap.draws--,r=>r.order.reverse(),
    r=>r.permutations.count=31,r=>r.omitDonor.count=19,r=>r.omitDonor.minimum=1,
    r=>r.models.post.personal.confusion[0][0]++,r=>r.models.post.personalTwo.value=0.1,
    r=>r.models.pre.blend.relativeToHalf.tied++,r=>r.models.anterior.donor.bootstrap95.reverse(),
    r=>r.models.shuffled.personal.confusion[0].reverse(),r=>r.models.shuffled.blend.value=NaN,
    r=>r.contrasts.realMinusShuffled.personal.repeats=1,r=>r.contrasts.post['blend-personal'].value=0,
    r=>r.contrasts.post['blend-personal'].corrected[0]++,r=>r.contrasts.pre['blend-donor'].lost[0]--,
    r=>r.contrasts.anterior['personal-donor'].declined--,r=>r.contrasts.post['blendTwo-blend'].bootstrap95=[-1,2],
    r=>{r.contrasts.post['blend-personal'].corrected[0]+=170;r.contrasts.post['blend-personal'].lost[0]+=170;},
    r=>delete r.contrasts.post['blend-personalTwo'],r=>r.predictions=[]
  ]) {
    const copy=structuredClone(evidence);
    change(copy);
    assert.throws(()=>reconcileImageryCalibration(copy),/release is inconsistent/,String(change));
  }
});

test('exact digest guards intervals which cannot be reconstructed from the public totals',async ()=>{
  const copy=structuredClone(evidence);
  copy.contrasts.post['blend-personal'].bootstrap95[0]+=.001;
  assert.equal(reconcileImageryCalibration(copy),true);
  await assert.rejects(verifiedImageryCalibration(copy),/release is inconsistent/);
  const changed=structuredClone(evidence), pending=verifiedImageryCalibration(changed);
  changed.models.post.donor.value=0;
  assert.deepEqual(await pending,evidence);
});
