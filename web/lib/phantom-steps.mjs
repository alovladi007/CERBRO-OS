// Original aggregate bytes from docs/PHANTOM-STEPS-RESULTS.json. No recordings.
import {sha256} from './science.mjs';
import {replayWalking} from './phantom-replay.mjs';
import {alter,WALKING_BYTES} from './phantom-shift-audit.mjs';
import {PHANTOM_SHIFT_SHA256} from './phantom-shift-evidence.mjs';

const published=`{
  "allSteps": {
    "both": 87,
    "clean": 0,
    "edges": 192,
    "extra": 19638,
    "matched": 182,
    "maxErrorSamples": 64,
    "missed": 10,
    "scenarios": 96
  },
  "archiveSha256": "45f28b897fafb1c7e6733b582eafa2ee35f5793eca251ee555786a60d1c55dbe",
  "byMagnitudeUv": {
    "10": {
      "both": 16,
      "clean": 0,
      "edges": 48,
      "extra": 4913,
      "matched": 39,
      "maxErrorSamples": 64,
      "missed": 9,
      "scenarios": 24
    },
    "100": {
      "both": 24,
      "clean": 0,
      "edges": 48,
      "extra": 4908,
      "matched": 48,
      "maxErrorSamples": 0,
      "missed": 0,
      "scenarios": 24
    },
    "25": {
      "both": 23,
      "clean": 0,
      "edges": 48,
      "extra": 4909,
      "matched": 47,
      "maxErrorSamples": 63,
      "missed": 1,
      "scenarios": 24
    },
    "50": {
      "both": 24,
      "clean": 0,
      "edges": 48,
      "extra": 4908,
      "matched": 48,
      "maxErrorSamples": 25,
      "missed": 0,
      "scenarios": 24
    }
  },
  "channels": [
    "A1",
    "A2",
    "A3",
    "A4"
  ],
  "credit": "Downey RJ and Ferris DP. Sensors 2023, 23, 8214. doi:10.3390/s23198214",
  "dataset": "OpenNeuro ds004784 v1.0.4",
  "framesPerCondition": 15360,
  "implementationSha256": "8fb74a0382c67270b23d45d7ef1d9bd5ed78c881236b414d625d437ae84e9c8d",
  "intervalSamples": [
    [
      5120,
      12800
    ],
    [
      5696,
      9920
    ],
    [
      7424,
      11648
    ]
  ],
  "license": "CC0",
  "meanFrames": 128,
  "otherChanges": {
    "delay": {
      "detections": 836,
      "flagged": 4,
      "scenarios": 4
    },
    "flat": {
      "detections": 730,
      "flagged": 4,
      "scenarios": 4
    },
    "gain": {
      "detections": 866,
      "flagged": 4,
      "scenarios": 4
    },
    "swap": {
      "detections": 1235,
      "flagged": 6,
      "scenarios": 6
    }
  },
  "planSha256": "a96bc0af71aa51d4934e98bf61aadc94bf417911b0a275fbce71d9102bef9c3f",
  "primary": {
    "both": 4,
    "clean": 0,
    "edges": 8,
    "extra": 816,
    "matched": 8,
    "maxErrorSamples": 0,
    "missed": 0,
    "scenarios": 4
  },
  "priorSha256": "22574c8c32da93210cbb88aeca860881095c9732746a5334f5f9ae9638863edf",
  "sampleRateHz": 512,
  "schema": "cerebro-phantom-steps-v1",
  "scope": "One measured Walking excerpt reused for digital controls. No independent hardware qualification.",
  "software": {
    "numpy": "2.3.5",
    "python": "3.12.16"
  },
  "thresholdUv": [
    9.011332466070598,
    7.474171500805824,
    6.261851006297547,
    5.9263700823212275
  ],
  "toleranceSamples": 64,
  "unmodified": {
    "constantAndShamUnchanged": true,
    "detections": 206,
    "originalOffsetWindows": 5,
    "perChannel": [
      13,
      61,
      72,
      60
    ]
  }
}
`;
export const stepsDigest='f28b6cc66c893b9a592aa7705edc78a39215812f74a05c33efc1e41136cd05ed';
const guard=ok=>{if(!ok)throw Error('The step localization report could not be reproduced.');};
const sum=a=>a.reduce((s,x)=>s+x,0);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const match=(actual,reference)=>guard(Object.keys(reference).every(k=>actual[k]===reference[k]));

export async function readSteps(text=published) {
  guard(typeof text==='string' && text.length===published.length && await sha256(text)===stepsDigest);
  const r=JSON.parse(text);
  guard(r.priorSha256===PHANTOM_SHIFT_SHA256 && r.sampleRateHz===512 && r.meanFrames===128 &&
    r.toleranceSamples===64 && r.unmodified.detections===sum(r.unmodified.perChannel));
  for(const k of ['both','clean','edges','extra','matched','missed','scenarios'])
    guard(r.allSteps[k]===sum(Object.values(r.byMagnitudeUv).map(item=>item[k])));
  return {text,report:r};
}

// Slide a signed difference of two adjacent 128-sample means. Keep stronger
// peaks first. The scoring routine receives no injection time or direction.
export function detectSteps(y,x,threshold) {
  guard(y.length===x.length && y.length>=256 && y.length<=15360 && Number.isFinite(threshold) && threshold>=0);
  const residual=new Float64Array(y.length);
  for(let i=0;i<y.length;i++) {
    residual[i]=y[i]-x[i];
    guard(Number.isFinite(residual[i]));
  }
  let delta=0;
  for(let i=0;i<128;i++) delta+=residual[i+128]-residual[i];
  const candidates=[];
  for(let t=128;t<=y.length-128;t++) {
    if(t>128) delta+=residual[t+127]-2*residual[t-1]+residual[t-129];
    if(Math.abs(delta)>128*threshold)candidates.push({t,delta});
  }
  candidates.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)||a.t-b.t);
  const mask=new Uint8Array(y.length),events=[];
  for(const {t,delta:d} of candidates) if(!mask[t]) {
    events.push({sample:t,sign:Math.sign(d)});
    mask.fill(1,t-128,t+129);
  }
  return events.sort((a,b)=>a.sample-b.sample);
}

function evaluate(peaks,others,amplitude,span) {
  const errors=[];
  for(const [index,target] of span.entries()) {
    const sign=Math.sign(amplitude)*(index?-1:1);
    const nearest=Math.min(...peaks.filter(p=>p.sign===sign).map(p=>Math.abs(p.sample-target)));
    if(nearest<=64)errors.push(nearest);
  }
  return {errors,extra:others+peaks.length-errors.length};
}

function summary(rows) {
  const errors=rows.flatMap(x=>x.errors),scenarios=rows.length;
  return {scenarios,edges:2*scenarios,matched:errors.length,missed:2*scenarios-errors.length,
    both:rows.filter(x=>x.errors.length===2).length,clean:rows.filter(x=>!x.extra && x.errors.length===2).length,
    maxErrorSamples:errors.length?Math.max(...errors):null,extra:sum(rows.map(x=>x.extra))};
}

export async function auditWalkingSteps(buffer,{signal,onProgress}={}) {
  signal?.throwIfAborted();
  guard(buffer instanceof ArrayBuffer && buffer.byteLength===WALKING_BYTES);
  const {report:r}=await readSteps();
  const run=await replayWalking(buffer);
  signal?.throwIfAborted();
  guard(run.reproduced);
  const measured=run.channels.map(c=>c.measured);
  const detect=(y,i)=>detectSteps(y,run.channels[i].predicted,r.thresholdUv[i]);
  const baseline=measured.map(detect);
  guard(same(alter(measured,'sham',[0]).map(detect),baseline));
  guard(same(baseline.map(x=>x.length),r.unmodified.perChannel));
  const total=sum(baseline.map(x=>x.length));
  const all=[],primary=[];
  const pause=async()=>{
    await new Promise(resolve=>setTimeout(resolve,0));
    signal?.throwIfAborted();
  };
  for(let i=0;i<4;i++)
    guard(same(detect(measured[i].map(v=>v+100),i),baseline[i]));
  for(const level of [10,25,50,100]) {
    const block=[];
    for(const amplitude of [-level,level]) for(const span of r.intervalSamples) {
      for(let i=0;i<4;i++) {
        const copy=measured[i].slice();
        for(let t=span[0];t<span[1];t++)copy[t]+=amplitude;
        const item=evaluate(detect(copy,i),total-baseline[i].length,amplitude,span);
        block.push(item);
        all.push(item);
        if(amplitude===100 && span===r.intervalSamples[0])primary.push(item);
      }
      onProgress?.(all.length,96);
      await pause();
    }
    match(summary(block),r.byMagnitudeUv[level]);
  }
  match(summary(primary),r.primary);
  match(summary(all),r.allSteps);
  for(const [kind,ref] of Object.entries(r.otherChanges)) {
    const counts=[];
    for(let i=0;i<4;i++) {
      const sets=kind==='swap'?[0,1,2,3].filter(j=>j>i).map(j=>[i,j]):[[i]];
      for(const cols of sets) counts.push(sum(alter(measured,kind,cols).map((y,j)=>detect(y,j).length)));
      await pause();
    }
    match({scenarios:counts.length,flagged:counts.filter(Boolean).length,detections:sum(counts)},ref);
  }
  return {scenarios:all.length,matched:r.allSteps.matched,extra:r.allSteps.extra,baseline:total};
}
