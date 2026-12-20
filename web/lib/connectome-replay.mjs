// This decoder is deliberately limited to the pinned Desikan v1 archive.
// No paths are extracted. Only the requested fields of verified buffers are read.
const PIN='b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346';
const entries=[
  ['64Ch1_5T',16,0,4482943,4481577,4751832],
  ['64Ch3T',26,4483071,20990421,20984026,22256456],
  ['64Ch7T',9,25473618,2530176,2529405,2685904],
  ['256Ch3T',21,28003920,5876639,5874852,6230752]
];
const bands=['delta','theta','alpha','beta','gamma'];
const edges=2278;
const decoder=new TextDecoder('utf-8',{fatal:true});

function check(ok) { if(!ok) throw Error('The input does not match the pinned Desikan archive.'); }
async function expand(data,format,size) {
  const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const out=new Uint8Array(size);
  let pos=0;
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    check(pos+value.length<=size);
    out.set(value,pos);pos+=value.length;
  }
  check(pos===size);
  return out;
}

async function payload(data,entry) {
  const [site,,offset,length,size,expanded]=entry;
  const header=new DataView(data,offset);
  check(header.getUint32(0,true)===0x04034b50 && header.getUint16(8,true)===8);
  const nameSize=header.getUint16(26,true);
  const name=decoder.decode(new Uint8Array(data,offset+30,nameSize));
  check(name==='eeg-fmri_connectomes_desikan_scrubbed_'+site+'.mat');
  const start=offset+30+nameSize+header.getUint16(28,true);
  const mat=await expand(new Uint8Array(data,start,length),'deflate-raw',size);
  const view=new DataView(mat.buffer);
  check(mat[126]===73&&mat[127]===77&&view.getUint32(128,true)===15&&view.getUint32(132,true)===size-136);
  return expand(mat.subarray(136),'deflate',expanded);
}

function decodeRecords(bytes) {
  const view=new DataView(bytes.buffer);
  function tag(offset){
    const type=view.getUint16(offset,true), compact=view.getUint16(offset+2,true);
    const size=compact||view.getUint32(offset+4,true);
    const pos=offset+(compact?4:8);
    const next=compact?offset+8:pos+8*Math.ceil(size/8);
    check(compact<=4 && next<=bytes.length);
    return {type,size,pos,next};
  }
  function read(t){return decoder.decode(bytes.subarray(t.pos,t.pos+t.size));}
  function matrix(t,depth=0){
    check(depth<=6 && t.type===14);
    const flags=tag(t.pos), dim=tag(flags.next), name=tag(dim.next);
    const kind=view.getUint8(flags.pos);
    check(dim.size===8);
    const count=view.getUint32(dim.pos,true)*view.getUint32(dim.pos+4,true);
    const first=tag(name.next);
    if(kind===4){check(first.type===16);return read(first);}
    if(kind===6){
      check(first.type===9&&first.size===8*count&&count===edges);
      const vec=new Float64Array(edges);
      for(let j=0;j<edges;j++) vec[j]=view.getFloat64(first.pos+j*8,true);
      check(vec.every(Number.isFinite));
      return vec;
    }
    check(kind===2&&count>0&&count<=26&&first.size===4);
    const width=view.getUint32(first.pos,true), fields=tag(first.next);
    check(width>0&&fields.size%width===0);
    const keys=[];
    for(let start=fields.pos;start<fields.pos+fields.size;start+=width)
      keys.push(decoder.decode(bytes.subarray(start,start+width)).split('\0')[0]);
    const wanted=new Set(['name','sess','fMRI','EEG','bands','conn','atlas']);
    let pos=fields.next;
    const records=[];
    for(let i=0;i<count;i++){
      const row=Object.create(null);
      for(const key of keys){
        const item=tag(pos);
        if(wanted.has(key))row[key]=matrix(item,depth+1);
        pos=item.next;
      }
      records.push(row);
    }
    check(pos===t.pos+t.size);
    return records;
  }
  return matrix(tag(0));
}

function add(out,input,factor,start=0){
  for(let j=0;j<input.length;j++)out[start+j]+=factor*input[j];
}
function pool(records,site){
  const seen=new Set();
  return records.map(person=>{
    check(person.atlas==='desikan'&&!seen.has(person.name));
    seen.add(person.name);
    const x=new Float64Array(5*edges), y=new Float64Array(edges);
    for(const s of person.sess){
      const matrix=s.EEG.find(m=>m.name==='cohi');
      check(matrix?.bands.length===5);
      matrix.bands.forEach((item,i)=>{
        check(item.name===bands[i]);
        add(x,item.conn,1/person.sess.length,i*edges);
      });
      add(y,s.fMRI,1/person.sess.length);
    }
    return {x,y,site,sessions:person.sess.length};
  });
}

function dot(a,b){
  let x=0;
  for(let i=0;i<a.length;i++)x+=a[i]*b[i];
  return x;
}

function factor(rows){
  const n=rows.length, p=rows[0].length;
  const lower=Array.from({length:n},()=>new Float64Array(n));
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let v=dot(rows[i],rows[j])/p+(i===j?1:0);
    for(let k=0;k<j;k++)v-=lower[i][k]*lower[j][k];
    lower[i][j]=i===j?Math.sqrt(v):v/lower[j][j];
  }
  return rhs=>{
    const result=Float64Array.from(rhs);
    for(let i=0;i<n;i++){
      for(let k=0;k<i;k++)result[i]-=lower[i][k]*result[k];
      result[i]/=lower[i][i];
    }
    for(let i=n-1;i>=0;i--){
      for(let k=i+1;k<n;k++)result[i]-=lower[k][i]*result[k];
      result[i]/=lower[i][i];
    }
    return result;
  };
}

export function predictCenter(train,held){
  check(train.length>=2 && held.length>0);
  const n=train.length,p=train[0].x.length,q=train[0].y.length;
  const mean=new Float64Array(p), sd=new Float64Array(p), base=new Float64Array(q);
  for(const {x,y} of train){add(mean,x,1/n);add(base,y,1/n);}
  for(const {x} of train)for(let j=0;j<p;j++)sd[j]+=(x[j]-mean[j])**2/n;
  for(let j=0;j<p;j++)sd[j]=sd[j]<1e-20?1:Math.sqrt(sd[j]);
  const scale=x=>x.map((v,j)=>(v-mean[j])/sd[j]);
  const rows=train.map(r=>scale(r.x)), solve=factor(rows);
  let mse=0,baseline=0;
  for(const {x,y} of held){
    const target=scale(x);
    const w=solve(rows.map(row=>dot(row,target)/p));
    const prediction=base.slice();
    for(let i=0;i<n;i++)for(let j=0;j<q;j++)prediction[j]+=w[i]*(train[i].y[j]-base[j]);
    for(let j=0;j<q;j++){
      mse+=(prediction[j]-y[j])**2;
      baseline+=(base[j]-y[j])**2;
    }
  }
  check(baseline>0&&Number.isFinite(mse));
  return {mse:mse/(held.length*q),baseline:baseline/(held.length*q),gain:1-mse/baseline};
}

export async function replay(file,reference,progress=()=>{}){
  check(file.size===33881215);
  const data=await file.arrayBuffer();
  const digest=await crypto.subtle.digest('SHA-256',data);
  check(Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')===PIN);
  const people=[], fmri=new Float64Array(edges), alpha=new Float64Array(edges);
  for(const [i,entry] of entries.entries()){
    const records=decodeRecords(await payload(data,entry));
    check(records.length===entry[1]);
    const group=pool(records,i);
    for(const person of group){
      add(fmri,person.y,1/(4*group.length));
      add(alpha,person.x.subarray(2*edges,3*edges),1/(4*group.length));
    }
    people.push(...group);
    progress(i+1);
  }
  check(people.length===72&&people.reduce((s,r)=>s+r.sessions,0)===121);
  const sites=entries.map((_,i)=>{
    const row=predictCenter(people.filter(p=>p.site!==i),people.filter(p=>p.site===i));
    progress(5+i);return row;
  });
  const match=(a,b,tolerance)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance;
  const summary=reference.measures.cohi.forward;
  const close=sites.every((site,i)=>['baseline','mse','gain'].every(k=>match(site[k],summary.sites[i][k],1e-10)));
  const gain=1-sites.reduce((t,v)=>t+v.mse,0)/sites.reduce((t,v)=>t+v.baseline,0);
  const confirmed=close&&match(gain,summary.overall.gain,1e-10)
    &&fmri.every((v,i)=>match(v,reference.atlas.fmri[i],5.01e-8))
    &&alpha.every((v,i)=>match(v,reference.atlas.alpha[i],5.01e-8));
  return {confirmed,archiveSha256:PIN,people:72,sessions:121,sites,gain,edges};
}
