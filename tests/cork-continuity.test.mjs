import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';

import {corkContinuity as release} from '../web/lib/cork-continuity-evidence.mjs';
import {corkComparison,corkContinuityDigest,quietMinute,reconcileCorkContinuity,
  verifiedCorkContinuity} from '../web/lib/cork-continuity.mjs';

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-11);

test('the verified public release has one set of aggregate measurements and the original commitment',async ()=>{
  const r=await verifiedCorkContinuity();
  assert.deepEqual(r,release);
  assert.notEqual(r,release);
  const text=JSON.stringify(r);
  assert.equal(createHash('sha256').update(text).digest('hex'),corkContinuityDigest);
  assert.doesNotMatch(text,/ID\d\d|file_ID|baby_ID|_epoch|seizures_|EEG_quality|\/workspace|rmsMedian/);
  assert.equal(r.doi,'10.5281/zenodo.7477575');
  assert.equal(r.method.bootstrapDraws,10000);
  assert.equal(r.method.bootstrapSeed,53169);
  const c=r.coverage;
  assert.deepEqual([c.all.people,c.all.hours,c.seconds],[53,169,608400]);
  assert.equal(c.inputMeasurements,8*3600*(200*c.rates['200'].hours+256*c.rates['256'].hours));
  assert.equal(c.derivations,6);
  assert.equal(c.eligibleBipolarSeconds,360*c.eligible.minutes);
  assert.equal(c.quality.invalidMinutes+c.quality.ties+c.quality.minutes,10140);
  assert.equal(c.availableSeconds+c.quality.rejected,c.seconds);
});

test('the synthetic minute preserves occupancy and cannot join across boundaries',()=>{
  for(const duration of [1,2,3,4,6,12]) {
    const demo=quietMinute(duration);
    assert.equal(demo.marks.length,60);
    assert.equal(demo.marks.filter(Boolean).length,12);
    assert.equal(demo.pairs,12-12/duration);
    near(demo.excess,demo.pairs-59*(12/60)*(11/59));
  }
  near(quietMinute(1).excess,-2.2);
  near(quietMinute(12).excess,8.8);
  for(const bad of [0,-1,5,2.5,'3',[1],NaN,Infinity]) assert.throws(()=>quietMinute(bad));
});

test('shared controls, overlap, eligibility and sparse resamples reconcile',()=>{
  const p=corkComparison(release),q=corkComparison(release,'primary','shuffled');
  assert.deepEqual([p.support.grade1.people,p.support.grades23.people,p.support.both,p.support.either],[41,27,16,52]);
  const shown=item=>[item.value,...item.bootstrap95].map(x=>x.toFixed(3));
  assert.deepEqual(shown(p.values.difference),['1.093','0.768','1.413']);
  assert.deepEqual(shown(q.values.difference),['0.023','-0.020','0.067']);
  assert.deepEqual(shown(corkComparison(release,'paired').values.difference),['1.029','0.643','1.386']);
  assert.equal(release.grade4.observed.undefinedDraws,50);
  const d=corkComparison(release,'primary','observedMinusShuffled');
  assert.equal(p.status,'reported');
  assert.deepEqual(p.support,d.support);
  assert.deepEqual(q.support,p.support);
  for(const k of ['grade1','grades23','difference']) {
    near(p.values[k].value-q.values[k].value,d.values[k].value);
    assert.equal(q.values[k].undefinedDraws,p.values[k].undefinedDraws);
  }
  for(const scope of ['primary','paired','first','complete','hz200','hz256']) {
    const x=corkComparison(release,scope);
    assert.equal(x.support.either+x.support.both,x.support.grade1.people+x.support.grades23.people);
    const eligible=Math.min(x.support.grade1.people,x.support.grades23.people)>=(scope==='primary'?10:5);
    if(eligible) {
      assert.equal(x.status,'reported');
      near(x.values.difference.value,x.values.grades23.value-x.values.grade1.value);
      for(const m of Object.values(x.values)) assert.equal(m.bootstrap95===null,m.undefinedDraws>500);
    } else {
      assert.equal(x.status,'insufficientPeople');
      assert.equal(x.values,null);
    }
    if(scope==='paired') assert.equal(x.support.both,p.support.both);
    if(scope==='first') assert.equal(x.support.both,0);
  }
  for(const args of [['paired','level'],['first','shuffled'],['count'],['__proto__'],['primary','new']])
    assert.throws(()=>corkComparison(release,...args));
});

test('checks reject source substitution, count inflation and changes in support, arithmetic or timing',()=>{
  for(const edit of [
    r=>r.files['EDF_format.zip']='0'.repeat(64),r=>r.protocol='f'.repeat(40),r=>r.license='CC0',
    r=>r.version='1.0',r=>r.files['eeg_grades.csv']=null,r=>r.method.shuffleSeed++,r=>r.method.minMinutes=20,
    r=>r.method.hz.reverse(),r=>r.method.randomExpectation=.2,r=>r.coverage.selectedInputs++,
    r=>r.coverage.rates['200'].hours++,r=>r.coverage.eligibleBipolarSeconds++,r=>r.coverage.seconds++,
    r=>r.coverage.quality.rejected++,r=>r.coverage.quality.invalidMinutes++,
    r=>r.primary.support.either++,r=>r.sensitivity.paired.support.both++,r=>r.sensitivity.first.support.both=2,
    r=>r.sensitivity.hz256.support.grade1.minutes--,r=>r.grade4.support.hours++,
    r=>r.grade4.status='invented',r=>r.primary.measures.shuffled.grade1.value++,
    r=>r.primary.measures.observedMinusShuffled.difference.value=NaN,
    r=>r.primary.measures.level.grades23.value=-1,r=>r.primary.measures.observed.difference.bootstrap95=[1,-1],
    r=>r.primary.measures.observed.difference.undefinedDraws=10001,
    r=>r.primary.measures.observed.grade1.bootstrap95=null,r=>r.people=[]
  ]) {
    const copy=structuredClone(release);
    edit(copy);
    assert.throws(()=>reconcileCorkContinuity(copy),/inconsistent/,String(edit));
  }
});

test('changes to uncertainty or text cannot survive the release digest',async ()=>{
  const edited=structuredClone(release);
  edited.primary.measures.level.grade1.bootstrap95[1]+=.0001;
  assert.equal(reconcileCorkContinuity(edited),true);
  await assert.rejects(verifiedCorkContinuity(edited),/inconsistent/);
  const copy=structuredClone(release),check=verifiedCorkContinuity(copy);
  copy.source='changed';
  assert.deepEqual(await check,release);
  await assert.rejects(verifiedCorkContinuity(copy),/inconsistent/);
});
