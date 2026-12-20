// Three connection classes, three fixed transforms. No edge-level inference.
import {layout,verifyAtlas} from './atlas-alignment.mjs';
export const plan='bb187aace06bbe9f6f3ca19175ce7ddf571032de';
export const transforms=['original','clipped','ranks'];
export const blocks=['left','right','cross'];
const check=ok=>{if(!ok)throw Error('Invalid map robustness input');};
const sum=a=>a.reduce((s,x)=>s+x,0);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const sq=a=>dot(a,a);
const center=a=>{
  const mean=sum(a)/a.length;
  return a.map(v=>v-mean);
};
const cosine=(a,b)=>{
  const x=sq(a),y=sq(b);
  if(x<=1e-24 || y<=1e-24)return null;
  return Math.max(-1,Math.min(1,dot(a,b)/Math.sqrt(x*y)));
};

export function transform(values,method) {
  const x=Array.from(values);
  check(transforms.includes(method) && x.length && x.every(Number.isFinite));
  if(method==='original')return x;
  const order=x.map((_,i)=>i).sort((i,j)=>x[i]-x[j]);
  if(method==='clipped'){
    const quantile=q=>{
      const at=q*(x.length-1),lo=Math.floor(at),hi=Math.ceil(at);
      return x[order[lo]]+(at-lo)*(x[order[hi]]-x[order[lo]]);
    };
    const lo=quantile(.025),hi=quantile(.975);
    return x.map(v=>Math.min(hi,Math.max(lo,v)));
  }
  const ranks=Array(x.length);
  for(let start=0;start<x.length;){
    let end=start+1;
    while(end<x.length && x[order[end]]===x[order[start]])end++;
    for(let i=start;i<end;i++)ranks[order[i]]=(start+1+end)/2;
    start=end;
  }
  return ranks;
}

function split(atlas){
  const m=atlas.labels.length/2, ix=layout(m);
  check(m>=4 && atlas.alpha.length===ix.edges && atlas.fmri.length===ix.edges);
  const result={left:[],right:[],cross:[]};
  for(let k=0;k<ix.edges;k++){
    if(ix.kind[k]===2)continue;
    const key=ix.kind[k]===3?'cross':blocks[ix.kind[k]];
    result[key].push({i:ix.from[k]%m,j:ix.to[k]%m,alpha:atlas.alpha[k],fmri:atlas.fmri[k]});
  }
  return result;
}

// Within a hemisphere each centered incident sum is (m-2) times its
// endpoint effect. Across hemispheres the absent matching edges couple
// effects at i through a 2x2 system with diagonal m-1 and off-diagonal -1.
export function residuals(rows,values,m,cross){
  const x=center(values);
  check(m>=4 && Number.isSafeInteger(m) && rows.length===x.length &&
    x.length===m*(m-1)/(cross?1:2) && x.every(Number.isFinite));
  const r=Array(m).fill(0),c=cross?Array(m).fill(0):r;
  for(const [k,{i,j}] of rows.entries()) {
    r[i]+=x[k];
    c[j]+=x[k];
  }
  const effect=(a,b)=>a.map((v,i)=>cross?((m-1)*v+b[i])/(m*(m-2)):v/(m-2));
  const a=effect(r,c),b=effect(c,r);
  return rows.map(({i,j},k)=>x[k]-a[i]-b[j]);
}

export function decompose(a,b) {
  check(a.length===b.length && a.length>0);
  const components={};
  for(const key of ['alpha','fmri']){
    check(a.every(row=>Number.isFinite(row[key])) && b.every(row=>Number.isFinite(row[key])));
    const plus=a.map((row,i)=>row[key]+b[i][key]);
    const minus=a.map((row,i)=>row[key]-b[i][key]);
    const total=sq(plus)+sq(minus);
    const raw=sum(a.map((r,i)=>2*(r[key]**2+b[i][key]**2)));
    check(Math.abs(total-raw)<=1e-11*Math.max(raw,1));
    components[key]={plus,minus,energy:total>1e-24?sq(minus)/total:null};
  }
  const {alpha,fmri}=components;
  const score=k=>[alpha,fmri].some(v=>sq(v[k])<=1e-24*Math.max(1,sq(v.plus)+sq(v.minus)))?
    null:cosine(alpha[k],fmri[k]);
  return {pairs:a.length,shared:score('plus'),difference:score('minus'),
    alphaFraction:alpha.energy,fmriFraction:fmri.energy};
}

export function analyze(atlas) {
  const m=atlas.labels.length/2,groups=split(atlas),results={},original={};
  for(const mode of transforms){
    const scores={};
    for(const key of blocks){
      const rows=groups[key], x=transform(rows.map(r=>r.alpha),mode),y=transform(rows.map(r=>r.fmri),mode);
      const a=residuals(rows,x,m,key==='cross'),b=residuals(rows,y,m,key==='cross');
      scores[key]={n:rows.length,raw:cosine(center(x),center(y)),adjusted:cosine(a,b)};
      if(mode==='original')original[key]=rows.map(({i,j},k)=>({i,j,alpha:a[k],fmri:b[k]}));
    }
    const values=blocks.map(k=>scores[k].adjusted);
    results[mode]={scores,equalBlockMean:values.every(Number.isFinite)?sum(values)/values.length:null};
  }
  const {left,right,cross}=original;
  check(left.every(({i,j},k)=>i===right[k].i && j===right[k].j));
  const index=new Map(cross.map(row=>[row.i*m+row.j,row]));
  const up=cross.filter(row=>row.i<row.j),down=up.map(row=>index.get(row.j*m+row.i));
  check(up.length===left.length && down.every(Boolean));
  return {omittedHomologues:m,results,mirror:{within:decompose(left,right),cross:decompose(up,down)}};
}

export async function verifiedComparison(atlas,name){
  const pin=await verifyAtlas(atlas,name);
  return {schema:'cerbro-map-robustness-v1',plan,atlas:name,pin,...analyze(atlas)};
}
