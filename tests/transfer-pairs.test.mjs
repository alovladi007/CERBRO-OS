import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transferPairs} from '../web/lib/transfer-pairs-evidence.mjs';
import {validatePairs,pairResults,wireTransferPairs} from '../web/app/js/views/transfer-pairs.mjs';
import {comparisonBody} from '../web/app/js/views/imagery-pairs.mjs';

test('All eight comparisons agree with the published models and cohort totals',()=>{
  assert.ok(validatePairs(transferPairs));
  for(const [key,cohort] of Object.entries(transferPairs.cohorts)){
    for(const pair of Object.keys(cohort.comparisons)){
      const html=pairResults(key,pair);
      assert.ok(html.includes(cohort.trials.toLocaleString('en-US')));
      assert.doesNotMatch(html,/NaN|undefined/);
    }
  }
  const result=pairResults('external','spatial-post');
  for(const text of ['394','270','124','+5.23 pp','-0.63 pp','+9.31 pp'])assert.ok(result.includes(text),text);
  for(const change of [v=>v.protocol='other', v=>v.cohorts.source.trials--,
    v=>v.cohorts.external.comparisons['spatial-post'].rows[0].corrected++,
    v=>v.cohorts.source.comparisons['post-pre'].balanced.bootstrap95.reverse()]){
    const bad=structuredClone(transferPairs);change(bad);
    assert.throws(()=>validatePairs(bad));
  }
});

test('Switching cohort preserves comparison, replaces prior details and updates the next action',()=>{
  const elements={},get=key=>elements[key]??={};
  get('cohort').value='external';
  get('pair').value='spatial-post';
  wireTransferPairs(get);
  assert.match(get('results').innerHTML,/2,346/);
  assert.match(get('other').textContent,/PhysioNet/);
  get('pair').value='post-pre';
  get('pair').onchange();
  assert.match(get('results').innerHTML,/610/);
  get('other').onclick();
  assert.equal(get('pair').value,'post-pre');
  assert.match(get('results').innerHTML,/322/);
  assert.match(get('other').textContent,/Graz/);
  assert.match(get('results').innerHTML,/timing check/);
});

test('Simulation sensitivity is limited to timing and all new views are cached',()=>{
  const timing=comparisonBody('timing');
  for(const s of ['43 / 100','95 / 100','+0.006','-0.052'])assert.ok(timing.includes(s));
  assert.ok(!comparisonBody('order').includes('mi-stability'));
  const sw=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const s of ['imagery-resampling-evidence','transfer-pairs-evidence','views/transfer-pairs'])
    assert.ok(sw.includes(s+'.mjs'));
});
