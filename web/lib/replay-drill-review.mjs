// Verify the installed rehearsal set against the catalog already used in project review.
import { drillText, drillPin } from './replay-drill-evidence.mjs';
import { assembleDrills } from './replay-drill-receipts.mjs';
import { reviewRelease } from './pilot-review.mjs';
import { sha256 } from './science.mjs';

const check=v=>{if(!v)throw Error('No checked replay evidence.');};
const pretty=v=>JSON.stringify(v,null,2)+'\n';
export async function verifyDrills(text=drillText()) {
  check(typeof text==='string' && text.length>0 && text.length<=262144 && await sha256(text)===drillPin);
  const d=JSON.parse(text);
  check(text===pretty(d) && Array.isArray(d?.runs) && d.runs.length>0 && d.runs.length<=128);
  const {methods,replay}=await reviewRelease();
  const hashes=await Promise.all(d.runs.map(row=>sha256(pretty(row.receipt))));
  const report=assembleDrills(d,drillPin,methods,hashes);
  // The EEG example elsewhere on this screen is already one of these jobs.
  const example=await sha256(pretty(replay));
  check(report.failures===0 && hashes.filter(h=>h===example).length===1);
  return report;
}

export function selectDrills(report,method='all') {
  const coverage=report.coverage.filter(r=>method==='all' || r.method===method);
  check(coverage.length && (method==='all' || coverage.length===1));
  const runs=report.runs.filter(r=>method==='all' || r.method===method);
  const sum=(rows,key)=>rows.reduce((a,r)=>a+r[key],0);
  const retries=runs.filter(r=>r.attempts===2);
  check(sum(coverage,'reports')===runs.length && sum(coverage,'attempts')===sum(runs,'attempts'));
  const stats=runs.length?{
    attempts:sum(runs,'attempts'),
    interrupted:retries.length,
    missingDelays:retries.filter(r=>r.interruption==='delay-unrecorded').length,
    interruptedCpuMicros:retries.length?sum(retries,'interruptedCpuMicros'):null,
    attemptCpuMicros:sum(runs,'attemptCpuMicros'),
    peakAttemptKiB:Math.max(...runs.map(r=>r.peakAttemptKiB))
  }:null;
  return {method,coverage,runs,stats};
}
