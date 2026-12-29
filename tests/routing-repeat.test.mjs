import { strict as assert } from 'node:assert';
import test from 'node:test';
import { compareRepeat } from '../web/lib/routing-repeat.mjs';
import { compareRouting } from '../web/lib/eeg-routing.mjs';

// Hand-constructed orthogonal first differences. All impulse pairs are more
// than eight samples apart, zero-sum, and internal to each quarter.
function waveform(parts) {
  const out=[];
  for(const coefficients of parts) {
    const row=new Float64Array(128);
    coefficients.forEach((value,i)=>row.fill(value,17+i*32,32+i*32));
    out.push(...row);
  }
  return out;
}
const basis=coefficients=>waveform(Array(4).fill(coefficients));
const shifted=(row,delay)=>row.map((_,i)=>row[i-delay]??0);
const id=(channel,delay=0)=>({channel,delay});
const generated=(n=512,channels=4,seed=91)=>{
  let a=seed;
  return Array.from({length:channels},()=>Float64Array.from({length:n},()=>{
    a=(Math.imul(a,1664525)+1013904223)>>>0;
    return 100*a/2**32-50;
  }));
};

// Independent scalar implementation. Re-difference separately sliced quarters,
// enumerate every score, sort the grid, and process all four ballots.
function literal(reference,candidate) {
  function ranking(target,from,size) {
    function deltas(row) {
      const values=row.slice(from,from+size);
      return Array.from({length:size-1},(_,i)=>values[i+1]-values[i]);
    }
    function correlation(a,b) {
      const center=x=>x.reduce((s,v)=>s+v,0)/x.length;
      const meanA=center(a),meanB=center(b);
      let top=0,aa=0,bb=0;
      for(let i=0;i<a.length;i++){
        const x=a[i]-meanA,y=b[i]-meanB;
        top+=x*y;aa+=x*x;bb+=y*y;
      }
      return aa && bb?top/Math.sqrt(aa*bb):0;
    }
    const c=deltas(target).slice(8,-8),ranked=[];
    reference.forEach((r,j)=>{
      const d=deltas(r);
      for(let t=-8;t<=8;t++) ranked.push({
        channel:j,delay:t,score:correlation(d.slice(8-t,8-t+c.length),c)
      });
    });
    return ranked.sort((a,b)=>b.score-a.score);
  }
  const proposed=candidate.map(row=>{
    const [best,next]=ranking(row,0,row.length);
    const residual=x=>x<0?1:x>=1?0:1-x*x;
    const e=residual(next.score);
    if(best.score<.8 || e<=1e-12 || (e-residual(best.score))/e<.2) return null;
    let ballots=0;
    for(let q=0;q<4;q++) {
      const [a,b]=ranking(row,q*row.length/4,row.length/4);
      if(a.score>0 && a.score-b.score>1e-12 && a.channel===best.channel && a.delay===best.delay)
        ballots++;
    }
    return ballots>=3?id(best.channel,best.delay):null;
  });
  return {mapping:proposed.map(p=>p && proposed.filter(k=>k?.channel===p.channel).length===1?p:null)};
}

test('Synthetic swaps, positive and negative delays and offsets preserve the declared direction',()=>{
  const ref=generated(2560,10);
  const candidate=ref.map((x,i)=>shifted(x,i===2?5:i===3?-8:i===4?8:0));
  [candidate[0],candidate[1]]=[candidate[1],candidate[0]];
  for(let i=0;i<candidate.length;i++) candidate[i]=candidate[i].map(x=>x*(i+1)+20);
  const original=structuredClone(candidate);
  assert.deepEqual(compareRepeat(ref,candidate),{mapping:[id(1),id(0),id(2,5),id(3,-8),id(4,8),
    id(5),id(6),id(7),id(8),id(9)]});
  assert.deepEqual(candidate,original);
  assert.deepEqual(compareRepeat(ref,ref).mapping,ref.map((_,i)=>id(i)));
  assert.deepEqual(compareRepeat(ref,generated(2560,10,778)).mapping,Array(10).fill(null));
});

test('Exact correlation threshold is inclusive, negative polarity is rejected',()=>{
  const x=basis([1,0]);
  // corr(X, 4X + 3Y) = 4 / 5 for independent equal-length zero-mean X and Y.
  assert.deepEqual(compareRepeat([x],[basis([4,3])]).mapping,[id(0)]);
  assert.deepEqual(compareRepeat([x],[basis([3.9999,3])]).mapping,[null]);
  assert.deepEqual(compareRepeat([x],[basis([-4,3])]).mapping,[null]);
});

test('Residual fraction can resolve a close runner-up but a tiny separation still abstains',()=>{
  const x=basis([1,0,0]),blank=x.map(()=>0);
  const ref=[basis([1,.10,0]),basis([1,0,.12])];
  const target=[x,blank];
  assert.deepEqual(compareRouting(ref,target).mapping,[null,null]);
  assert.deepEqual(compareRepeat(ref,target).mapping,[id(0),null]);
  assert.deepEqual(compareRepeat([ref[0],basis([1,0,.11])],target).mapping,[null,null]);
  // A perfect winner cannot rescue a runner-up with residual <= 10^-12.
  assert.deepEqual(compareRepeat([x,basis([1,0,1e-7])],target).mapping,[null,null]);
  assert.deepEqual(compareRepeat([x,basis([1,0,1e-5])],target).mapping,[id(0),null]);
});

test('Positive local winners count below .80 and lag agreement is required in three quarters',()=>{
  const a=[1,0],b=[.01,0];
  const x=waveform([a,a,b,b]);
  // First two quarters agree exactly, one has r=1/sqrt(5), one is uninformative.
  const weak=waveform([a,a,[.01,.02],[0,.01]]);
  assert.deepEqual(compareRepeat([x],[weak]).mapping,[id(0)]);
  const changeLast=n=>x.map((v,i)=>i<(4-n)*128?v:(x[i-3]??0));
  assert.deepEqual(compareRepeat([x],[changeLast(1)]).mapping,[id(0)]);
  assert.deepEqual(compareRepeat([x],[changeLast(2)]).mapping,[null]);
  // Conflicts are withdrawn only after local agreement is established.
  const zero=Array(512).fill(0);
  assert.deepEqual(compareRepeat([x,zero],[x,changeLast(2)]).mapping,[id(0),null]);
  assert.deepEqual(compareRepeat([x,zero],[x,changeLast(1)]).mapping,[null,null]);
});

test('Unique source and lag votes reject exact and near ties in half the quarters',()=>{
  const a=[1,0],b=[0,1],x=basis(a),blank=x.map(()=>0);
  for(const almost of [a,[1,1e-7]]) {
    assert.deepEqual(compareRepeat([x,waveform([b,b,almost,almost])],[x,blank]).mapping,[null,null]);
    assert.deepEqual(compareRepeat([x,waveform([b,b,b,almost])],[x,blank]).mapping,[id(0),null]);
  }
  const periodic=Array.from({length:512},(_,i)=>[0,1,2,-1][i%4]);
  assert.deepEqual(compareRepeat([periodic],[periodic]).mapping,[null]);
});

test('No imputation for flat, constant-slope, duplicated, or substituted signals',()=>{
  const ref=generated(),flat=new Float32Array(512),ramp=ref[0].map((_,i)=>i*.125);
  assert.deepEqual(compareRepeat([flat,ramp],[flat,ramp]).mapping,[null,null]);
  assert.deepEqual(compareRepeat([ref[0],ref[0]],[ref[0],ref[0]]).mapping,[null,null]);
  assert.deepEqual(compareRepeat(ref,[ref[1],ref[1],ref[2],ref[3]]).mapping,[null,null,id(2),id(3)]);
  const duplicate=[ref[1],ref[1],ref[2],ref[3]];
  assert.deepEqual(compareRepeat(duplicate,duplicate).mapping,[null,null,id(2),id(3)]);
  assert.deepEqual(compareRepeat(ref,[generated(512,1,773)[0],...ref.slice(1)]).mapping,[null,id(1),id(2),id(3)]);
  const tiny=ref[0].map(x=>x*1e-190);
  assert.deepEqual(compareRepeat([tiny],[tiny]).mapping,[id(0)]);
});

test('Exhaustive independent scoring agrees on trimming, noise, abrupt transitions and competing claims',()=>{
  for(const [k,n] of [80,108,164,216,320,512,640,748].entries()) {
    const r=generated(n,4,891+k),noise=generated(n,4,7612+k);
    const candidate=[shifted(r[1],k-5),shifted(r[0],8-k),shifted(r[2],-8),r[3]]
      .map((row,i)=>Array.from(row,(x,t)=>x+noise[i][t]*[.01,.3,.72,1][i]));
    if(k%2) candidate[3]=Array.from(candidate[0]);
    if(k%3===0) for(let i=n/2;i<n;i++) candidate[2][i]+=800;
    const expected=literal(r,candidate);
    assert.deepEqual(compareRepeat(r,candidate),expected);
    assert.deepEqual(compareRepeat(r.map(x=>Array.from(x)),candidate.map(x=>Float64Array.from(x))),expected);
  }
});

test('Shape and sample bounds reject malformed input before scoring',()=>{
  const ref=generated(80,1);
  for(const bad of [null,[],generated(76,1),generated(81,1),generated(8196,1),generated(80,17),
    [Array(80)],[new Uint16Array(80)],new Array(1),[null],[ref[0],ref[0].slice(1)]])
    assert.throws(()=>compareRepeat(bad,bad));
  for(const value of [null,NaN,Infinity,-Infinity,'1',1e9+1]){
    const row=Array.from(ref[0]);
    row[0]=value;
    assert.throws(()=>compareRepeat(ref,[row]));
  }
  assert.throws(()=>compareRepeat(ref,[...ref,...ref]));
  assert.deepEqual(compareRepeat(ref,[Float32Array.from(ref[0])]).mapping,[id(0)]);
});
