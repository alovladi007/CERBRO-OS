import test from 'node:test';
import assert from 'node:assert/strict';
import {maskFixture} from './lesion-masks-fixture.mjs';
import {parseLesionMask} from '../web/lib/lesion-masks.mjs';
import {compareLesionBoundaries as compare,BOUNDARY_POINT_LIMIT} from '../web/lib/lesion-boundaries.mjs';

function mask(shape,values,affine=null,extra={}){
  const bytes=maskFixture({shape,values,...extra});
  if(affine){
    const view=new DataView(bytes.buffer);
    for(let axis=0;axis<3;axis++){
      view.setFloat32(80+4*axis,Math.hypot(...affine.map(r=>r[axis])),true);
      affine[axis].forEach((v,j)=>view.setFloat32(280+16*axis+4*j,v,true));
    }
  }
  return parseLesionMask(bytes);
}
const near=(x,y)=>assert.ok(typeof x==='number'&&Math.abs(x-y)<1e-11,String(x)+' vs '+String(y));

// Independent dense oracle with explicit neighbour coordinates, full world
// transforms including translation and all-to-all Euclidean point distances.
function enumerate(m){
  const [nx,ny,nz]=m.shape,v=m.voxels;
  const inside=(x,y,z)=>x>=0&&y>=0&&z>=0&&x<nx&&y<ny&&z<nz&&v[(z*ny+y)*nx+x];
  const out=[];
  for(let x=0;x<nx;x++)for(let y=0;y<ny;y++)for(let z=0;z<nz;z++){
    if(!inside(x,y,z))continue;
    const neighbors=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    if(neighbors.some(([a,b,c])=>!inside(a+x,b+y,c+z)))
      out.push(m.affine.slice(0,3).map(([a,b,c,t])=>t+a*x+b*y+c*z));
  }
  return out;
}

function brute(a,b,t){
  const A=enumerate(a),B=enumerate(b);
  const distances=(U,V)=>U.map(([x,y,z])=>
    Math.min(...V.map(([i,j,k])=>Math.hypot(i-x,j-y,k-z)))).sort((u,v)=>u-v);
  const d=distances(A,B),e=distances(B,A);
  const errors=items=>items.filter(mm=>mm>t).length;
  const q=items=>items[items.length-1-Math.floor(items.length/20)];
  const missed=errors(d),excess=errors(e);
  const r=compare(a,b,t),s=compare(b,a,t);
  assert.deepEqual([r.referencePoints,r.predictedPoints,r.missedPoints,r.excessPoints],
    [A.length,B.length,missed,excess]);
  assert.deepEqual([s.referencePoints,s.predictedPoints,s.missedPoints,s.excessPoints],
    [B.length,A.length,excess,missed]);
  near(r.reference95Mm,q(d));near(r.predicted95Mm,q(e));
  near(r.hd95Mm,Math.max(q(d),q(e)));
  near(r.surfaceDice,1-(missed+excess)/(A.length+B.length));
  assert.equal(s.reference95Mm,r.predicted95Mm);assert.equal(s.predicted95Mm,r.reference95Mm);
  assert.equal(s.hd95Mm,r.hd95Mm);assert.equal(s.surfaceDice,r.surfaceDice);
  assert.equal(s.voxelDice,r.voxelDice);
}

test('matches exhaustive physical-space search on irregular, oblique, sheared and reflected grids',()=>{
  let seed=42120;
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/2**32);
  for(const shape of [[9,1,4],[7,5,4],[6,6,6]]){
    const n=shape.reduce((a,b)=>a*b);
    for(const grid of [null,[[0,-1.75,.5,-253],[2,.15,0,.5],[0,.1,-1.25,23]],
      [[.01,-1,0,3],[2,.25,.1,4],[.02,0,2,5]]]){
      for(const fill of [.03,.37,.91,1]){
        const make=()=>mask(shape,Array.from({length:n},(_,i)=>Number(i===2||random()<fill)),grid);
        brute(make(),make(),1.731);
      }
    }
  }
});

test('anisotropy, finite edges, exact inclusive tolerance, and zero-voxel overlap',()=>{
  const shape=[2,2,2],one=i=>mask(shape,Array.from({length:8},(_,j)=>Number(i===j)),null,{q:true,s:false,qfac:-1});
  for(const [i,d] of [[1,1.5],[2,2],[4,3],[7,Math.sqrt(15.25)]]){
    const r=compare(one(0),one(i),d);
    assert.equal(r.hd95Mm,d);assert.equal(r.surfaceDice,1);assert.equal(r.voxelDice,0);
    const s=compare(one(0),one(i),d-.0001);
    assert.equal(s.surfaceDice,0);assert.equal(s.missedPoints,1);assert.equal(s.excessPoints,1);
  }
  // At a row boundary, consecutive linear offsets are diagonal neighbours.
  near(compare(one(1),one(2),2).hd95Mm,2.5);
  const changed=mask(shape,[1,0,0,0,0,0,0,0],null,{q:true,s:false,qfac:-1,x:.0005});
  const k=compare(one(0),changed,0);
  near(k.hd95Mm,Math.fround(.0005));
  assert.equal(k.surfaceDice,0);
  assert.equal(k.voxelDice,1);
});

test('six-neighbour interior exclusion, cavity and full finite support',()=>{
  const shape=[5,5,5],full=mask(shape,Array(125).fill(1));
  const hole=mask(shape,Array.from({length:125},(_,i)=>Number(i!==62)));
  const r=compare(full,hole,0);
  assert.deepEqual([r.referencePoints,r.predictedPoints,r.missedPoints,r.excessPoints],[98,104,0,6]);
  brute(full,hole,0);
  const k=compare(full,full,0);
  assert.deepEqual([k.hd95Mm,k.voxelDice,k.surfaceDice],[0,1,1]);
  const flat=mask([1,5,5],Array(25).fill(1));
  assert.equal(compare(flat,flat,0).referencePoints,25);
});

test('max of directional nearest ranks differs from pooled distances and exact maximum',()=>{
  const line=n=>mask([60,1,1],Array.from({length:60},(_,i)=>Number(i<18||i===20||(n===20&&i===59))));
  const a=line(19),b=line(20);
  const c=mask([60,1,1],Array.from({length:60},(_,i)=>Number(i<18)));
  // Only one of 19 directed distances is large. Pooling 37 would hide it.
  const r=compare(a,c,0);
  assert.equal(r.reference95Mm,4.5);assert.equal(r.predicted95Mm,0);assert.equal(r.hd95Mm,4.5);
  assert.equal(r.surfaceDice,36/37);assert.equal(r.missedPoints,1);
  // One outlier in exactly 20 is excluded by nearest rank.
  const s=compare(b,a,0);
  assert.equal(s.hd95Mm,0);assert.equal(s.missedPoints,1);assert.equal(s.surfaceDice,38/39);
});

test('separate both-empty, empty prediction and empty reference policies',()=>{
  const positive=mask([2,2,1],[1,1,1,0]),empty=mask([2,2,1],[0,0,0,0]);
  for(const [a,b,status,miss,excess,dice] of [
    [positive,empty,'predictionEmpty',3,0,0],[empty,positive,'referenceEmpty',0,3,0],
    [empty,empty,'bothEmpty',0,0,null]
  ]){
    const r=compare(a,b,100);
    assert.deepEqual([r.status,r.missedPoints,r.excessPoints,r.surfaceDice,r.voxelDice],
      [status,miss,excess,dice,dice]);
    assert.deepEqual([r.reference95Mm,r.predicted95Mm,r.hd95Mm],[null,null,null]);
  }
});

test('invalid tolerance, forged inputs, different grids and over-budget boundaries are refused',()=>{
  const a=mask([1,1,1],[1]);
  for(const t of [undefined,'',null,NaN,Infinity,-.1,100.01,true])assert.throws(()=>compare(a,a,t),/tolerance/);
  assert.throws(()=>compare({...a},a,1),/parsed/);
  assert.throws(()=>compare(a,mask([1,1,1],[0],null,{x:.002}),0),/different grids/);
  assert.throws(()=>compare(a,mask([1,1,1],[0],null,{code:2}),1),/different grids/);
  assert.throws(()=>compare(a,mask([2,1,1],[0,0]),1),/different grids/);
  const n=2*(BOUNDARY_POINT_LIMIT+1);
  const large=mask([2,151,1000],Uint8Array.from({length:302000},(_,i)=>Number(i%2===0&&i<n)));
  assert.throws(()=>compare(large,large,1),/150,000/);
});
