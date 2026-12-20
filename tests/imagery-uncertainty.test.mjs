import test from 'node:test';
import assert from 'node:assert/strict';
import {resampleCounts} from '../web/lib/imagery-uncertainty.mjs';
const create=vector=>({timing:vector,order:vector,personalization:vector,private:'excluded'});

test('Cluster resampling uses pooled denominators, shared draws and complete groups',()=>{
  const rows=Array.from({length:20},(_,i)=>create(i%2?[1,1,1,1]:[3,4,2,1]));
  const result=resampleCounts(rows);
  assert.equal(result.participants,20);
  assert.equal(result.draws,10000);
  const {timing,order,personalization}=result.estimates;
  assert.deepEqual(timing,order);
  assert.deepEqual(order,personalization);
  assert.equal(timing.correctionRate.estimate,5/7);
  assert.equal(timing.lossRate.estimate,3/7);
  assert.equal(timing.changed.estimate,8/14);
  assert.equal(timing.net.estimate,2/14);
  assert.ok(timing.net.bootstrap95[0]<timing.net.estimate);
  assert.ok(timing.net.bootstrap95[1]>timing.net.estimate);
  assert.ok(!JSON.stringify(result).includes('excluded'));
  assert.deepEqual(result,resampleCounts(rows));
});

test('No empty clusters, oversized runs, negative cells or undefined conditional rates',()=>{
  for(const row of [[0,1,0,4],[1,0,4,0],[-1,2,3,4],[1,3,4,8],[1,3,2.5,4],[1,3,4]])
    assert.throws(()=>resampleCounts(Array(20).fill(create(row))));
  assert.throws(()=>resampleCounts(Array(19).fill(create([1,2,3,4]))));
});

import {intervals} from '../web/lib/imagery-intervals-evidence.mjs';
import {checkIntervals} from '../web/lib/imagery-uncertainty.mjs';
import {measured} from '../web/lib/imagery-pairs-evidence.mjs';
import {comparisonBody,wirePairs} from '../web/app/js/views/imagery-pairs.mjs';

test('Published conditional denominators match the replay and uncertainty gates local export',()=>{
  for(const [key,rows] of Object.entries(measured.pairs)){
    const counts=field=>rows[0][field]+rows[1][field];
    const item=intervals.estimates[key];
    assert.equal(item.correctionRate.estimate,counts('corrected')/(counts('corrected')+counts('bothWrong')));
    assert.equal(item.lossRate.estimate,counts('lost')/(counts('lost')+counts('bothCorrect')));
    assert.equal(item.net.estimate,(counts('corrected')-counts('lost'))/(key==='personalization'?641:1918));
    assert.match(comparisonBody(key),/10,000 draws/);
  }
  assert.match(comparisonBody('timing'),/-0.05 pp to \+6.58 pp/);
  assert.match(comparisonBody('order'),/first method had higher/);
  const elements={},get=k=>elements[k]??={value:'timing'};
  const ready=wirePairs(get);
  const overlap={pairs:measured.pairs,transitions:measured.transitions};
  ready({overlap,uncertainty:intervals});
  assert.equal(get('pairs-export').disabled,false);
  assert.match(get('counts').innerHTML,/verified local replay/);
  for(const mutate of [v=>v.seed++,v=>v.ids=[],v=>v.estimates.order.changed.estimate=NaN,
    v=>v.estimates.timing.net.bootstrap95.reverse(),v=>delete v.estimates.personalization]){
    const altered=structuredClone(intervals);
    mutate(altered);
    assert.throws(()=>checkIntervals(altered,intervals));
    assert.throws(()=>ready({overlap,uncertainty:altered}));
    assert.equal(get('pairs-export').disabled,true);
  }
  ready(null);
  assert.match(get('counts').innerHTML,/two independent calculations/);
});
