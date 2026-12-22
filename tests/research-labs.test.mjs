import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LABS,runResearchPilot} from '../web/lib/research-labs.mjs';
const fixtures=JSON.parse(readFileSync(new URL('./fixtures/research-pilots.json',import.meta.url)));
test('all twelve independent synthetic lab references match across three scenarios',()=>{
  assert.equal(new Set(LABS.map(l=>l.id)).size,12);
  function close(a,b) {
    if(Array.isArray(b)){assert.equal(a.length,b.length);b.forEach((v,i)=>close(a[i],v));}
    else if(typeof b==='number')assert.ok(Math.abs(a-b)<1e-10,`${a} vs ${b}`);
    else assert.equal(a,b);
  }
  for(const [c,reference] of fixtures.entries())for(const lab of LABS){
    const r=runResearchPilot(lab.id,c);assert.equal(r.classification,'synthetic');
    assert.deepEqual(Object.keys(r.metrics).sort(),Object.keys(reference[lab.id]).sort());
    for(const k of Object.keys(r.metrics))close(r.metrics[k],reference[lab.id][k]);
    assert.equal(r.series.labels.length,r.series.reference.length);assert.equal(r.series.labels.length,r.series.observed.length);
  }
});
test('research pilot rejects arbitrary algorithms and invalid challenge',()=>{
  for(const id of ['__proto__','constructor','not-a-lab'])assert.throws(()=>runResearchPilot(id,0));
  for(const c of [-1,3,1.5,NaN,'1'])assert.throws(()=>runResearchPilot('bci',c));
});
