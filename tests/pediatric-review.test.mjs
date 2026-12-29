import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePediatric, reviewPediatric, BANDS, PEDIATRIC_INPUT, PEDIATRIC_BYTES, PEDIATRIC_INDEX } from '../web/lib/pediatric-review.mjs';

const record=(key,person,plannedSeconds=100,recordedSeconds=90,usableSeconds=80)=>
  ({key,person,plannedSeconds,recordedSeconds,usableSeconds});
function fixture(n=5) {
  const heldOut=Array.from({length:n},(_,i)=>({person:'subject'+i,family:'household'+i,ageMonths:90}));
  return {schema:PEDIATRIC_INPUT,sourceSha256:'a'.repeat(64),protocolSha256:'b'.repeat(64),
    development:[{person:'trainer',family:'original'}],heldOut,
    recordings:heldOut.map(({person},i)=>record('visit'+i,person))};
}
const bytes=obj=>new TextEncoder().encode(JSON.stringify(obj));

test('School-age coverage and conservative simultaneous bounds are based on families',()=>{
  const report=reviewPediatric(bytes(fixture()));
  const b=report.bands[1];
  assert.deepEqual(report.bands.map(x=>x.band),BANDS);
  assert.equal(b.families,5);
  assert.equal(b.usableFraction,.8);
  assert.equal(b.recordedFraction,.9);
  assert.equal(b.missingFraction,.1);
  assert.equal(b.rejectedFraction,.1);
  assert.equal(b.usableBounds95[0],Math.floor((.8-Math.sqrt(Math.log(160)/10))*1000)/1000);
  assert.equal(b.usableBounds95[1],1);
  assert.doesNotMatch(JSON.stringify(report),/subject0|household|trainer|visit0|ageMonths|plannedSeconds|inputSha/);
});

test('Combine repeat sessions before people, then weight siblings within family',()=>{
  const input=fixture();
  input.recordings.push(record('return','subject0',300,0,0)); // 80 / 400 = .2
  input.heldOut.push({person:'sibling',family:'household0',ageMonths:120});
  input.recordings.push(record('extra','sibling',1000,1000,1000)); // equal family mean (.2+1)/2
  const b=analyzePediatric(input).bands[1];
  assert.equal(b.people,6);
  assert.equal(b.families,5);
  assert.equal(b.usableFraction,.76);
  input.recordings.reverse();
  input.heldOut.reverse();
  assert.deepEqual(analyzePediatric(input).bands[1],b);
});

test('Five people in four families and empty groups are equally suppressed',()=>{
  const a=fixture(), b=fixture(1);
  a.heldOut[4].family=a.heldOut[3].family;
  const report=analyzePediatric(a);
  assert.deepEqual(report.bands, BANDS.map(band=>({band,withheld:true})));
  assert.deepEqual(report,analyzePediatric(b));
  const c=fixture(100);
  c.heldOut.forEach(p=>p.ageMonths=null);
  const r=analyzePediatric(c);
  assert.equal(r.bands[3].families,100);
  assert.ok(r.bands[3].usableBounds95[0]>.6);
  assert.ok(r.bands[3].usableBounds95[1]<1);
});

test('Enrollment cut points are inclusive and planned absence counts as missing',()=>{
  const a=fixture(20);
  const months=[0,71,72,143,144,215];
  for (let i=0;i<20;i++) {
    a.heldOut[i].ageMonths=i>=15 ? null : months[2*Math.floor(i/5)+i%2];
    a.recordings[i].recordedSeconds=0;
    a.recordings[i].usableSeconds=0;
  }
  for (const b of analyzePediatric(a).bands) {
    assert.equal(b.people,5);
    assert.equal(b.missingFraction,1);
    assert.equal(b.usableFraction,0);
    assert.equal(b.usableBounds95[0],0);
  }
});

test('Prevent person and family leakage, omitted plans and malformed or oversized imports',()=>{
  for (const edit of [
    x=>x.development[0].person='SuBject0',x=>x.development[0].family='Household0',
    x=>x.heldOut[0].family='unknown',x=>x.heldOut[0].ageMonths=-1,x=>x.heldOut[0].ageMonths=216,
    x=>x.heldOut[0].ageMonths=11.2,x=>x.heldOut[0].ageMonths='0',x=>x.heldOut.push({...x.heldOut[0],ageMonths:12}),
    x=>x.heldOut[0].birthdate='extra',x=>x.development=[],x=>x.development.push(x.development[0]),
    x=>x.recordings.pop(),x=>x.recordings.push(x.recordings[0]),x=>x.recordings[0].person='trainer',
    x=>x.recordings[0].plannedSeconds=0,x=>x.recordings[0].recordedSeconds=101,
    x=>x.recordings[0].usableSeconds=95,x=>x.recordings[0].usableSeconds=-1,
    x=>x.recordings[0].plannedSeconds=604801,x=>x.protocolSha256='bad',x=>x.clinicalNote='extra',
  ]) {
    const data=fixture();
    edit(data);
    assert.throws(()=>analyzePediatric(data));
  }
  assert.throws(()=>reviewPediatric(new Uint8Array(PEDIATRIC_BYTES+1)));
  assert.throws(()=>reviewPediatric(new Uint8Array([255,254])));
});
test('Public age coverage includes only broad metadata and no quality inference',()=>{
  assert.equal(PEDIATRIC_INDEX.scope,'published-metadata-only');
  assert.deepEqual(PEDIATRIC_INDEX.bands.map(b=>b.people),[5,9,5]);
  assert.equal(PEDIATRIC_INDEX.bands.reduce((n,b)=>n+b.listed,0),556);
  assert.doesNotMatch(JSON.stringify(PEDIATRIC_INDEX),/chb\d\d|\.edf|ageMonths|usableFraction/);
});
