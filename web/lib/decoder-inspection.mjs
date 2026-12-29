// Display layer for linear-replay-v1. Keep scoring and export formats unchanged.
import { replayRecording } from './recording-replay.mjs';

const require=(ok,message)=>{if(!ok)throw Error(message);};
export const MAX_TRACE=1024;

// Lists source channels by physical unit and their own record clock. Do not silently re-order.
export function nativeGroups(handle) {
  const groups=[];
  for(const [index,channel] of handle.channels.entries()){
    const {unit,hz,samples,samplesPerRecord}=channel;
    if(!unit || !(Number.isFinite(hz) && hz>0) || !Number.isSafeInteger(samples) || samples<2)continue;
    let group=groups.find(g=>g.samplesPerRecord===samplesPerRecord && g.hz===hz && g.unit===unit && g.samples===samples);
    if(!group){group={unit,hz,samples,samplesPerRecord,indices:[]};groups.push(group);}
    group.indices.push(index);
  }
  return groups;
}

export function planWindow(handle,group,indices,start,count) {
  require(group && Array.isArray(indices) && indices.length>0 && indices.length<=64 &&
    new Set(indices).size===indices.length && indices.every(i=>group.indices.includes(i)),
    'Choose 1–64 different channels with one native rate and unit.');
  require(Number.isSafeInteger(start) && start>=0 && Number.isSafeInteger(count) &&
    count>=2 && count<=100000 && count<=Math.floor(240000/indices.length) && start<=group.samples-count,
    'Choose a complete excerpt with 2–100,000 frames and at most 240,000 signal values.');
  return {channels:indices.map(i=>handle.channels[i].name),start,count};
}

// Preserve all columns when changing a weight. Neither the source samples nor the recorded settings are modified.
export function configureReplay(input,{baseline,candidate,tolerance}) {
  const update=(base,settings)=>{
    require(typeof settings.version==='string' && settings.version.trim().length>0 &&
      settings.version.length<=128,'Enter a version of at most 128 characters for each decoder.');
    require(Number.isSafeInteger(settings.delaySamples) && settings.delaySamples>=0 &&
      settings.delaySamples<input.rows.length,'Delays must be whole frames shorter than the excerpt.');
    require(Array.isArray(settings.weights) && settings.weights.length===input.channels.length &&
      settings.weights.every(Number.isFinite),'Enter a finite weight for every channel.');
    return {...base,version:settings.version,delaySamples:settings.delaySamples,weights:[...settings.weights]};
  };
  require(Number.isFinite(tolerance) && tolerance>=0,'Enter a nonnegative tolerance.');
  return {...input,baseline:update(input.baseline,baseline),candidate:update(input.candidate,candidate),tolerance};
}

export function traceDiagnostics(input){
  const result=replayRecording(input);
  const {rows,tolerance,baseline,candidate}=input;
  const start=result.warmupSkipped, stop=rows.length;
  const reference=new Float64Array(result.compared);
  const proposed=new Float64Array(result.compared);
  const signed=new Float64Array(result.compared);
  let avg=0,peak=0,worst=start,failures=0,groups=0,lastFailure=-2;
  let fast=Infinity,slow=-Infinity;
  const spans=[];
  function output(i,decoder){
    const row=rows[i-decoder.delaySamples];
    let value=0;
    for(let j=0;j<decoder.weights.length;j++)value+=decoder.weights[j]*row[j+1];
    return value;
  }
  for(let i=0;i<stop;i++){
    if(i>0){
      const dt=rows[i][0]-rows[i-1][0];
      require(Number.isFinite(dt),'Timestamp spacing is outside the display range.');
      fast=Math.min(fast,dt);slow=Math.max(slow,dt);
    }
    if(i<start)continue;
    const j=i-start;
    const a=reference[j]=output(i,baseline), b=proposed[j]=output(i,candidate);
    const delta=signed[j]=b-a;
    const error=Math.abs(delta);
    avg+=(delta-avg)/(j+1);
    if(error>peak){peak=error;worst=i;}
    if(error>tolerance){
      if(i!==lastFailure+1){
        spans.push({first:i,last:i,peakIndex:i,peak:error});
        groups++;
      }else{
        const current=spans[groups-1];
        current.last=i;
        if(error>current.peak){current.peak=error;current.peakIndex=i;}
      }
      failures++;
      lastFailure=i;
    }
  }
  require(peak===result.peak && rows[worst][0]===result.worstMs && failures===result.failures &&
    groups===result.intervals.length && spans.every((s,i)=>s.first===result.intervals[i].startIndex &&
      s.last===result.intervals[i].endIndex),'Inspection and replay do not agree.');
  function sample(i){
    require(Number.isInteger(i) && i>=start && i<stop,'Choose a frame on the common clock.');
    const j=i-start;
    return {i,ms:rows[i][0],baseline:reference[j],candidate:proposed[j],delta:signed[j],
      baselineSource:i-baseline.delaySamples,candidateSource:i-candidate.delaySamples,
      failed:Math.abs(signed[j])>tolerance};
  }
  function excerpt(center,limit=MAX_TRACE){
    require(Number.isInteger(limit) && limit>0 && limit<=MAX_TRACE,'Choose a bounded trace length.');
    const active=sample(center);
    const first=Math.max(start,Math.min(stop-limit,center-Math.floor(limit/2)));
    const end=Math.min(stop,first+limit);
    return {active,first,last:end-1,samples:Array.from({length:end-first},(_,k)=>sample(first+k))};
  }
  function eventFrame(ms){
    if(!Number.isFinite(ms) || ms<rows[start][0] || ms>rows.at(-1)[0])return null;
    let lo=start,hi=stop-1;
    while(lo<hi){
      const mid=lo+Math.floor((hi-lo)/2);
      if(rows[mid][0]<ms)lo=mid+1;
      else hi=mid;
    }
    return lo;
  }
  return {result,worst,start,stop,spans,signedMean:avg,minSpacingMs:fast,maxSpacingMs:slow,sample,excerpt,eventFrame};
}

// Compact public-safe summary for local history. Raw traces, channel identifiers and versions stay out.
export function replaySummary(result){
  const {compared,peak,rms,failures,passed}=result;
  return {compared,peak,rms,failures,passed,warmupSkipped:result.warmupSkipped,intervals:result.intervals.length};
}
