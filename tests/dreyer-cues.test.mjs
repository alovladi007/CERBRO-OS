import test from 'node:test';
import assert from 'node:assert/strict';
import {evidence as archive} from '../web/lib/dreyer-inventory-evidence.mjs';
import {evidence} from '../web/lib/dreyer-cues-evidence.mjs';
import {schedule,cuePanel} from '../web/app/js/views/dreyer-cues.mjs';
import {scoreTable} from '../web/lib/foundation-validation.mjs';

test('original release directory is distinct from converted events and EEG verification',()=>{
  assert.equal(archive.signalsVerified,false);
  assert.equal(archive.distributed.motorRuns,520);
  assert.equal(archive.benchmarkCandidates.motorRuns,484);
  assert.equal(evidence.distributedRuns,519);
  assert.equal(evidence.distributedEvents,20752);
  assert.equal(evidence.identifiers,81);
  assert.equal(evidence.scopes.all.runs,483);
  assert.equal(evidence.scopes.all.events,19312);
  assert.match(cuePanel,/20 conflicting hand labels/);
  assert.equal(evidence.eventsSha256,'9cae37ec776500be4c4902714d3cd9be56818403088c9331cf0c41c7f0f70b05');
});

test('every aggregate table agrees with its margins and both acquisition phases',()=>{
  const {all,acquisition,feedback}=evidence.scopes;
  for(const key of Object.keys(all.rules)){
    for(const group of [all,acquisition,feedback]){
      const r=group.rules[key], s=scoreTable(r.confusion);
      assert.equal(group.sharedSchedules,0);
      assert.equal(s.n,group.events);
      assert.ok(Math.abs(s.accuracy-r.accuracy)<1e-12);
      assert.ok(Math.abs(s.balanced-r.balanced)<1e-12);
      for(const name of ['balanced','equalPerson']){
        const [lo,hi]=r[name+'95'];
        assert.ok(0<=lo&&lo<=r[name]&&r[name]<=hi&&hi<=1);
      }
    }
    for(let i=0;i<2;i++)for(let j=0;j<2;j++)
      assert.equal(all.rules[key].confusion[i][j],
        acquisition.rules[key].confusion[i][j]+feedback.rules[key].confusion[i][j]);
  }
});

test('changing scope and averaging changes the displayed estimand',()=>{
  assert.match(schedule('all','balanced').status,/19,312.*67.70%/);
  assert.match(schedule('all','equalPerson').status,/67.73%/);
  assert.match(schedule('acquisition','balanced').status,/6,480.*67.08%/);
  assert.match(schedule('feedback','equalPerson').status,/12,832.*68.07%/);
  assert.match(schedule('feedback','balanced').status,/12,832.*68.02%/);
  assert.throws(()=>schedule('all','accuracy'));
  assert.throws(()=>schedule('constructor','balanced'));
});
