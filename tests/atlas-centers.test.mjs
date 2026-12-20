import assert from 'node:assert/strict';
import test from 'node:test';
import { evidence } from '../web/lib/atlas-centers-evidence.mjs';
import { evidence as source } from '../web/lib/connectome-evidence.mjs';
import { displayCenters } from '../web/app/js/views/atlas-centers.mjs';

const mean=x=>x.reduce((a,b)=>a+b)/x.length;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12);
const range=(data,limits)=>{close(Math.min(...data),limits[0]);close(Math.max(...data),limits[1]);};

test('aggregate center comparisons preserve original order, session totals and group sizes',()=>{
  assert.equal(evidence.plan,'2c8c24d00a2202af47850e20b46aa41724bf9cd8');
  assert.deepEqual(evidence.sites,Object.keys(source.sites));
  assert.equal(evidence.license,'CC BY 4.0');
  assert.equal(evidence.doi,source.doi);
  assert.deepEqual(Object.values(source.sites),[16,26,9,21]);
  assert.equal(Object.keys(evidence.studies).length,4);
  for(const [key,study] of Object.entries(evidence.studies)){
    assert.equal(source.studies[key].sessions,key.endsWith('full')?121:72);
    assert.deepEqual(Object.keys(study),['raw','adjusted']);
    for(const r of Object.values(study)){
      assert.deepEqual(Object.keys(r).sort(),['different','heldEEG','heldFMRI','matrix','omissionRange','same']);
      for (const row of [r.heldEEG,r.heldFMRI,...r.matrix]){
        assert.equal(row.length,4);
        assert.ok(row.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
      }
      const match=r.matrix.map((row,i)=>row[i]);
      const off=r.matrix.flatMap((row,i)=>row.filter((_,j)=>i!==j));
      assert.equal(off.length,12);
      close(mean(match),r.same.mean);
      close(mean(off),r.different.mean);
      range(match,r.same.limits);
      range(off,r.different.limits);
      const means=match.map((_,k)=>{
        const keep=r.matrix.flatMap((line,i)=>line.filter((_,j)=>i!==k&&j!==k&&i!==j));
        assert.equal(keep.length,6);
        return mean(keep);
      });
      range(means,r.omissionRange);
    }
  }
});

test('duration, direction and projection remain distinct in all eight displays',()=>{
  for(const atlas of ['desikan','destrieux'])for(const time of ['full','short'])for(const mode of ['raw','adjusted']){
    const {summary,body,matrix}=displayCenters(atlas,time,mode);
    const row=evidence.studies[atlas+'-'+time][mode];
    assert.ok(summary.includes(row.different.mean.toFixed(4)));
    assert.equal((matrix.match(/<strong>/g)||[]).length,4);
    for (const x of [...row.heldEEG,...row.heldFMRI]) assert.ok(body.includes(x.toFixed(4)));
  }
  assert.match(displayCenters('desikan','full','adjusted').summary,/0.3516.*0.3522/);
  assert.match(displayCenters('destrieux','short','raw').summary,/0.2702/);
  assert.throws(()=>displayCenters('desikan','all','raw'));
  assert.throws(()=>displayCenters('desikan','short','rank'));
});
