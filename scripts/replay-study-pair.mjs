// One team claim covers two separately reaped, serial calculations.
// The only public result is the ordinary five-field reference receipt.
import { checkSource, repeatedMatch, repeatedStudy } from '../server/replay-methods.mjs';

const count=n=>Number.isSafeInteger(n) && n>=0;
function account(meter,usage) {
  if (!meter) return;
  const measured=usage.length && usage.every(row=>count(row.cpuMicros) && count(row.peakKiB));
  meter.cpuMicros=measured ? usage.reduce((s,row)=>s+row.cpuMicros,0) : null;
  meter.peakKiB=measured ? Math.max(...usage.map(row=>row.peakKiB)) : null;
}

export async function repeatPair(method, signal, meter, calculate) {
  if (!repeatedStudy(method.kind)) throw Error('Expected a two-pass method.');
  const start=performance.now(), deadline=start+method.wallSeconds*1000;
  const usage=[], passes=[];
  try {
    for (let n=0;n<2;n++) {
      if (signal?.aborted) return {failure:'interrupted'};
      checkSource(method.kind);
      const remaining=Math.floor(deadline-performance.now());
      if (remaining<=0) return {failure:'timeout'};
      const row=meter?{}:null;
      if (row) usage.push(row);
      const result=await calculate(row,remaining);
      if (result.failure) return {failure:result.failure};
      if (signal?.aborted) return {failure:'interrupted'};
      if (performance.now()>deadline) return {failure:'timeout'};
      if (!count(result.cpuMillis) || !count(result.peakKiB) || !result.peakKiB ||
          result.python!=='3.12.16' || typeof result.serialized!=='string') return {failure:'worker'};
      if (result.peakKiB>=260*1024 || method.kind==='epi-motion' && result.peakKiB*1024>=200000000)
        return {failure:'memory'};
      passes.push(result);
    }
    checkSource(method.kind);
    const [a,b]=passes;
    if (!repeatedMatch(method.kind,a.serialized,b.serialized)) return {failure:'mismatch'};
    if (performance.now()>deadline) return {failure:'timeout'};
    return {fingerprint:method.expected,peakKiB:Math.max(a.peakKiB,b.peakKiB),
      cpuMillis:a.cpuMillis+b.cpuMillis,wallMillis:Math.round(performance.now()-start),python:a.python};
  } finally {
    // If a pass has no usage, avoid presenting partial time or memory as complete.
    account(meter,usage);
  }
}
