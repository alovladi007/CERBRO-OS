// Private regional time series. Never return file names, hashes, matrices or participant labels.
import { connectivity, byteLimit } from './connectivity.mjs';

export const SESSION_HEADER='person,session,site,scanner,file,sha256,recordingSha256,atlasSha256,processingSha256,censorSha256,trMs,physiology';
export const SESSION_SCHEMA='cerebro-local-session-review-v1';
export const SESSION_LIMITS=Object.freeze({manifestBytes:128*1024,scans:128,totalBytes:64*1024*1024,
  scanBytes:byteLimit,peoplePerGroup:5,draws:2000,seed:420713,work:160_000_000});
const limit=SESSION_LIMITS;
const fail=(ok,message)=>{if(!ok) throw Error(message);};
const code=/^[a-z0-9][a-z0-9_-]{0,47}$/;
const hash=/^[a-f0-9]{64}$/;
const order=(a,b)=>a===b?0:a<b?-1:1;
const pairs=n=>n*(n-1)/2;
const sum=a=>a.reduce((x,y)=>x+y,0);
const text=bytes=>{
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { throw Error('Use plain UTF-8 text.'); }
};

async function digest(bytes) {
  fail(globalThis.crypto?.subtle,'Use HTTPS or localhost to verify scans.');
  const raw=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(raw),n=>n.toString(16).padStart(2,'0')).join('');
}

function unique(set,key,message) {
  fail(!set.has(key),message);
  set.add(key);
}

function bind(bytes,files) {
  fail(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=limit.manifestBytes,
    'Choose a CSV manifest up to 128 KiB.');
  const lines=text(bytes).replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
  fail(lines.shift()===SESSION_HEADER&&lines.length>=2&&lines.length<=limit.scans,
    'Use the exact manifest header and 2–128 scan rows.');
  fail(Array.isArray(files)&&files.length===lines.length,'Choose every declared scan once, without extra files.');
  const names=new Map(),needed=new Set(),sessions=new Set(),objects=new Set(),acquisitions=new Set();
  const memberships=new Map(),groups=new Map();
  let total=0,settings=null;
  for(const file of files) {
    fail(file instanceof Blob&&file.size>0&&file.size<=limit.scanBytes&&typeof file.name==='string'&&
      !names.has(file.name),'Use distinct scan files, each nonempty and at most 8 MiB.');
    names.set(file.name,file);
    total+=file.size;
  }
  fail(total<=limit.totalBytes,'The complete scan selection must fit within 64 MiB.');
  for(const [index,row] of lines.entries()) {
    fail(row.length<=1024,'Manifest rows must be short coded fields.');
    const parts=row.split(',');
    const [person,session,site,scanner,file,sha,source,atlas,processing,censor,trMs,physiology]=parts;
    fail(parts.length===12&&[person,session,site,scanner].every(x=>code.test(x))&&
      /^[a-zA-Z0-9_-]{1,96}\.(csv|tsv)$/.test(file)&&names.has(file),
      'Use lowercase study codes and exact matching CSV or TSV basenames.');
    fail([sha,source,atlas,processing,censor].every(x=>hash.test(x)),
      'Supply all five lowercase SHA-256 fingerprints for each recording.');
    fail(/^[1-9]\d{0,4}$/.test(trMs)&&Number(trMs)<=30000&&['none','columns','upstream'].includes(physiology),
      'Use a whole repetition time in milliseconds and the documented physiology policy.');
    const agreement={atlas,processing,censor,trMs,physiology};
    if(!settings) settings=agreement;
    fail(Object.keys(settings).every(k=>settings[k]===agreement[k]),
      'Atlas, preprocessing, censor policy, physiology handling and repetition time must agree across scans.');
    unique(needed,file.toLowerCase(),'Each scan needs a distinct basename, including after case folding.');
    unique(sessions,person+'/'+session,'Duplicate person and session pair.');
    unique(objects,sha,'Repeated regional file digest. Check source reuse.');
    unique(acquisitions,source,'Repeated recording digest. One acquisition cannot count twice.');
    const group=site+'/'+scanner;
    fail(!memberships.has(person)||memberships.get(person)===group,
      'A person crosses site or scanner groups. Review a compatible acquisition group separately.');
    memberships.set(person,group);
    if(!groups.has(group)) groups.set(group,new Map());
    const people=groups.get(group);
    if(!people.has(person)) people.set(person,[]);
    people.get(person).push({session,file:names.get(file),sha,line:index+2});
  }
  const ordered=[...groups.keys()].sort((x,y)=>{
    const [a,b]=x.split('/'),[c,d]=y.split('/');
    return order(a,c)||order(b,d);
  }).map(key=>{
    const group=groups.get(key);
    return [...group.keys()].sort().map(person=>group.get(person).sort((a,b)=>order(a.session,b.session)));
  });
  return {groups:ordered,settings,people:memberships.size};
}

function distinct(vector,previous) {
  // The full vector comparison survives affine rescaling and changes to nuisance-only rows.
  for(const past of previous) {
    let j=0;
    while(j<vector.length&&Math.abs(vector[j]-past[j])<=1e-10) j++;
    fail(j<vector.length,'Two session correlation matrices coincide within tolerance. Inspect possible reuse.');
  }
  previous.push(vector);
}

async function inspect(scan,state,settings,signal) {
  signal?.throwIfAborted();
  const bytes=await scan.file.arrayBuffer();
  fail(bytes.byteLength===scan.file.size&&await digest(bytes)===scan.sha,
    'A scan differs from its declared file fingerprint.');
  signal?.throwIfAborted();
  const raw=text(bytes).replace(/\r\n?/g,'\n').replace(/\n$/,'');
  const sep=scan.file.name.endsWith('.csv')?',':'\t';
  fail(!/["\0]/.test(raw)&&!raw.includes(sep===','?'\t':','),'Use plain CSV or TSV with the matching extension.');
  let start=0,frames=-1;
  for(let i=0;i<=raw.length;i++) {
    if(i!==raw.length&&raw[i]!=='\n') continue;
    fail(i>start&&i-start<=16384&&++frames<=5000,'Use up to 5,000 frames with one nonempty line per frame.');
    start=i+1;
  }
  const rows=raw.split('\n');
  const header=rows.shift().split(sep);
  const n=header.filter(h=>h.startsWith('roi_')).length;
  const k=header.length-n-1;
  fail(n>=3&&n<=160&&k>=0&&k<=24&&header.at(-1)==='keep'&&
    header.slice(0,n).every(x=>/^roi_[A-Za-z0-9_.-]{1,48}$/.test(x))&&
    header.slice(n,-1).every(x=>/^confound_[A-Za-z0-9_.-]{1,48}$/.test(x))&&
    new Set(header.map(h=>h.toLowerCase())).size===header.length,
    'Use unique region columns first, then nuisance columns, then a required keep column.');
  fail(!header.some(h=>/^confound_physio_$/i.test(h)),'Name each physiological nuisance regressor.');
  const physiological=header.slice(n,-1).filter(h=>/^confound_physio_.+/i.test(h)).length;
  fail((settings.physiology==='columns')===(physiological>0),
    'Declare columns exactly when physiological regressors use the confound_physio_ prefix.');
  const signature=header.join(',');
  if(!state.header) {
    state.header=signature;
    state.frames=frames;
    state.regions=n;
    state.nuisance=k;
    state.physiological=physiological;
    fail(state.scans*frames*(n+k)**2<=limit.work,
      'This scan count, frame count and column count exceed the local computation budget.');
  }
  fail(signature===state.header&&frames===state.frames,
    'Every scan must have identical ordered region and nuisance names and the same original frame count.');
  return {raw,rows,sep,n,columns:header.length,signature};
}

async function scanOnce(scan,state,settings,signal) {
  const {raw,rows,sep,n,columns}=await inspect(scan,state,settings,signal);
  const source=new DataView(new ArrayBuffer(rows.length*n*8));
  let offset=0;
  for(const line of rows) {
    const cells=line.split(sep);
    fail(cells.length===columns&&/^[01]$/.test(cells.at(-1)),
      'Include every frame and an explicit keep value of 0 or 1.');
    for(let i=0;i<n;i++) {
      const v=Number(cells[i]);
      source.setFloat64(offset,v===0?0:v,true);
      offset+=8;
    }
  }
  const result=connectivity(raw);
  fail(result.frames===rows.length,'An input frame disappeared during parsing.');
  unique(state.waveforms,await digest(source.buffer),
    'Regional samples were repeated, even after ignoring formatting, confounds and censor flags.');
  scan.vector=Float64Array.from(result.values);
  distinct(scan.vector,state.fullVectors);
  scan.halves=result.halves;
}

async function matchCounts(scan,state,settings,targets,signal) {
  if(scan.halves.every((n,i)=>n===targets[i])) return scan.vector;
  const {rows,sep,signature}=await inspect(scan,state,settings,signal);
  const mid=Math.floor(rows.length/2);
  const eligible=[[],[]];
  rows.forEach((row,i)=>{if(row.endsWith('1')) eligible[Number(i>=mid)].push(i);});
  const selected=new Set();
  for(const [half,ids] of eligible.entries()) {
    const target=targets[half];
    fail(ids.length===scan.halves[half]&&ids.length>=target,'Retained frame count changed.');
    for(let j=0;j<target;j++) selected.add(ids[Math.floor((j+.5)*ids.length/target)]);
  }
  // Only the eligibility column changes. Keep the original frame index and nuisance design.
  for(let i=0;i<rows.length;i++) rows[i]=rows[i].slice(0,-1)+(selected.has(i)?'1':'0');
  const adjusted=connectivity(signature.split(',').join(sep)+'\n'+rows.join('\n'));
  fail(adjusted.halves.every((n,i)=>n===targets[i]),'Matched support did not reproduce.');
  return Float64Array.from(adjusted.values);
}

function mse(a,b) {
  let total=0;
  for(let i=0;i<a.length;i++) total+=(a[i]-b[i])**2;
  return total/a.length;
}

function prepare(people) {
  const n=people.length,dim=people[0][0].length;
  const means=[],variance=[],within=new Float64Array(n),between=new Float64Array(n*n);
  for(let i=0;i<n;i++) {
    const sessions=people[i],avg=new Float64Array(dim);
    for(const v of sessions) for(let j=0;j<dim;j++) avg[j]+=v[j]/sessions.length;
    const v=sum(sessions.map(x=>mse(x,avg)))/sessions.length;
    variance.push(v);
    means.push(avg);
    within[i]=2*v*sessions.length/(sessions.length-1);
    for(let j=0;j<i;j++) between[i*n+j]=mse(avg,means[j])+v+variance[j];
  }
  return {within,between};
}

function errors({within,between},weights) {
  const n=weights.length;
  let w=0,b=0,den=0;
  for(let i=0;i<n;i++) {
    if(!weights[i]) continue;
    w+=weights[i]*within[i];
    for(let j=0;j<i;j++) {
      // Resampled copies of one participant can never form a between-person pair.
      const count=weights[i]*weights[j];
      b+=count*between[i*n+j];
      den+=count;
    }
  }
  fail(den>0&&b>0&&Number.isFinite(w+b),'No distinct-person comparison with finite positive between-person error.');
  return [w/n,b/den];
}

function generator() {
  // Fixed xorshift32 stream. Rejection over its 2^32−1 nonzero states avoids modulo bias.
  let x=limit.seed;
  return n=>{
    const maximum=4294967295-4294967295%n;
    let u;
    do { x^=x<<13; x^=x>>>17; x^=x<<5; u=x>>>0; } while(u>maximum);
    return (u-1)%n;
  };
}

const matrix=()=>Array.from({length:limit.draws+1},()=>[0,0,0,0]);
function quantiles(values) {
  values.sort((a,b)=>a-b);
  return [.025,.975].map(p=>{
    const i=p*(values.length-1),j=Math.floor(i);
    return values[j]+(values[j+1]-values[j])*(i-j);
  });
}

function summarize(draws) {
  const contrasts=[0,2].map(k=>draws.map(row=>1-row[k]/row[k+1]));
  const summaries=contrasts.map((values,i)=>({
    withinMse:draws[0][2*i],betweenMse:draws[0][2*i+1],
    contrast:values[0],conditional95:quantiles(values.slice(1))
  }));
  const difference=contrasts[1].map((v,i)=>v-contrasts[0][i]);
  return {allRetained:summaries[0],matchedCount:summaries[1],
    matchedMinusAll:{contrast:difference[0],conditional95:quantiles(difference.slice(1))}};
}

function resample(repeated,rng,pooled,totalGroups) {
  const n=repeated.length;
  const original=prepare(repeated.map(person=>person.map(s=>s.vector)));
  const matched=prepare(repeated.map(person=>person.map(s=>s.matched)));
  const weights=new Uint16Array(n).fill(1);
  const draws=matrix();
  for(let t=0;t<draws.length;t++) {
    if(t) {
      do {
        weights.fill(0);
        for(let i=0;i<n;i++) weights[rng(n)]++;
      } while(weights.includes(n));
    }
    const row=[...errors(original,weights),...errors(matched,weights)];
    draws[t]=row;
    for(let j=0;j<4;j++) pooled[t][j]+=row[j]/totalGroups;
  }
  return summarize(draws);
}

export async function reviewSessions(bytes,files,{signal,onProgress}={}) {
  const {groups,settings,people}=bind(bytes,files);
  const state={scans:files.length,waveforms:new Set(),fullVectors:[]};
  const eligible=groups.map(g=>g.filter(person=>person.length>=2));
  const valid=eligible.filter(g=>g.length>=limit.peoplePerGroup);
  const repeated=eligible.flat().length;
  const total=files.length+sum(valid.map(g=>g.flat().length));
  let completed=0;
  for(const group of groups) for(const person of group) for(const scan of person) {
    try { await scanOnce(scan,state,settings,signal); }
    catch(error) {
      if(error?.constructor===Error) throw Error('Check manifest line '+scan.line+'. '+error.message);
      throw error;
    }
    onProgress?.(++completed,total);
  }
  const matchedVectors=[];
  const pooled=matrix(),rng=generator(),strata=[];
  let analyzedPeople=0,analyzedScans=0;
  for(const [index,group] of groups.entries()) {
    const sessions=group.flat(),members=eligible[index];
    const row={group:index+1,people:group.length,scans:sessions.length,repeatedPeople:members.length,
      repeatScans:members.flat().length,eligible:members.length>=limit.peoplePerGroup};
    strata.push(row);
    if(!row.eligible) continue;
    const scans=members.flat();
    const selected=[0,1].map(h=>Math.min(...scans.map(s=>s.halves[h])));
    const kept=scans.map(s=>sum(s.halves));
    analyzedPeople+=members.length;
    analyzedScans+=scans.length;
    for(const scan of scans) {
      signal?.throwIfAborted();
      try {
        scan.matched=await matchCounts(scan,state,settings,selected,signal);
        distinct(scan.matched,matchedVectors);
      } catch(error) {
        if(error?.constructor===Error) throw Error('Check matched support for manifest line '+scan.line+'. '+error.message);
        throw error;
      }
      onProgress?.(++completed,total);
    }
    signal?.throwIfAborted();
    const withinPairs=sum(members.map(person=>pairs(person.length)));
    Object.assign(row,{withinPairs,personPairs:pairs(members.length),crossPersonScanPairs:pairs(scans.length)-withinPairs,
      allRetainedRange:[Math.min(...kept),Math.max(...kept)],matchedPerHalf:selected,
      matchedResidualDf:sum(selected)-state.nuisance-2,
      estimates:resample(members,rng,pooled,valid.length)});
  }
  signal?.throwIfAborted();
  return {
    schema:SESSION_SCHEMA,people,scans:files.length,groups:groups.length,eligibleGroups:valid.length,
    repeatedPeople:repeated,analyzedPeople,analyzedScans,frames:state.frames,trMs:Number(settings.trMs),
    regions:state.regions,edges:pairs(state.regions),nuisance:state.nuisance,
    physiology:settings.physiology,physiologicalColumns:state.physiological,
    strata,pooled:valid.length?summarize(pooled):null,
    bootstrap:{unit:'person within site and scanner',generator:'xorshift32',seed:limit.seed,draws:valid.length?limit.draws:0},
    method:'All retained scans and a paired count-matched sensitivity analysis. Same-site and same-scanner contrasts use equal weights per person within, per distinct person pair between and per eligible group for pooled errors.',
    limits:'Research only. Declarations cannot prove identity, source quality, timing, physiological control or anatomical alignment. The intervals condition on the supplied groups and scans. Counts may disclose small groups.'
  };
}
