import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {imageryCalibration as original} from '../web/lib/imagery-calibration-evidence.mjs';
import {calibrationComparison} from '../web/lib/imagery-calibration.mjs';
import {blendSetting,participantBlendBounds,verifiedImageryBlend,imageryBlendDigest} from '../web/lib/imagery-blend.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=data=>createHash('sha256').update(data).digest('hex');

test('independent ranking and cue calculations reproduce the entire published receipt',async()=>{
  const {report,text}=await verifiedImageryBlend();
  const raw=read('docs/IMAGERY-BLEND-RESULTS.json');
  assert.equal(text,raw.toString('utf8'));
  assert.deepEqual(report,JSON.parse(text));
  assert.equal(hash(raw),imageryBlendDigest);
  assert.equal(hash(read('scripts/imagery_blend.py')),report.scriptSha256);
  for(const [path,pin] of Object.entries(report.inputs))assert.equal(hash(read(path)),pin);
  assert.equal(report.targets,40);
  assert.equal(report.donors,20);
  assert.equal(report.commonCues,600);
  assert.doesNotMatch(text,/S\d{3}R\d{2}|\.edf|personId|scoreRows|predictionRows/);
});

test('disagreements use the appropriate cues and controls without adding exposures',()=>{
  for(const [key,count,p,d,b,left,right] of [
    ['postOne',265,117,148,145,-3,0],['postTwo',257,118,139,138,-9,8],
    ['preOne',293,136,157,149,2,-10],['anteriorOne',275,144,131,132,27,-26]
  ]){
    const t=blendSetting(original,key).cueTables;
    const combined=t.pooled;
    assert.equal(combined.cues,600);
    assert.equal(combined.conflicts,count);
    assert.equal(t.left.netVsDonor,left);
    assert.equal(t.right.netVsDonor,right);
    assert.equal(combined.netVsPersonal,b-p);
    assert.equal(combined.netVsDonor,b-d);
    assert.deepEqual(combined.conflictHits,{personal:p,donor:d,blend:b});
    assert.equal(combined.conflictAccuracy.blend,b/count);
    assert.equal(combined.missedByBlend,count-b);
    assert.equal(combined.oracleCorrect,600-combined.cells.bothWrong);
    for(const k of Object.keys(combined.cells))assert.equal(combined.cells[k],t.left.cells[k]+t.right.cells[k]);
  }
  assert.throws(()=>blendSetting(original,'realMinusShuffled'));
  assert.throws(()=>blendSetting(original,'__proto__'));
});

test('the third pairing raises the lower bound on strict double wins',()=>{
  const {participantBounds,signMargins}=blendSetting(original,'postOne');
  const {blendDonor,blendPersonal,personalDonor}=signMargins;
  const naiveMinimum=Math.max(0,blendDonor.wins+blendPersonal.wins-40);
  assert.equal(naiveMinimum,0);
  assert.equal(blendDonor.wins-personalDonor.wins,5);
  assert.deepEqual(participantBounds,{strictlyAboveBoth:[5,17],strictlyBelowBoth:[0,11],atLeastBoth:[11,22]});
  assert.equal(blendPersonal.winsAmongAll,21/40);
  assert.equal(blendPersonal.winsAmongNonTies,21/32);
  assert.equal(blendPersonal.fairSignReference.sequences,2**32);
  assert.equal(blendPersonal.fairSignReference.fraction,0.055092082591727376);
  assert.deepEqual(blendPersonal,blendSetting(original,'preOne').signMargins.blendPersonal);
});

test('all two-person rankings agree with enumeration including the impossible cycles',()=>{
  const orders=[];
  for(const b of [0,1,2])for(const p of [0,1,2])for(const d of [0,1,2]){
    const ranks=[b,p,d];
    if(new Set(ranks).size===Math.max(...ranks)+1)orders.push(ranks);
  }
  assert.equal(orders.length,13);
  const known=new Map();
  for(const first of orders)for(const second of orders){
    const people=[first,second];
    const signs=[[0,1],[0,2],[1,2]].map(([a,b])=>[1,0,-1].map(sign=>
      people.filter(r=>Math.sign(r[a]-r[b])===sign).length));
    const key=JSON.stringify(signs);
    if(!known.has(key))known.set(key,[[],[],[]]);
    const [best,worst,weak]=known.get(key);
    best.push(people.filter(([b,p,d])=>b>p && b>d).length);
    worst.push(people.filter(([b,p,d])=>b<p && b<d).length);
    weak.push(people.filter(([b,p,d])=>b>=p && b>=d).length);
  }
  const margins=[[2,0,0],[1,1,0],[1,0,1],[0,2,0],[0,1,1],[0,0,2]];
  for(const bp of margins)for(const bd of margins)for(const pd of margins){
    const expected=known.get(JSON.stringify([bp,bd,pd]));
    if(!expected)assert.throws(()=>participantBlendBounds(bp,bd,pd));
    else assert.deepEqual(Object.values(participantBlendBounds(bp,bd,pd)),
      expected.map(values=>[Math.min(...values),Math.max(...values)]));
  }
  for(const malformed of [[-1,3,0],[41,0,0],[1.5,.5,0],[0,0,0],[1,0],[,1,1]]){
    assert.throws(()=>participantBlendBounds(malformed,malformed,malformed));
  }
});

test('detect impossible overlap even when each pair and its confusion totals still reconcile',async()=>{
  const altered=structuredClone(original);
  const pair=altered.contrasts.post['personal-donor'];
  pair.corrected[0]++;
  pair.lost[0]++;
  assert.doesNotThrow(()=>calibrationComparison(altered,'post','personal-donor'));
  assert.throws(()=>blendSetting(altered,'postOne'));
  await assert.rejects(verifiedImageryBlend(altered));
  const changed=structuredClone(original);
  changed.source+=' extra';
  await assert.rejects(verifiedImageryBlend(changed));
});
