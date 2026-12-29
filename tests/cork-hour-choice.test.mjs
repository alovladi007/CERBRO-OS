import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import {corkContinuity} from '../web/lib/cork-continuity-evidence.mjs';
import {corkHourChoiceText} from '../web/lib/cork-hour-choice-evidence.mjs';
import {corkHourChoiceDigest,corkHourComparison,reconcileCorkHourChoice,verifiedCorkHourChoice}
  from '../web/lib/cork-hour-choice.mjs';

const release=JSON.parse(corkHourChoiceText);
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const hash=text=>createHash('sha256').update(text).digest('hex');

test('the browser receives the exact group receipt and the frozen method commitments', async()=>{
  const raw=await read('docs/CORK-HOUR-CHOICE-RESULTS.json');
  assert.equal(raw,corkHourChoiceText);
  assert.equal(hash(raw),corkHourChoiceDigest);
  assert.equal(corkHourChoiceDigest,'f4c7749abc5e792bea32353ba4ee92090540354b29caa9bacdb20d9b1a1d562a');
  const r=await verifiedCorkHourChoice();
  assert.deepEqual(r,release);
  assert.equal(hash(await read('scripts/cork_hour_choice.py')),r.codeSha256);
  assert.equal(hash(await read('docs/CORK-HOUR-CHOICE-PLAN.md')),r.planSha256);
  assert.equal(hash(await read('web/lib/cork-continuity-evidence.mjs')),r.parentEvidenceSha256);
  assert.doesNotMatch(raw,/ID\d\d|file_ID|baby_ID|_epoch|EEG_quality|seizures_|\/workspace|hours\.json/);
  assert.doesNotMatch(raw,/"(person|epoch|grade|rmsMedian|counts|histogram|ways|records|rows|ids|hoursByPerson)":/);
  assert.equal(r.source,corkContinuity.source);
  assert.equal(r.parentProtocol,corkContinuity.protocol);
  assert.deepEqual(r.coverage,corkContinuity.coverage.all);
  assert.equal(r.selectedMinutes,r.pairedPeople*2*60);
  assert.equal(r.pairedPeople,corkContinuity.sensitivity.complete.support.both);
  assert.equal(r.pairedPeople,corkContinuity.sensitivity.paired.support.both);
  assert.equal(r.observed.lower.value,767/960);
  assert.equal(r.observed.upper.value,1377/960);
  assert.equal(r.observed.uniform.value,12608/11520);
  assert.equal(r.shuffled.uniform.value,275/11520);
  assert.ok(r.positiveWithResampling && r.allChoicesPositive && !r.residualControlContrast);
});

test('choice and infant-resampling views never use one interval as the other',()=>{
  const choices=corkHourComparison(release);
  assert.deepEqual(choices.observed.choice95,[881/960,1238/960]);
  assert.deepEqual(choices.shuffled.choice95,[-36/960,82/960]);
  assert.equal(choices.observed.nonpositive,'0%');
  assert.equal(choices.shuffled.nonpositive,'23.4%');
  for(const key of ['observed','shuffled']) {
    const m=release[key];
    assert.deepEqual(choices[key].range,[m.lower.value,m.upper.value]);
    assert.equal(choices[key].value,m.uniform.value);
    assert.ok(!('bootstrap95' in choices[key]));
    for(const rule of ['lower','uniform','upper']) {
      const x=corkHourComparison(release,'infants',rule)[key];
      assert.deepEqual(x,m[rule]);
      assert.ok(!('choice95' in x || 'nonpositive' in x || 'range' in x));
    }
  }
  assert.ok(release.shuffled.lower.bootstrap95[1]<0 && release.shuffled.upper.bootstrap95[0]>0);
  assert.ok(release.shuffled.uniform.bootstrap95[0]<0 && release.shuffled.uniform.bootstrap95[1]>0);
  for(const args of [['all'],['infants','all'],['infants','__proto__'],['choices',null]])
    assert.throws(()=>corkHourComparison(release,...args),/verification/);
});

test('frame, source, protocol, uncertainty, discrete counts and control rules fail closed',()=>{
  for(const edit of [
    r=>r.status='insufficientSupport',r=>r.coverage.people++,r=>r.coverage.minutes--,r=>r.pairedPeople++,
    r=>r.selectedMinutes--,r=>r.selectedHours++,r=>r.protocol='x',r=>r.codeSha256='x',
    r=>r.parentProtocol='x',r=>r.parentEvidenceSha256='x',r=>r.license='CC0',
    r=>r.summariesSha256='x',r=>r.archiveSha256='x',r=>r.method.bootstrap.seed--,
    r=>r.method.bootstrap.draws--,r=>r.method.bootstrap.unit='hour',r=>r.method.control='multiple',
    r=>r.observed.lower.value+=1/1920,r=>r.shuffled.uniform.value+=1/23040,
    r=>r.observed.upper.bootstrap95[0]+=1/76800,r=>r.observed.choice95[1]+=1/1920,
    r=>r.shuffled.choice95.reverse(),r=>r.shuffled.choice95[0]=r.shuffled.lower.value-1/960,
    r=>r.observed.lower.bootstrap95.reverse(),r=>r.observed.upper.bootstrap95[1]=1,
    r=>r.shuffled.upper.value=0,r=>r.observed.upper.value=12,r=>r.observed.uniform.value=NaN,
    r=>r.observed.lower.bootstrap95=[0,0],r=>r.observed.nonpositiveProbability='<0.1%',
    r=>r.shuffled.nonpositiveProbability='0%',r=>r.shuffled.nonpositiveProbability='99.1%',
    r=>r.shuffled.nonpositiveProbability='23.456789%',r=>r.shuffled.nonpositiveProbability='23%',
    r=>r.shuffled.nonpositiveProbability=23.4,r=>r.shuffled.nonpositiveProbability='0.0%',
    r=>r.allChoicesPositive=false,r=>r.positiveWithResampling=false,r=>r.residualControlContrast=true,
    r=>r.observed.ways=123,r=>r.shuffled.lower.keys=[],r=>r.coverage.records=[]
  ]) {
    const copy=structuredClone(release);
    edit(copy);
    assert.throws(()=>reconcileCorkHourChoice(copy),/verification/,String(edit));
  }
});

test('even plausible edits, text changes and altered previous evidence reject the download source',async()=>{
  const edited=structuredClone(release);
  edited.shuffled.nonpositiveProbability='23.5%';
  assert.equal(reconcileCorkHourChoice(edited),true);
  for(const candidate of [corkHourChoiceText.replace('23.4%','23.5%'),corkHourChoiceText.trim(),
    corkHourChoiceText.replace('Previously','Recently'),'',null,'x'.repeat(8193)])
    await assert.rejects(verifiedCorkHourChoice(candidate),/verification/);
  const parent=structuredClone(corkContinuity);
  parent.source+='.';
  await assert.rejects(verifiedCorkHourChoice(corkHourChoiceText,parent),/inconsistent/);
});
