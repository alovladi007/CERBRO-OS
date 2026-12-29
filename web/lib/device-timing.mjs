// Bench recordings only. The two streams share a declared start and nominal sample rate.
// Check timing before pairing any reference and measurement values by sample index.
const check=(ok,message)=>{ if(!ok) throw new Error(message); };
const finite=Number.isFinite;
export const benchTimeLimitMs=86_400_000;
const numbers=(a,b)=>a-b;

export function checkClockPlan(sampleHz,limits) {
  check(finite(sampleHz) && sampleHz>=1 && sampleHz<=100000,'Invalid nominal sampling rate.');
  const fields=['maxStepErrorMs','maxPairSkewMs','maxClockPpm','maxTriggerDelayMs',
    'maxTriggerResidualMs','minMarkerCoverage'];
  check(limits && typeof limits==='object' && !Array.isArray(limits) &&
    Object.keys(limits).length===fields.length && fields.every(k=>Object.hasOwn(limits,k) &&
    finite(limits[k]) && limits[k]>=0),'Provide the six finite timing limits.');
  check(limits.minMarkerCoverage>0 && limits.minMarkerCoverage<=1 &&
    limits.maxStepErrorMs<500/sampleHz && limits.maxPairSkewMs<500/sampleHz,
    'Require marker coverage and step and pair limits below half a sample.');
}

// Linear slope of y with respect to x. A centered second pass avoids subtracting raw squares.
export function benchTrend(x,y) {
  check(x.length===y.length && x.length>=2,'Incomplete series for trend.');
  let mx=0,my=0;
  for(let i=0;i<x.length;i++) {mx+=x[i];my+=y[i];}
  mx/=x.length;
  my/=x.length;
  let xx=0,xy=0;
  for(let i=0;i<x.length;i++) {
    const dx=x[i]-mx;
    xx+=dx*dx;
    xy+=dx*(y[i]-my);
  }
  const slope=xy/xx;
  let squares=0,maxResidual=0;
  for(let i=0;i<x.length;i++) {
    const residual=(y[i]-my)-slope*(x[i]-mx);
    squares+=residual*residual;
    maxResidual=Math.max(maxResidual,Math.abs(residual));
  }
  check(xx>0 && [mx,my,slope,squares,maxResidual].every(finite),'Unusable trend or numerical range.');
  return {slope,mean:my,rmsResidual:Math.sqrt(squares/x.length),maxResidual};
}

function sampleClock(times,period) {
  check(Array.isArray(times) && times.length>=3 && times.length<=100000,'Expected 3–100,000 sample times.');
  let maxStepErrorMs=0,irregularSteps=0;
  for(let i=0;i<times.length;i++){
    check(finite(times[i]) && times[i]>=0 && times[i]<=benchTimeLimitMs &&
      (!i || times[i]>times[i-1]),'Expected increasing relative milliseconds within one day.');
    if(!i) continue;
    const deviation=Math.abs(times[i]-times[i-1]-period);
    maxStepErrorMs=Math.max(maxStepErrorMs,deviation);
    if(deviation>=period/2) irregularSteps++;
  }
  const durationMs=times.at(-1)-times[0];
  const periodErrorPpm=(durationMs/((times.length-1)*period)-1)*1e6;
  return {samples:times.length,durationMs,maxStepErrorMs,periodErrorPpm,irregularSteps};
}

function percentile(sorted,q) {
  const index=(sorted.length-1)*q,lower=Math.floor(index);
  return sorted[lower]+(sorted[Math.ceil(index)]-sorted[lower])*(index-lower);
}

export function inspectBenchTiming(referenceMs,measuredMs,markers,sampleHz,limits) {
  checkClockPlan(sampleHz,limits);
  const period=1000/sampleHz;
  const reference=sampleClock(referenceMs,period), measured=sampleClock(measuredMs,period);
  check(Array.isArray(markers) && markers.length>=3 && markers.length<=10000,
    'Provide 3–10,000 paired synchronization events.');
  const ids=new Set(), times=[], delays=[];
  for(let i=0;i<markers.length;i++){
    const event=markers[i];
    check(Array.isArray(event) && event.length===3 && typeof event[0]==='string' &&
      event[0].length<=96 && event[0].trim().length>0,'Expected an event code and two times per marker.');
    const [label,a,b]=event, id=label.normalize('NFKC').trim().toLowerCase();
    check(!ids.has(id) && finite(a) && finite(b) && a>=referenceMs[0] && a<=referenceMs.at(-1) &&
      b>=measuredMs[0] && b<=measuredMs.at(-1) && (!i || (a>markers[i-1][1] && b>markers[i-1][2])),
      'Paired marker codes must be unique and times must increase inside both recordings.');
    ids.add(id);
    times.push(a);
    delays.push(b-a);
  }
  const coverage=Math.min((times.at(-1)-times[0])/reference.durationMs,
    (markers.at(-1)[2]-markers[0][2])/measured.durationMs);
  const {slope,maxResidual}=benchTrend(times,delays);
  const absolute=delays.map(Math.abs).sort(numbers);
  const trigger={count:markers.length,coverage,medianDelayMs:percentile(delays.sort(numbers),.5),
    p95AbsDelayMs:percentile(absolute,.95),peakAbsDelayMs:absolute.at(-1),
    relativeDriftPpm:slope*1e6,maxResidualMs:maxResidual};
  check(finite(trigger.relativeDriftPpm),'Invalid trigger timing range.');
  const paired=reference.samples===measured.samples;
  let maxPairSkewMs=paired?0:null;
  if(paired) for(let i=0;i<reference.samples;i++)
    maxPairSkewMs=Math.max(maxPairSkewMs,Math.abs(referenceMs[i]-measuredMs[i]));

  const violations=[];
  if(!paired) violations.push('sample-count');
  for(const [name,clock] of [['reference',reference],['measured',measured]]) {
    if(clock.maxStepErrorMs>limits.maxStepErrorMs) violations.push(name+'-step');
    if(Math.abs(clock.periodErrorPpm)>limits.maxClockPpm) violations.push(name+'-period');
  }
  if(paired && maxPairSkewMs>limits.maxPairSkewMs) violations.push('sample-skew');
  if(coverage<limits.minMarkerCoverage) violations.push('marker-coverage');
  if(Math.abs(trigger.relativeDriftPpm)>limits.maxClockPpm) violations.push('marker-drift');
  if(trigger.peakAbsDelayMs>limits.maxTriggerDelayMs) violations.push('trigger-delay');
  if(trigger.maxResidualMs>limits.maxTriggerResidualMs) violations.push('trigger-residual');
  return {reference,measured,maxPairSkewMs,trigger,violations,withinLimits:!violations.length};
}
