// Descriptive cluster bootstrap. A draw includes all screened trials from a person.
import {contrasts,countPairs,outcomes} from './imagery-overlap.mjs';
const seed=20261220, draws=10000, names=Object.keys(contrasts);
export const measures=['correctionRate','lossRate','changed','net'];
function requireValid(ok){if(!ok)throw Error('Invalid participant resampling inputs.');}

// The maximal-period xorshift32 visits 1 through 2^32-1, never zero.
function sampler(n){
  let state=seed;
  const limit=0xffffffff-0xffffffff%n;
  return ()=>{
    let value;
    do {
      state^=state<<13;
      state^=state>>>17;
      state^=state<<5;
      value=(state>>>0)-1;
    }while(value>=limit);
    return value%n;
  };
}
function rates([both,gain,loss,neither]){
  const n=both+gain+loss+neither;
  requireValid(gain+neither>0 && both+loss>0);
  return [gain/(gain+neither),loss/(both+loss),(gain+loss)/n,(gain-loss)/n];
}
function interval(values){
  values.sort((a,b)=>a-b);
  return [.025,.975].map(q=>{
    const h=q*(values.length-1), i=Math.floor(h);
    return values[i]+(h-i)*(values[i+1]-values[i]);
  });
}

export function resampleCounts(rows) {
  const n=rows.length;
  requireValid(n>=20 && n<=109);
  for(const person of rows)for(const name of names){
    const counts=person[name];
    requireValid(Array.isArray(counts) && counts.length===4 &&
      outcomes.every((_,i)=>Number.isInteger(counts[i]) && counts[i]>=0 && counts[i]<=45));
    const total=counts.reduce((a,b)=>a+b);
    requireValid(total>=1 && total<=(name==='personalization'?15:45));
  }
  const select=sampler(n), estimates={};
  // Store one shared set of participant draws for every comparison.
  const indices=Uint8Array.from({length:n*draws},select);
  for(const name of names){
    const vectors=rows.map(row=>row[name]);
    const point=rates(outcomes.map((_,i)=>vectors.reduce((s,r)=>s+r[i],0)));
    const sample=measures.map(()=>new Float64Array(draws));
    for(let d=0;d<draws;d++){
      const totals=[0,0,0,0];
      for(let i=0;i<n;i++){
        const v=vectors[indices[d*n+i]];
        for(let k=0;k<4;k++)totals[k]+=v[k];
      }
      rates(totals).forEach((value,i)=>{sample[i][d]=value;});
    }
    estimates[name]=Object.fromEntries(measures.map((key,i)=>
      [key,{estimate:point[i],bootstrap95:interval(sample[i])}]));
  }
  return {schema:'cerbro-imagery-uncertainty-v1',participants:n,draws,seed,estimates};
}

export function participantIntervals(groups){
  const rows=groups.map(person=>{
    const {pairs}=countPairs([person]);
    return Object.fromEntries(names.map(name=>
      [name,outcomes.map(k=>pairs[name][0][k]+pairs[name][1][k])]));
  });
  return resampleCounts(rows);
}

// Check shape as well as aggregate values before accepting a release replay.
export function checkIntervals(result,reference){
  function compare(a,b){
    if(typeof b==='number'){
      requireValid(Number.isFinite(a) && (Number.isInteger(b)?a===b:Math.abs(a-b)<=1e-12));
    }else if(b && typeof b==='object'){
      requireValid(a && typeof a==='object' && Array.isArray(a)===Array.isArray(b)
        && Object.keys(a).length===Object.keys(b).length);
      for(const k of Object.keys(b)){
        requireValid(Object.hasOwn(a,k));
        compare(a[k],b[k]);
      }
    }else requireValid(a===b);
  }
  compare(result,reference);
  return true;
}
