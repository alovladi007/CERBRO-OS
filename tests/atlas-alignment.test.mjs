import test from 'node:test';
import assert from 'node:assert/strict';
import {evidence as maps} from '../web/lib/connectome-evidence.mjs';
import {evidence} from '../web/lib/atlas-alignment-evidence.mjs';
import {verifyAtlas,inputs,protocol,project,layout,observed,omissions,sampler,randomize} from '../web/lib/atlas-alignment.mjs';

const near=(x,y)=>assert.ok(Math.abs(x-y)<=1e-12,x+' vs '+y);
test('Residuals are orthogonal to every endpoint and class indicator',()=>{
  for(const m of [4,34,74]){
    const ix=layout(m);
    const raw=Array.from(ix.from,(_,k)=>Math.sin(k*2.82));
    const shifted=raw.map((v,k)=>v+Math.cos(ix.from[k])+Math.cos(ix.to[k])+3*ix.kind[k]);
    const a=project(raw,ix),b=project(shifted,ix);
    const classSums=[0,0,0,0],nodeSums=new Float64Array(2*m);
    for(let k=0;k<ix.edges;k++){
      near(a.residual[k],b.residual[k]);
      classSums[ix.kind[k]]+=a.residual[k];
      nodeSums[ix.from[k]]+=a.residual[k];
      nodeSums[ix.to[k]]+=a.residual[k];
    }
    for(const v of [...classSums,...nodeSums])near(v,0);
    near(a.residual.reduce((s,v)=>s+v*v,0),1);
    assert.throws(()=>project(new Float64Array(ix.edges),ix));
  }
});

test('Sampler preserves homologue mapping and never mutates labels',()=>{
  const a=sampler(42317,34),b=sampler(42317,34);
  for(let i=0;i<200;i++){
    const p=a();
    assert.deepEqual(p,b());
    assert.equal(new Set(p).size,68);
    for(let j=0;j<34;j++)assert.equal(p[j]+34,p[j+34]);
  }
  assert.throws(()=>sampler(0,34));
  assert.throws(()=>layout(1));
});

for(const [key,item] of Object.entries(inputs))test(key+' reproduces the group map, each omitted pair and the first 9,999 draws',async()=>{
  assert.equal(evidence.protocol,protocol);
  const atlas=maps.studies[key+'-full'].atlas;
  const r=evidence.studies[key];
  assert.equal(await verifyAtlas(atlas,key),r.pin);
  assert.equal(item.seed,r.seed);
  const edited=structuredClone(atlas);
  edited.alpha[0]+=.000001;
  await assert.rejects(verifyAtlas(edited,key));
  const obs=observed(atlas);
  near(obs.raw,r.observed.raw);near(obs.adjusted,r.observed.adjusted);
  assert.equal(obs.classes.reduce((s,row)=>s+row.count,0),atlas.fmri.length);
  const omitted=omissions(atlas);
  assert.equal(omitted.length,item.pairs);
  for (const [i,row] of omitted.entries()){
    near(row.raw,r.omissions[i].raw);near(row.adjusted,r.omissions[i].adjusted);
    assert.equal(row.left,r.omissions[i].left);
    assert.equal(row.right,r.omissions[i].right);
  }
  const actual=randomize(atlas,item.seed,9999).full;
  for(const metric of ['raw','adjusted']){
    const summary=r.prefix[metric];
    for(const k of ['mean','sd','tail','fraction'])near(actual[metric][k],summary[k]);
    summary.range95.forEach((n,i)=>near(actual[metric].range95[i],n));
    const full=r.full[metric];
    assert.equal(full.draws,999999);
    assert.equal(full.fraction,(full.tail+1)/1000000);
    assert.ok(full.tail>=summary.tail && full.tail<=full.draws);
  }
});
