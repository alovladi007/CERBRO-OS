import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectSleepPairs,scopes,pairs,outcomes,windowBreakdown} from '../web/lib/sleep-overlap.mjs';
import {evidence} from '../web/lib/sleep-forest-evidence.mjs';
import {forestResults,wireForest} from '../web/app/js/views/sleep-forest.mjs';

test('All nine forest comparisons agree with the original margins and both disjoint scopes',()=>{
  const results=inspectSleepPairs(evidence);
  for(const [key,methods] of Object.entries(pairs)){
    const {refined,inside,outside}=windowBreakdown(...methods);
    for(const scope of scopes){
      const row=results[scope][key];
      const limits={full:refined,sleepContext:inside,outside}[scope];
      assert.equal(row.people,78);
      for(const cell of outcomes){
        const value=row.stages.reduce((s,r)=>s+r[cell],0);
        assert.ok(value>=limits[cell][0] && value<=limits[cell][1]);
      }
      const {html,status}=forestResults(scope,key);
      assert.doesNotMatch(html+status,/NaN|undefined/);
      assert.match(html,/Possible from margins.*Measured pairs/);
    }
  }
  assert.throws(()=>forestResults('invalid','combined-eeg'));
  assert.throws(()=>forestResults('full','constructor'));
  const extra=structuredClone(evidence);
  extra.scopes.full['combined-eeg'].stages[0].identifier='example';
  assert.throws(()=>inspectSleepPairs(extra));
});

test('Combined versus EEG preserves the direction reversal and person-level interval',()=>{
  const summary=scope=>evidence.scopes[scope]['combined-eeg'];
  const full=summary('full');
  assert.deepEqual(outcomes.map(k=>full.stages.reduce((s,r)=>s+r[k],0)),[333774,17524,10265,47353]);
  const wake=scope=>summary(scope).stages[0];
  assert.equal(wake('sleepContext').corrected-wake('sleepContext').lost,-617);
  assert.equal(wake('outside').corrected-wake('outside').lost,2768);
  const pp=r=>[r.value,...r.bootstrap95].map(n=>(100*n).toFixed(3));
  assert.deepEqual(pp(full.personMeanChange),['1.757','1.222','2.310']);
  assert.deepEqual(pp(full.pooledChange),['1.775','1.238','2.334']);
  assert.equal(full.stages[3].corrected-full.stages[3].lost,-116);
  assert.match(forestResults('full','combined-eeg').html,/7,992–62,669.*17,524/);
});

test('Forest controls swap aggregate tables and keep focus regions separate from linear results',()=>{
  const state={}, get=id=>state[id]??={};
  get('forest-scope').value='full';get('forest-pair').value='combined-eeg';
  let updates=0;
  wireForest(get,(element,label)=>{
    assert.equal(element,get('forest-report'));assert.equal(label,'Forest study');updates++;
  });
  assert.match(get('forest-status').textContent,/17,524.*10,265/);
  get('forest-scope').value='outside';get('forest-scope').onchange();
  assert.match(get('forest-status').textContent,/4,006.*1,238/);
  get('forest-pair').value='eeg-progress';get('forest-pair').onchange();
  assert.match(get('forest-status').textContent,/21,338.*6,867/);
  assert.doesNotMatch(get('forest-report').innerHTML,/17,524|17,752/);
  assert.equal(updates,3);
  const sw=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const asset of ['lib/sleep-forest-evidence','app/js/views/sleep-forest'])assert.ok(sw.includes(asset+'.mjs'));
});
