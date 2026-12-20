import test from 'node:test';
import assert from 'node:assert/strict';
import {countPairs,checkPairs,switchRule,pairExport,marginalBounds} from '../web/lib/imagery-overlap.mjs';
import {evaluate,reproduce} from '../web/lib/motor-imagery.mjs';
import {evidence} from '../web/lib/motor-imagery-evidence.mjs';

test('Switch-only rule has identifiable joint cells in the published transition counts',()=>{
  const post=switchRule(evidence,'post'),pre=switchRule(evidence,'pre');
  assert.deepEqual(post,{n:1791,omitted:127,bothCorrect:786,corrected:235,lost:580,
    bothWrong:190,ruleAccuracy:1366/1791,eegAccuracy:1021/1791});
  assert.deepEqual(pre,{n:1791,omitted:127,bothCorrect:773,corrected:187,lost:593,
    bothWrong:238,ruleAccuracy:1366/1791,eegAccuracy:960/1791});
  assert.throws(()=>switchRule(evidence,'sequence'));
  const bad=structuredClone(evidence);
  bad.exploratory.transitions.switch.post=2000;
  assert.throws(()=>switchRule(bad,'post'));
});

test('Fitted model margins constrain but do not identify joint errors',()=>{
  for(const [k,n,gain,fix,loss] of [
    ['timing',1918,62,[69,879],[7,817]],
    ['order',1918,-324,[0,493],[324,817]],
    ['personalization',641,21,[36,281],[15,260]]
  ]) {
    const r=marginalBounds(evidence.models,k);
    assert.equal(r.n,n);
    assert.equal(r.net,gain);
    assert.deepEqual(r.corrected,fix);
    assert.deepEqual(r.lost,loss);
  }
  assert.throws(()=>marginalBounds(evidence.models,'constructor'));
});

test('Identical model margins admit different same-trial overlaps',()=>{
  const example=reverse=>[0,1].flatMap(side=>[0,1].map(i=>({run:12,side,previous:0,
    pre:i,post:reverse?1-i:i,sequence:i,frozen:reverse?1-i:i,personal:i})));
  const original=countPairs([example(false)]),opposite=countPairs([example(true)]);
  const models=Object.fromEntries(['post','pre','sequence','frozen','personal'].map(k=>
    [k,{confusion:[[1,1],[1,1]]}]));
  const ref={models,exploratory:{transitions:original.transitions}};
  for(const r of [original,opposite])assert.ok(checkPairs(r,ref));
  assert.deepEqual(original.pairs.timing[0],{bothCorrect:1,corrected:0,lost:0,bothWrong:1});
  assert.deepEqual(opposite.pairs.timing[0],{bothCorrect:0,corrected:1,lost:1,bothWrong:0});
  assert.deepEqual(countPairs([example(true).reverse()]),opposite);
  for(const edit of [x=>x.pairs.timing[1].lost++,x=>x.pairs.order[0].lost=.1,
    x=>x.pairs.timing[0].id='private', x=>x.transitions.switch.total++,
    x=>x.pairs.personalization.pop(),x=>x.rows=[],x=>x.pairs.extra=[]]){
    const tmp=structuredClone(original);edit(tmp);
    assert.throws(()=>pairExport(tmp,ref));
  }
});

test('Replay pairs the same screened rows and never calibrates on run 12',()=>{
  const person=direction=>[4,8,12].flatMap(run=>[-1,1].flatMap(label=>Array.from({length:3},(_,i)=>({
    run,label,post:[direction*label,0,0],pre:[0,0,0],sequence:[i?label:0,i+1],id:'private'
  }))));
  const train=Array.from({length:30},()=>person(1)),test=Array.from({length:20},()=>person(-1));
  const {overlap,models}=evaluate(train,test);
  assert.deepEqual(overlap.pairs.personalization,Array(2).fill({bothCorrect:0,corrected:60,lost:0,bothWrong:0}));
  assert.deepEqual(overlap.pairs.timing[1],{bothCorrect:0,corrected:0,lost:180,bothWrong:0});
  const report=pairExport(overlap,{...evidence,models,exploratory:{transitions:overlap.transitions}});
  assert.deepEqual(report.scope.personalization,[12]);
  assert.ok(!JSON.stringify(report).includes('private'));
  assert.throws(()=>checkPairs(overlap,evidence));
  assert.throws(()=>countPairs([[{run:12,side:0,previous:-1,pre:0,post:1,sequence:0}]]));
});

test('Invalid raw inputs stop the replay before any paired counts are returned',async()=>{
  await assert.rejects(reproduce([]),/Select/);
  const blank=name=>({name,size:1,arrayBuffer:async()=>new Uint8Array([0]).buffer});
  const files=Array.from({length:109},(_,i)=>[4,8,12].map(run=>
    blank('S'+String(i+1).padStart(3,'0')+'R'+String(run).padStart(2,'0')+'.edf'))).flat();
  await assert.rejects(reproduce([...files,blank('SHA256SUMS.txt')]),/checksum/);
});

import {measured} from '../web/lib/imagery-pairs-evidence.mjs';
import {verifiedExport,outcomes} from '../web/lib/imagery-overlap.mjs';

test('Reference totals come from matched trial rows and fail on margin-preserving shifts',()=>{
  const {pairs,transitions}=structuredClone(measured);
  const overlap={pairs,transitions};
  const totals=Object.values(pairs).map(rows=>outcomes.map(k=>rows[0][k]+rows[1][k]));
  assert.deepEqual(totals,[[779,322,260,557],[825,276,600,217],[252,129,108,152]]);
  assert.deepEqual(verifiedExport(overlap,evidence),measured);
  assert.throws(()=>verifiedExport(overlap,{...evidence,protocol:'changed'}));
  for(const rows of Object.values(pairs))for(const cell of rows){
    cell.bothCorrect++;
    cell.bothWrong++;
    cell.corrected--;
    cell.lost--;
    assert.ok(checkPairs(overlap,evidence));
    assert.throws(()=>verifiedExport(overlap,evidence));
    cell.bothCorrect--;
    cell.bothWrong--;
    cell.corrected++;
    cell.lost++;
  }
});
