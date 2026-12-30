// Independent scalar replay using the original kit's verified Walking reader.
// The browser consumes fixed coefficients and Eyes limits. It does not refit the model.
import { replayWalking } from './phantom-replay.mjs';
import { readPhantomShift } from './phantom-shift-evidence.mjs';

export const WALKING_BYTES = 2256426;
const width = 2560, frames = 6*width, lag = 16;
const indices = [0,1,2,3];
const scenarios = [];
for (const i of indices) for (const j of indices) if (j>i) scenarios.push(['swap',[i,j]]);
for (const kind of ['delay','gain','flat','step']) for (const i of indices) scenarios.push([kind,[i]]);
const same = (x,y) => JSON.stringify(x)===JSON.stringify(y);
const verify = ok => { if (!ok) throw Error('The local replay disagrees with the published study.'); };
const close = (x,y) => verify(Number.isFinite(x) && Math.abs(x-y)<=1e-6);
function initial(signal) {
  let sum=0;
  for (let t=0;t<width;t++) sum+=signal[t];
  return sum/width;
}

function compareTransfer(predicted,measured,{transfer,limits}) {
  const expected = transfer.Walking;
  const offsets = indices.map(i=>initial(measured[i])-initial(predicted[i]));
  for (const key of ['raw','adjusted']) {
    const result = expected[key], threshold = limits[key+'Uv'];
    const energy = Array(5).fill(0), errors = Array(5).fill(0);
    let total=0;
    for (const i of indices) {
      close(offsets[i],expected.startupOffsetUv[i]);
      let squared=0, excess=0;
      for (let t=width;t<frames;t++) {
        const w=Math.floor(t/width)-1;
        const e=measured[i][t]-predicted[i][t]-(key==='raw' ? 0 : offsets[i]);
        if (Math.abs(e)>threshold[i]) { errors[w]++; excess++; }
        squared+=e*e;
        energy[w]+=e*e;
      }
      verify(excess===result.channelExcess[i]);
      close(Math.sqrt(squared/(frames-width)),result.channelRmseUv[i]);
      total+=squared;
    }
    verify(same(errors,result.windowExcess));
    close(Math.sqrt(total/(4*(frames-width))),result.rmseUv);
    energy.forEach((x,i)=>close(Math.sqrt(x/(4*width)),result.windowRmseUv[i]));
  }
}

// Online central second moment of a residual gives the MSE of the two centered traces.
function statistics(y,x,start,delay=0,gain=1) {
  let n=0, mean=0, moment=0;
  for (let t=start+lag;t<start+width;t++) {
    const value=y[t]-gain*x[t-delay], delta=value-mean;
    mean+=delta/(++n);
    moment+=delta*(value-mean);
  }
  return {mean,variance:moment/n};
}

function classify(prediction,measured,limits) {
  const offsets=indices.map(i=>initial(measured[i])-initial(prediction[i]));
  const results=[];
  for (let start=width;start<frames;start+=width) {
    const identity=indices.map(i=>statistics(measured[i],prediction[i],start));
    const dc=indices.filter(i=>Math.abs(identity[i].mean-offsets[i])>limits.dcUv[i]);
    let best=limits.shapeUvSquared, shape='none', channels=[];
    for (const [candidate,cols] of scenarios) {
      if (candidate==='step') continue;
      let improvement=0;
      for (const i of cols) {
        const template=candidate==='swap' ? cols[0]+cols[1]-i : i;
        const gain=candidate==='flat' ? 0 : candidate==='gain' ? 1.5 : 1;
        const alt=statistics(measured[i],prediction[template],start,candidate==='delay' ? lag : 0,gain);
        improvement+=(identity[i].variance-alt.variance)/cols.length;
      }
      if (improvement>best) {
        best=improvement;
        shape=candidate;
        channels=cols;
      }
    }
    results.push({shape,channels,dc});
  }
  return results;
}

export function alter(original,kind,cols) {
  const out=original.map(a=>a.slice()), [i,j]=cols;
  const means=original.map(initial);
  if (kind==='persistent') {
    for (let t=0;t<frames;t++) out[i][t]+=100;
    return out;
  }
  for (let t=width*2;t<width*5;t++) {
    if (kind==='swap') {
      out[i][t]=means[i]+(original[j][t]-means[j]);
      out[j][t]=means[j]+(original[i][t]-means[i]);
    } else if (kind==='delay') out[i][t]=original[i][t-lag];
    else if (kind==='gain') out[i][t]=means[i]+1.5*(original[i][t]-means[i]);
    else if (kind==='flat') out[i][t]=means[i];
    else out[i][t]+=kind==='step' ? 100 : 0;
  }
  return out;
}

function compareBaseline(baseline,report) {
  baseline.forEach((window,index)=>{
    const row=report.stress.unmodified.byWindow[index];
    const label=i=>report.channels[i];
    verify(row.shape===window.shape && same(row.channels,window.channels.map(label)) &&
      same(row.dc,window.dc.map(label)));
  });
}

function outcome(kind,cols,{shape,channels,dc}) {
  if (kind==='step') return dc.length ? same(dc,cols) ? 'exact' : 'wrongChannels' : 'missed';
  if (shape==='none') return 'missed';
  if (shape!==kind) return 'wrongClass';
  return same(cols,channels) ? 'exact' : 'wrongChannels';
}

export async function auditWalkingTransfer(buffer,{signal,onProgress}={}) {
  signal?.throwIfAborted();
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength!==WALKING_BYTES) {
    throw Error('Choose the original Walking.npz from the public replay kit.');
  }
  const {report} = await readPhantomShift();
  signal?.throwIfAborted();
  const run = await replayWalking(buffer);
  signal?.throwIfAborted();
  verify(run.reproduced);
  const predicted=run.channels.map(c=>c.predicted);
  const measured=run.channels.map(c=>c.measured);
  compareTransfer(predicted,measured,report);
  const test=signals=>classify(predicted,signals,report.limits);
  const baseline=test(measured);
  compareBaseline(baseline,report);
  const trials=[['sham',[0]],...indices.map(i=>['persistent',[i]]),...scenarios];
  const counts={};
  let done=0;
  for (const [kind,cols] of trials) {
    signal?.throwIfAborted();
    const copy=alter(measured,kind,cols);
    const result=test(copy);
    if (kind==='sham' || kind==='persistent') {
      verify(same(result,baseline));
      const i=cols[0], shift=initial(copy[i])-initial(measured[i]);
      close(shift,kind==='persistent' ? 100 : 0);
      for (let t=0;t<frames;t++) close(copy[i][t]-measured[i][t],shift);
    } else {
      verify(same(result[0],baseline[0]) && same(result[4],baseline[4]));
      const row=counts[kind] ??= {scenarios:0,windows:0,shape:0,dc:0,both:0,
        exact:0,wrongClass:0,wrongChannels:0,missed:0,exactOnControl:0,newExact:0};
      row.scenarios++;
      for (const index of [1,2,3]) {
        const actual=result[index];
        const before=outcome(kind,cols,baseline[index]), observed=outcome(kind,cols,actual);
        row.windows++;
        row[observed]++;
        if (actual.shape!=='none') row.shape++;
        if (actual.dc.length) row.dc++;
        if (actual.shape!=='none' && actual.dc.length) row.both++;
        if (before==='exact') row.exactOnControl++;
        if (observed==='exact' && before!=='exact') row.newExact++;
      }
    }
    onProgress?.(++done,trials.length);
    // Yield between copies so navigation and cancellation can interrupt a long replay.
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  signal?.throwIfAborted();
  for (const [name,reference] of Object.entries(report.stress.families)) {
    verify(Object.keys(reference).every(k=>counts[name][k]===reference[k]));
  }
  return Object.freeze({reproduced:true,scenarios:scenarios.length,controls:trials.length-scenarios.length,
    adjustedExcess:report.transfer.Walking.adjusted.excess});
}
