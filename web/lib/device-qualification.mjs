// Private bench protocol. The raw packet and fit stay behind a short-lived handle.
// The portable receipt has no serial, operator, lab, timestamps, traces or individual input hashes.
import { evaluateTwin } from './device-twin.mjs';
import { qualify } from './twin-revision.mjs';
import { inspectBenchTiming, benchTrend, checkClockPlan } from './device-timing.mjs';

const state=new WeakMap();
const version='cerebro-bench-receipt-v1';
const factors=Object.freeze({V:1e6,mV:1000,uV:1,'µV':1,'μV':1});
const check=(valid,message)=>{if(!valid) throw new Error(message);};
const positive=n=>Number.isFinite(n) && n>0;
const token=s=>typeof s==='string' && s.length>0 && s.length<=128 &&
  s.trim()===s && !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/u.test(s);
const normalized=s=>s.normalize('NFKC').trim().toLowerCase();
const unique=items=>new Set(items).size===items.length;
const hex=buffer=>Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');
const json=value=>JSON.stringify(value);
const sha=async value=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json(value))));

// Copy strict, bounded JSON before any asynchronous work. Sort object keys for replay.
function snapshot(input,budget=2200000) {
  function visit(value,depth) {
    check(--budget>=0 && depth<=14,'Bench input exceeds the local review budget.');
    if(value===null || typeof value==='boolean' || Number.isFinite(value)) return value;
    if(typeof value==='string') {
      check(value.length<=256,'Bench field too long.');
      return value;
    }
    if(Array.isArray(value)) {
      check(value.length<=100000,'Bench array too long.');
      const out=[];
      for(let i=0;i<value.length;i++){
        check(Object.hasOwn(value,i),'Missing array value.');
        out.push(visit(value[i],depth+1));
      }
      return out;
    }
    check(value && typeof value==='object' && Object.getPrototypeOf(value)===Object.prototype,
      'Use plain finite JSON values for bench evidence.');
    const keys=Object.keys(value).sort();
    check(keys.length<=64 && keys.every(k=>k.length<=96 && !['constructor','prototype','__proto__'].includes(k)),
      'Unexpected bench fields.');
    return Object.fromEntries(keys.map(k=>[k,visit(value[k],depth+1)]));
  }
  return visit(input,0);
}

function shape(row,keys) {
  check(row && typeof row==='object' && !Array.isArray(row) &&
    Object.keys(row).length===keys.length && keys.every(k=>Object.hasOwn(row,k)),
    'Missing or unrecognized bench fields.');
}

function date(value) {
  const ms=typeof value==='string'?Date.parse(value):NaN;
  check(typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(ms) && new Date(ms).toISOString()===value,'Expected a valid UTC timestamp with milliseconds.');
  return ms;
}

function checkPlan(plan) {
  shape(plan,['origin','equipment','channels','approvedAt','limitSource','timingLimits','minSamples']);
  const {origin,equipment,channels,limitSource,minSamples}=plan;
  check(['synthetic','operator-declared-bench'].includes(origin) && token(limitSource),
    'Declare the acquisition origin and the source of limits.');
  check(Number.isInteger(minSamples) && minSamples>=3 && minSamples<=100000,'Invalid minimum sample count.');
  shape(equipment,['device','reference','settings']);
  const {device,reference,settings}=equipment;
  shape(device,['model','serial','firmware']);
  shape(reference,['model','serial','firmware','certificate','calibratedAt','expiresAt']);
  shape(settings,['sampleHz','referenceUnit','measuredUnit','gain','filters','montage']);
  check([...Object.values(device),...Object.values(reference),settings.filters,settings.montage].every(token) &&
    positive(settings.gain) && [settings.referenceUnit,settings.measuredUnit].every(unit=>
      typeof unit==='string' && Object.hasOwn(factors,unit)),'Invalid equipment, settings or voltage units.');
  check(normalized(device.serial)!==normalized(reference.serial) ||
    normalized(device.model)!==normalized(reference.model),'Require a distinct reference instrument.');
  check(date(reference.calibratedAt)<date(reference.expiresAt),'Invalid reference calibration interval.');
  date(plan.approvedAt);
  checkClockPlan(settings.sampleHz,plan.timingLimits);
  check(Array.isArray(channels) && channels.length>=1 && channels.length<=64 &&
    channels.length*minSamples<=120000,'Invalid channel or sample budget.');
  for(const row of channels) {
    shape(row,['reference','measured','peakUv','rmsUv','trendUvPerSecond','minCalibrationSpanUv',
      'minSpanFraction','gainRange','maxOffsetUv']);
    check(token(row.reference) && token(row.measured) &&
      Array.isArray(row.gainRange) && row.gainRange.length===2 && row.gainRange.every(Number.isFinite) &&
      row.gainRange[0]<=row.gainRange[1] && (row.gainRange[0]>0 || row.gainRange[1]<0) &&
      [row.peakUv,row.rmsUv,row.trendUvPerSecond,row.maxOffsetUv].every(x=>Number.isFinite(x) && x>=0) &&
      positive(row.minCalibrationSpanUv) && positive(row.minSpanFraction) && row.minSpanFraction<=1,
      'Invalid channel limits or mapping.');
  }
  for(const key of ['reference','measured'])
    check(unique(channels.map(row=>normalized(row[key]))),'Duplicate channel in declared mapping.');
}

function stream(record,kind,plan) {
  shape(record,['channels','unit','rows']);
  const {channels,unit,rows}=record;
  const labels=plan.channels.map(item=>item[kind]);
  const expected=plan.equipment.settings[kind+'Unit'];
  check(Array.isArray(channels) && channels.length===labels.length && channels.every(token) &&
    unique(channels.map(normalized)) && labels.every(name=>channels.includes(name)) &&
    typeof unit==='string' && Object.hasOwn(factors,unit) && factors[unit]===factors[expected],
    'Recording labels or voltage units differ from the plan.');
  check(Array.isArray(rows) && rows.length>=3 && rows.length<=100000 &&
    rows.length*labels.length<=120000,'Recording exceeds the bench frame budget or is too short.');
  const order=labels.map(name=>channels.indexOf(name)+1);
  const time=[],values=labels.map(()=>[]);
  for(const row of rows) {
    check(Array.isArray(row) && row.length===labels.length+1 && row.every(Number.isFinite),
      'Expected finite relative time and one measurement per label.');
    time.push(row[0]);
    for(let j=0;j<order.length;j++){
      const value=row[order[j]]*factors[unit];
      check(Number.isFinite(value) && Math.abs(value)<=1e12,'Voltage conversion exceeds the numerical range.');
      values[j].push(value);
    }
  }
  return {time,values};
}

async function acquisition(item,plan) {
  shape(item,['session','operator','startedAt','sourceSha256','equipment','markers','reference','measured']);
  check(token(item.session) && token(item.operator) && typeof item.sourceSha256==='string' &&
    /^[a-f0-9]{64}$/.test(item.sourceSha256),'Declare a bench session, operator and source SHA-256.');
  check(json(item.equipment)===json(plan.equipment),
    'Instrument identity, firmware, reference or settings differ from the frozen plan.');
  const {settings,reference:standard}=plan.equipment;
  const reference=stream(item.reference,'reference',plan),measured=stream(item.measured,'measured',plan);
  const timing=inspectBenchTiming(reference.time,measured.time,item.markers,settings.sampleHz,plan.timingLimits);
  const start=date(item.startedAt);
  const stop=start+Math.ceil(Math.max(reference.time.at(-1),measured.time.at(-1))+1000/settings.sampleHz);
  check(start>=date(standard.calibratedAt) && stop<=date(standard.expiresAt),
    'Acquisition falls outside the declared reference calibration interval.');
  const content=await sha(measured.values);
  return {session:normalized(item.session),operator:normalized(item.operator),source:item.sourceSha256,
    start,stop,content,reference,measured,timing};
}

function checkSequence(records) {
  check(unique(records.map(r=>r.session)) && unique(records.map(r=>r.source)),
    'Reused session code or acquisition source.');
  for(let i=1;i<records.length;i++) check(records[i-1].stop<=records[i].start,
    'Acquisitions must be chronological and disjoint.');
}

function span(values) {
  let low=Infinity,high=-Infinity;
  for(const x of values) {low=Math.min(low,x);high=Math.max(high,x);}
  return high-low;
}

function summary(record,plan) {
  const violations=[];
  if(Math.min(record.reference.time.length,record.measured.time.length)<plan.minSamples)
    violations.push('sample-budget');
  const withinLimits=record.timing.withinLimits && !violations.length;
  return {timing:record.timing,violations,withinLimits,channels:null};
}

const pairs=(record,j)=>record.reference.values[j].map((x,i)=>[x,record.measured.values[j][i]]);
function fit(plan,calibration,validation) {
  const {model:device,firmware}=plan.equipment.device;
  const fits=plan.channels.map((spec,j)=>evaluateTwin({
    channel:spec.measured,device,firmware,unit:'uV',tolerance:spec.peakUv,
    calibration:{session:calibration.session,pairs:pairs(calibration,j)},
    validation:{session:validation.session,pairs:pairs(validation,j)}
  }));
  return {device,firmware,fits};
}

function score(record,plan,twin,validation=false,masks=null) {
  const result=summary(record,plan);
  if(!result.withinLimits) return result;
  const {time,values}=record.reference;
  const seconds=time.map(t=>t/1000);
  // Cross-check held sessions using the existing registry's per-sample range and residual gate.
  const original=validation?null:qualify(twin,{
    device:twin.device,firmware:twin.firmware,session:record.session,
    channels:plan.channels.map((spec,j)=>({name:spec.measured,unit:'uV',
      rows:time.map((t,i)=>[t,values[j][i],record.measured.values[j][i]])}))
  });
  result.channels=twin.fits.map((model,j)=>{
    const limits=plan.channels[j], [lo,hi]=model.calibrationRange;
    const residuals=[];
    const mask=masks?new Uint8Array(time.length):null;
    if(masks) masks.push(mask);
    let outside=0,overPeak=0,failed=0,peakUv=0,squares=0,firstFailure=null,lastFailure=null;
    for(let i=0;i<time.length;i++) {
      const x=values[j][i];
      const residual=record.measured.values[j][i]-(model.gain*x+model.offset);
      const error=Math.abs(residual),out=x<lo || x>hi,excess=error>limits.peakUv;
      residuals.push(residual);
      squares+=error**2;
      peakUv=Math.max(peakUv,error);
      if(out) outside++;
      if(excess) overPeak++;
      if(out || excess) {
        if(mask) mask[i]=1;
        failed++;
        if(firstFailure===null) firstFailure=i;
        lastFailure=i;
      }
    }
    const rmsUv=Math.sqrt(squares/time.length);
    const trend=benchTrend(seconds,residuals);
    const spanFraction=span(values[j])/(hi-lo);
    check(Number.isFinite(spanFraction) && Number.isFinite(rmsUv),'Invalid signal range.');
    if(validation) check(model.peak===peakUv && model.outsideRange===outside && model.rms===rmsUv,
      'Validation disagrees with affine calibration.');
    else check(original.traces[j].failures===failed && original.traces[j].peak===peakUv,
      'Qualification disagrees with registry replay.');
    const violations=[];
    if(outside) violations.push('range');
    if(spanFraction<limits.minSpanFraction) violations.push('excitation');
    if(overPeak) violations.push('peak');
    if(rmsUv>limits.rmsUv) violations.push('rms');
    if(Math.abs(trend.slope)>limits.trendUvPerSecond)
      violations.push(trend.slope>0?'positive-trend':'negative-trend');
    return {channel:j+1,spanFraction,outside,overPeak,failed,firstFailure,lastFailure,peakUv,rmsUv,
      meanResidualUv:trend.mean,trendUvPerSecond:trend.slope,detrendedRmsUv:trend.rmsResidual,violations};
  });
  result.withinLimits=result.channels.every(row=>!row.violations.length);
  return result;
}

function aggregateLimits(plan) {
  return {sampleHz:plan.equipment.settings.sampleHz,unit:'uV',minSamples:plan.minSamples,
    timing:structuredClone(plan.timingLimits),
    channels:plan.channels.map(({reference,measured,...limits},i)=>({channel:i+1,...limits}))};
}

function identity(record) {
  const {source,session,operator,start,stop,content}=record;
  return {source,session,operator,start,stop,content};
}

export async function freezeDevice(input) {
  const registration=snapshot(input);
  shape(registration,['schema','plan','calibration','validation','frozenAt']);
  check(registration.schema==='cerebro-bench-private-v1','Unsupported private registration.');
  const {plan}=registration;
  checkPlan(plan);
  const calibration=await acquisition(registration.calibration,plan);
  const validation=await acquisition(registration.validation,plan);
  checkSequence([calibration,validation]);
  const frozenAt=date(registration.frozenAt);
  check(date(plan.approvedAt)<=calibration.start && validation.stop<=frozenAt,
    'Declare limits before calibration and freeze only after validation.');
  const calibrationReport=summary(calibration,plan);
  let validationReport=summary(validation,plan);
  const blocked=[];
  if(calibration.content===validation.content) blocked.push('duplicate-measured-content');
  if(calibrationReport.withinLimits) {
    calibrationReport.channels=plan.channels.map((spec,j)=>{
      const spanUv=span(calibration.reference.values[j]);
      const sufficient=spanUv>=spec.minCalibrationSpanUv;
      return {channel:j+1,spanUv,violations:sufficient?[]:['calibration-span']};
    });
    calibrationReport.withinLimits=calibrationReport.channels.every(r=>!r.violations.length);
  }
  if(!calibrationReport.withinLimits) blocked.push('calibration');
  let twin=null;
  if(calibrationReport.withinLimits && validationReport.withinLimits) {
    twin=fit(plan,calibration,validation);
    for(const [j,model] of twin.fits.entries()) {
      const row=calibrationReport.channels[j], limits=plan.channels[j];
      row.gain=model.gain;
      row.offsetUv=model.offset;
      if(model.gain<limits.gainRange[0] || model.gain>limits.gainRange[1]) row.violations.push('gain');
      if(Math.abs(model.offset)>limits.maxOffsetUv) row.violations.push('offset');
    }
    calibrationReport.withinLimits=calibrationReport.channels.every(r=>!r.violations.length);
    if(!calibrationReport.withinLimits) blocked.push('calibration');
    validationReport=score(validation,plan,twin,true);
  } else if(!calibrationReport.withinLimits && validationReport.withinLimits) {
    validationReport.withinLimits=null;
  }
  if(validationReport.withinLimits===false) blocked.push('validation');
  // The public preview is a separate copy. No caller mutation can adjust the frozen fit or limits.
  const preview={schema:'cerebro-bench-preview-v1',origin:plan.origin,ready:blocked.length===0,
    blocked,limits:aggregateLimits(plan),calibration:calibrationReport,validation:validationReport};
  const handle=Object.freeze(structuredClone(preview));
  if(preview.ready) state.set(handle,{plan,twin,preview,frozenAt,registration,
    prior:[identity(calibration),identity(validation)]});
  return handle;
}

export function forgetDevice(handle) {
  return state.delete(handle);
}

function failures(result) {
  return [...result.timing.violations.map(key=>'clock/'+key),...result.violations,
    ...(result.channels??[]).flatMap(row=>row.violations.map(key=>'channel-'+row.channel+'/'+key))];
}

function compareSignals(records,results,masks) {
  if(results.length!==2 || !results.every(r=>r.channels)) return null;
  const [a,b]=records.map(r=>r.reference);
  const sameGrid=a.time.length===b.time.length && a.time.every((t,i)=>t===b.time[i]);
  return results[0].channels.map((first,j)=>{
    const later=results[1].channels[j];
    const sameStimulusGrid=sameGrid && a.values[j].every((value,i)=>value===b.values[j][i]);
    let overlap=null;
    if(sameStimulusGrid) {
      let both=0,either=0;
      for(let k=0;k<a.time.length;k++) {
        const left=masks[0][j][k],right=masks[1][j][k];
        both+=left & right;
        either+=left | right;
      }
      overlap={both,either,jaccard:either?both/either:null};
    }
    const meanResidualChangeUv=later.meanResidualUv-first.meanResidualUv;
    const trendChangeUvPerSecond=later.trendUvPerSecond-first.trendUvPerSecond;
    check([meanResidualChangeUv,trendChangeUvPerSecond].every(Number.isFinite),
      'Cannot compare residuals outside the numerical range.');
    return {channel:first.channel,meanResidualChangeUv,trendChangeUvPerSecond,sameStimulusGrid,overlap};
  });
}

function comparison(records,results,prior,masks) {
  const first=failures(results[0]);
  const repeated=records.length===2;
  const second=repeated?failures(results[1]):[];
  const sameValues=!unique([...prior,...records].map(r=>r.content));
  const differentOperator=repeated && [...prior,records[0]].every(r=>r.operator!==records[1].operator);
  const shared=first.filter(test=>second.includes(test));
  const repeatStatus=sameValues?'duplicate-measured-content':!repeated?'single-session':
    differentOperator?'different-operator-declared':'same-team-repeat';
  const pattern=!repeated?'single-session':shared.length?'same-criterion-exceeded':
    !first.length && !second.length?'no-exceedance':first.length && second.length?'different-criteria':
    first.length?'first-only':'repeat-only';
  return {repeatStatus,pattern,first,second,shared,
    signals:compareSignals(records,results,masks),
    bothSignalsScored:repeated && results.every(r=>r.channels!==null),
    eligibleDeclaredRepeat:repeated && !sameValues && differentOperator};
}

async function receipt(handle,runs,nonce) {
  const current=state.get(handle);
  check(current,'Use a live, validated local registration.');
  const sessions=snapshot(runs);
  check(Array.isArray(sessions) && [1,2].includes(sessions.length),'Supply one or two later acquisitions.');
  const {plan,prior,twin,frozenAt,preview,registration}=current;
  const records=[];
  for(const item of sessions) records.push(await acquisition(item,plan));
  checkSequence([...prior,...records]);
  check(records[0].start>=frozenAt,'A qualification acquisition predates the frozen calibration.');
  const masks=records.map(()=>[]);
  const results=records.map((record,i)=>score(record,plan,twin,false,masks[i]));
  const binding=await sha([version,nonce,registration,sessions]);
  check(state.has(handle),'The local registration has been cleared.');
  return {schema:version,origin:plan.origin,identity:'operator-declared',hardwareVerified:false,
    sourceFilesVerified:false,
    qualificationClaim:false,binding:{algorithm:'SHA-256',nonce,commitment:binding},
    registration:structuredClone(preview),results,comparison:comparison(records,results,prior,masks),
    withinLimits:results.every(r=>r.withinLimits)};
}

export function qualifyDevice(handle,runs) {
  return receipt(handle,runs,hex(crypto.getRandomValues(new Uint8Array(16))));
}

export async function verifyDeviceReceipt(registration,runs,portable) {
  // Use the same nonce for replay, never a stable public serial number or operator hash.
  const expected=snapshot(portable,160000);
  check(expected.schema===version && typeof expected.binding?.nonce==='string' &&
    /^[a-f0-9]{32}$/.test(expected.binding.nonce),'Invalid bench receipt or version.');
  const sessions=snapshot(runs);
  const handle=await freezeDevice(registration);
  try {
    const replay=await receipt(handle,sessions,expected.binding.nonce);
    check(replay.binding.commitment===expected.binding.commitment,'Private packet differs from the receipt.');
    check(json(snapshot(replay,160000))===json(expected),'Replayed bench results differ from the receipt.');
    return replay;
  } finally {forgetDevice(handle);}
}
