import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {telemetry} from '../web/lib/sleep-telemetry-evidence.mjs';
import {sleepCoverageText} from '../web/lib/sleep-coverage-evidence.mjs';
import {verifiedSleepCoverage,sleepCoverageDigest,coverageScenario,coverageStages,reconcileSleepCoverage}
  from '../web/lib/sleep-coverage.mjs';
import {mountSleepCoverage} from '../web/app/js/views/sleep-coverage.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=x=>createHash('sha256').update(x).digest('hex');
const raw=read('docs/SLEEP-COVERAGE-RESULTS.json');
const published=JSON.parse(raw);

test('the original receipt, private operator, plan and 13 public commitments match',async()=>{
  const r=await verifiedSleepCoverage();
  assert.deepEqual(r,published);
  assert.equal(raw.toString(),sleepCoverageText);
  assert.equal(hash(raw),sleepCoverageDigest);
  const plan=read('docs/SLEEP-COVERAGE-PLAN.md');
  assert.equal(hash(plan),r.planSha256);
  const files=plan.toString().split('```text\n')[1].split('```')[0].trim().split('\n');
  assert.equal(files.length,13);
  assert.equal(hash(files.map(name=>hash(read(name))+'  '+name+'\n').join('')),r.manifestSha256);
  assert.equal(hash(read('scripts/sleep_coverage.py')),r.operatorSha256);
  assert.equal(hash(read('web/lib/sleep-telemetry-evidence.mjs')),r.transferSha256);
  assert.doesNotMatch(sleepCoverageText,/ST7\d|[.]edf|personId|nightScores|predictionsByPerson/);
});

test('amplitude gates preserve the separate label and channel denominators',async()=>{
  const r=await verifiedSleepCoverage(),p=r.patterns.rated;
  assert.equal(r.rated,42691);
  assert.equal(r.retained,39835);
  assert.deepEqual(p.masks,[39835,50,343,24,2100,62,122,155]);
  assert.deepEqual([p.eegOnly,p.eogOnly,p.both],[417,2100,339]);
  assert.equal(r.audit.epochs-r.patterns.complete.masks[0]-r.audit.amplitude,2430);
  assert.deepEqual(r.stageResults.map(x=>x.excluded),[1250,266,254,39,1047]);
  assert.equal(r.recurrence.both,22);
  assert.equal(r.recurrence.mismatchedPairs,462);
  assert.equal(r.totalVariation.value.toFixed(5),'0.03676');
});

test('every feasible integer scenario stays inside the corresponding stage bounds',async()=>{
  const r=await verifiedSleepCoverage();
  for(const key of coverageStages){
    const g=coverageScenario(r,key),delta=g.agreement.gain;
    for(let k=-g.excluded;k<=g.excluded;k++){
      const x=coverageScenario(r,key,k);
      assert.equal(x.hypotheticalGain,(delta.net+k)/g.rated);
      assert.ok(x.hypotheticalGain>=delta.allRatedBounds[0] && x.hypotheticalGain<=delta.allRatedBounds[1]);
    }
    assert.throws(()=>coverageScenario(r,key,g.excluded+1));
    assert.throws(()=>coverageScenario(r,key,-g.excluded-1));
    if(key==='3+4'){
      assert.equal(g.breakEven,null);
      assert.ok(delta.allRatedBounds[0]>0);
    }else assert.equal(coverageScenario(r,key,g.breakEven).hypotheticalGain,0);
  }
  assert.equal(coverageScenario(r).breakEven,-644);
  assert.equal(coverageScenario(r,'W').breakEven,376);
  assert.notEqual(coverageScenario(r).hypotheticalGain,r.pooledAgreement.gain.retainedRate);
  assert.notEqual(r.equalPersonGain.retainedGain,r.pooledAgreement.gain.retainedRate);
  assert.throws(()=>coverageScenario(r,'all',.5));
  assert.throws(()=>coverageScenario(r,'sleepContext'));
  assert.throws(()=>coverageScenario(published));
  assert.throws(()=>{r.stageResults[0].rated=1;});
});

test('digest and semantic checks reject count leakage, swapped bounds and stale margins',async()=>{
  for(const bad of [sleepCoverageText.trim(),sleepCoverageText.replace('2856','2857'),null])
    await assert.rejects(verifiedSleepCoverage(bad));
  for(const alter of [
    r=>r.operatorSha256='0'.repeat(64),r=>r.audit.unknown++,r=>r.channels.reverse(),r=>r.microvoltLimits[0]=0,
    r=>r.patterns.complete.low[1]++,r=>r.patterns.rated.masks.reverse(),r=>r.patterns.rated.both++,
    r=>r.recurrence.exactlyOne++,r=>r.recurrence.difference.value*= -1,r=>r.recurrence.mismatchedPairs+=22,
    r=>r.stageResults.reverse(),r=>r.stageResults[0].ratedShare=.1,r=>r.stageResults[1].lossRate.interval.reverse(),
    r=>r.stageResults[2].agreement.combined.correct++,r=>r.totalVariation.value=0,r=>r.pooledAgreement.gain.net++,
    r=>r.netDeficitToCancel.count++,r=>r.equalPersonGain.allRatedOuterBounds[1]=.09,
    r=>r.equalPersonGain.anchoredRetainedTerm=[.03,.04],r=>r.extra=[],r=>r.patterns.rated.nights=[]
  ]){
    const changed=structuredClone(published);alter(changed);
    assert.throws(()=>reconcileSleepCoverage(changed));
  }
  const source=structuredClone(telemetry);
  source.scopes.full.paired.stages[0].corrected++;
  assert.throws(()=>reconcileSleepCoverage(published,source));
  await assert.rejects(verifiedSleepCoverage(sleepCoverageText,source));
});

test('changing stage clears the scenario and impossible break-even stays disabled',async()=>{
  const controls={};
  const panel={querySelector:key=>controls[key]??={value:key==='#coverage-stage'?'all':'rated',
    get valueAsNumber(){return Number(this.value);},setAttribute(){}}};
  await mountSleepCoverage(panel);
  const get=k=>controls['#coverage-'+k];
  assert.match(get('patterns').innerHTML,/2,856 of 42,691/);
  get('cancel').onclick();
  assert.equal(get('net').value,'-644');
  assert.match(get('scenario').textContent,/0.00 percentage points/);
  get('stage').value='3+4';get('stage').onchange();
  assert.equal(get('net').value,'0');
  assert.equal(get('cancel').disabled,true);
  assert.match(get('results').innerHTML,/39 of 6,415/);
  get('population').value='complete';get('population').onchange();
  assert.match(get('patterns').innerHTML,/2,430 of these/);
  get('stage').value='bad';get('stage').onchange();
  assert.match(panel.innerHTML,/could not be verified/);
  assert.doesNotMatch(panel.innerHTML,/coverage-export/);
});
