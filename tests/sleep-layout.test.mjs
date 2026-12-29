import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {identifyPair} from '../web/lib/sleep-epoch.mjs';
import {pairs} from '../web/lib/sleep-pairs.mjs';
import {telemetryPairs} from '../web/lib/telemetry-pairs.mjs';
import {recordReader, classifyEpoch, summarizeNight} from '../web/lib/sleep-layout.mjs';

test('197 published nights require exactly their own verified reference',()=>{
  assert.equal(pairs.size,153);
  assert.equal(telemetryPairs.size,44);
  assert.equal(new Set([...pairs,...telemetryPairs].flat()).size,394);
  const hash=createHash('sha256').update(readFileSync(new URL('../web/lib/telemetry-pairs.mjs',import.meta.url))).digest('hex');
  assert.equal(hash,'06e586c801e1b241f3e7602453496a641a847cb92cd6e4d20a46cc42355500b1');
  for(const [list,group] of [[pairs,'Cassette'],[telemetryPairs,'Telemetry']]){
    for(const [x,y] of list){
      assert.equal(identifyPair(x,y),group);
      assert.throws(()=>identifyPair(y,x),/Checksums/);
      assert.throws(()=>identifyPair(x,[...list.values()].find(k=>k!==y)),/Checksums/);
      assert.throws(()=>identifyPair(x,[...(list===pairs?telemetryPairs:pairs).values()][0]),/Checksums/);
    }
  }
  assert.throws(()=>identifyPair('x',undefined));
});

const gains=[[.5,50],[2,-100],[.25,-4]];
function example(seconds,count) {
  const length=100*seconds, counts=[length,length,length,4,1];
  const bytes=new DataView(new ArrayBuffer(2*count*(length*3+5)));
  const expected=[[],[],[]];
  let j=0;
  for(let r=0;r<count;r++){
    for(let lead=0;lead<3;lead++)for(let k=0;k<length;k++){
      const x=20+lead*5000+300*r-(k%300);
      bytes.setInt16(j,x,true); j+=2;
      expected[lead].push(x*gains[lead][0]+gains[lead][1]);
    }
    for(let k=0;k<5;k++){bytes.setInt16(j,-32768,true);j+=2;}
  }
  return {bytes,counts,expected};
}
for(const [seconds,count] of [[10,3],[10,7],[10,8],[30,3],[60,2]]){
  test('Grouped EDF '+count+' × '+seconds+' s retains every calibrated sample in its own lead',()=>{
    const {bytes,counts,expected}=example(seconds,count);
    const {epochs,trailingSeconds,read}=recordReader(bytes,seconds,count,counts,gains);
    assert.equal(epochs,Math.floor(count*seconds/30));
    assert.equal(trailingSeconds,count*seconds-epochs*30);
    for(let i=0;i<epochs;i++){
      const row=read(i);
      for(let k=0;k<3;k++){
        const values=expected[k].slice(i*3000,(i+1)*3000);
        assert.deepEqual(Array.from(row[k].data),values);
        assert.equal(row[k].span,Math.max(...values)-Math.min(...values));
      }
    }
    for(const i of [epochs,-1,NaN,.5])assert.throws(()=>read(i),/outside/);
  });
}
test('Malformed layouts never supply partial samples',()=>{
  const {bytes,counts}=example(10,5);
  for(const [seconds,n,c,g] of [[10,2,counts,gains],[10,4,counts,gains],[10,5,[999,1000,1000,5,1],gains],
    [10,5,[1000,1000,1000,5,0],gains],[10,5,counts,[[1,0],[1,0],[NaN,2]]],[15,5,counts,gains]]){
    assert.throws(()=>recordReader(bytes,seconds,n,c,g));
  }
});
test('Movement and unknown stages keep their positions across signal failures',()=>{
  const labels=['W','W','?','M','2','2','3','4'];
  const leads=Array(3).fill({passed:true});
  const epoch=i=>{
    const label=labels[i];
    return {label,reason:classifyEpoch(label,[1,2,3].includes(i)?[...leads.slice(0,2),{passed:false}]:leads)};
  };
  const r=summarizeNight({labels,epoch});
  assert.deepEqual(r.totals,{retained:5,movement:1,unknown:1,amplitude:1});
  assert.deepEqual(r.reasons.slice(0,5),['retained','amplitude','unknown','movement','retained']);
  assert.equal(r.changes,5);
});
