// Group-level calculations only. See docs/ATLAS-ALIGNMENT-PROTOCOL.md.
export const protocol='188b97d926c8a529f11356b3817586f0e3ec36bf';
export const inputs={
  desikan:{pairs:34,seed:42317,pin:'ed282f3c45ea8ccf43de8b9a5ad1ea9dcc6b7990788e45938dc95726755eee03'},
  destrieux:{pairs:74,seed:42319,pin:'9a06383b333e70f1328a38a96fa71d3c9d6b229b649e48cc8a08bd5f1a2f578c'}
};
const ensure = ok=>{if(!ok)throw Error('Invalid atlas alignment input');};
export const classes=['Left hemisphere','Right hemisphere','Homologous','Other cross-hemisphere'];
export async function verifyAtlas(atlas,name) {
  ensure(Object.hasOwn(inputs,name));
  const bytes=new TextEncoder().encode(JSON.stringify(atlas));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  ensure(hash===inputs[name].pin);
  const m=inputs[name].pairs, left=name==='desikan'?'left_':'l',right=name==='desikan'?'right_':'r';
  ensure(atlas.labels.length===2*m && new Set(atlas.labels).size===2*m);
  for(let i=0;i<m;i++) {
    const label=atlas.labels[i];
    ensure(label.startsWith(left)&&label.length>left.length&&atlas.labels[i+m]===right+label.slice(left.length));
  }
  return hash;
}

export function layout(m) {
  ensure(Number.isInteger(m) && m>=3 && m<=128);
  const n=2*m, edges=n*(n-1)/2;
  const from=new Uint16Array(edges),to=new Uint16Array(edges),kind=new Uint8Array(edges);
  const counts=[0,0,0,0];
  let k=0;
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    from[k]=i;to[k]=j;
    const type=j<m ? 0 : i>=m ? 1 : j-i===m ? 2 : 3;
    kind[k++]=type;counts[type]++;
  }
  return {m,n,edges,from,to,kind,counts};
}

function normalize(v) {
  let s=0;
  for(const x of v)s+=x*x;
  ensure(Number.isFinite(s)&&s>1e-24);
  const d=Math.sqrt(s);
  for(let i=0;i<v.length;i++)v[i]/=d;
  return v;
}

export function project(values,index) {
  const {edges,n,from,to,kind,counts}=index;
  ensure(values.length===edges && values.every(Number.isFinite));
  const means=[0,0,0,0], incident=new Float64Array(n);
  let mean=0;
  for(let k=0;k<edges;k++){means[kind[k]]+=values[k];mean+=values[k];}
  mean/=edges;
  for(let i=0;i<4;i++)means[i]/=counts[i];
  const raw=new Float64Array(edges), residual=new Float64Array(edges);
  for(let k=0;k<edges;k++){
    raw[k]=values[k]-mean;
    const x=values[k]-means[kind[k]];
    residual[k]=x;incident[from[k]]+=x;incident[to[k]]+=x;
  }
  // After centering each class, incident totals sum to zero separately
  // within each hemisphere. The endpoint correction preserves class means.
  for(let k=0;k<edges;k++)residual[k]-=(incident[from[k]]+incident[to[k]])/(n-2);
  return {raw:normalize(raw),residual:normalize(residual),means};
}

const dot=(a,b)=>{let x=0;for(let k=0;k<a.length;k++)x+=a[k]*b[k];return x;};
export function observed(atlas) {
  const index=layout(atlas.labels.length/2);
  const a=project(atlas.alpha,index),b=project(atlas.fmri,index);
  return {raw:dot(a.raw,b.raw),adjusted:dot(a.residual,b.residual),
    classes:classes.map((name,i)=>({name,count:index.counts[i],alpha:a.means[i],fmri:b.means[i]}))};
}

export function omissions(atlas) {
  const index=layout(atlas.labels.length/2);
  return Array.from({length:index.m},(_,pair)=>{
    const keep=(x,k)=>index.from[k]%index.m!==pair&&index.to[k]%index.m!==pair;
    const smaller={labels:atlas.labels.filter((x,i)=>i%index.m!==pair),
      alpha:atlas.alpha.filter(keep),fmri:atlas.fmri.filter(keep)};
    const {raw,adjusted}=observed(smaller);
    return {pair,left:atlas.labels[pair],right:atlas.labels[pair+index.m],raw,adjusted};
  });
}

export function sampler(seed,m) {
  ensure(Number.isInteger(seed)&&seed>0&&seed<=4294967295&&Number.isInteger(m)&&m>=3&&m<=128);
  let state=seed;
  const order=new Uint16Array(2*m);
  return ()=>{
    for(let i=0;i<m;i++)order[i]=i;
    for(let i=m-1;i>0;i--) {
      const bound=i+1,limit=Math.floor(4294967295/bound)*bound;
      let value;
      do {
        state^=state<<13;state^=state>>>17;state^=state<<5;
        value=(state>>>0)-1;
      }while(value>=limit);
      const j=value%bound,tmp=order[j];order[j]=order[i];order[i]=tmp;
    }
    for(let i=0;i<m;i++)order[m+i]=m+order[i];
    return order;
  };
}

function summarize(values,observed) {
  const sorted=values.slice().sort(), draws=values.length;
  function quantile(p){
    const x=(draws-1)*p,i=Math.floor(x);
    return sorted[i]+(x-i)*(sorted[Math.ceil(x)]-sorted[i]);
  }
  let mean=0,tail=0,ss=0;
  for(const v of values){mean+=v;if(Math.abs(v)+1e-12>=Math.abs(observed))tail++;}
  mean/=draws;
  for(const v of values)ss+=(v-mean)**2;
  return {draws,mean,sd:Math.sqrt(ss/draws),range95:[quantile(.025),quantile(.975)],tail,
    fraction:(tail+1)/(draws+1)};
}

export function randomize(atlas,seed,draws,progress=()=>{}) {
  ensure(Number.isInteger(draws)&&draws>0&&draws<=999999);
  const ix=layout(atlas.labels.length/2),{n,m,from,to,edges}=ix;
  const a=project(atlas.alpha,ix),b=project(atlas.fmri,ix);
  const base=dot(a.raw,b.raw),adjusted=dot(a.residual,b.residual);
  const matrix=new Float64Array(n*n),residual=new Float64Array(n*n);
  for(let k=0;k<edges;k++){
    const i=from[k],j=to[k];
    matrix[i*n+j]=matrix[j*n+i]=a.raw[k];
    residual[i*n+j]=residual[j*n+i]=a.residual[k];
  }
  const next=sampler(seed,m),original=new Float64Array(draws),partial=new Float64Array(draws);
  const summary=count=>({raw:summarize(original.subarray(0,count),base),
    adjusted:summarize(partial.subarray(0,count),adjusted)});
  let prefix;
  for(let rep=0;rep<draws;rep++){
    const order=next();
    let x=0,y=0,k=0;
    for(let i=0;i<n;i++){
      const pos=n*order[i];
      for(let j=i+1;j<n;j++){
        const idx=pos+order[j];
        x+=matrix[idx]*b.raw[k];y+=residual[idx]*b.residual[k];k++;
      }
    }
    original[rep]=x;partial[rep]=y;
    if(rep===9998)prefix=summary(9999);
    if((rep+1)%1000===0)progress(rep+1);
  }
  progress(draws);
  return {full:summary(draws),prefix};
}
