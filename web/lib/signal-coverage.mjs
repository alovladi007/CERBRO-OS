// The extension snapshot contains only the public denominators recorded in
// docs/CHB-EXTENSION-STATUS.md. Never import an individual or interim result here.
import { evidence } from './eeg-reliability-evidence.mjs';
import { validateReliability } from './eeg-reliability.mjs';
import { corkContinuity } from './cork-continuity-evidence.mjs';
import { reconcileCorkContinuity } from './cork-continuity.mjs';
import { chbSignalSummary } from './chb-signal-evidence.mjs';

export const coverageSha256 = '7d0ffef9f4e5db3bd43d990cc8662321b34f311a4ab550aa02c415ae211e1863';
export const extension = {
  complete:false,
  frame:{events:128,files:473,negativeFiles:381,people:15,positiveFiles:92,summarySeconds:2083599},
  missing:{events:14,files:260,negativeFiles:256,people:15,positiveFiles:4,summarySeconds:1047916},
  status:'Unverified records remain. Retain private evidence.',
  verified:{events:114,files:213,negativeFiles:125,people:15,positiveFiles:88,summarySeconds:1035683}
};
const fixed = JSON.stringify(extension);
const check = ok => { if (!ok) throw Error('Inconsistent measurement coverage.'); };
export function reviewedCoverage(chb=extension, motor=evidence, newborn=corkContinuity) {
  check(JSON.stringify(chb)===fixed && !chb.complete);
  validateReliability(motor);
  reconcileCorkContinuity(newborn);
  const m=motor.totals, c=newborn.coverage, prior=chbSignalSummary();
  const {frame,verified:v,missing}=chb;
  for(const key of ['events','files','negativeFiles','positiveFiles','summarySeconds'])
    check(frame[key]===v[key]+missing[key]);
  for(const row of [frame,v,missing]) check(row.files===row.negativeFiles+row.positiveFiles && row.people===15);
  check(prior.files===44 && prior.people===v.people && m.participants===109 && m.files===1526);
  const studies = [
    {id:'physionet',name:'EEG motor movement and imagery',route:'signal-audit',people:m.participants,
      unit:'recordings',count:m.files,channels:64,measurements:m.samples,
      spans:[{hz:128,seconds:m.hz128Seconds},{hz:160,seconds:m.hz160Seconds}],
      note:'All 1,526 source recordings. The movement, imagery and baseline studies reuse these measurements.'},
    {id:'cork',name:'Cork neonatal EEG',route:'cork-continuity',people:c.all.people,
      unit:'one-hour excerpts',count:c.all.hours,channels:c.selectedInputs,measurements:c.inputMeasurements,
      spans:[200,256].map(hz=>({hz,seconds:c.rates[hz].hours*3600})),
      note:'Eight selected inputs before quality exclusions. The six bipolar signals reuse the same channel values.'},
    {id:'chb',name:'CHB-MIT monitoring extension',route:'event-review',people:v.people,
      unit:'recordings verified',count:v.files,channels:8,measurements:2121078784,
      spans:[{hz:256,seconds:1035683}],coverageSha256,asOf:'2026-12-29',coverage:JSON.parse(fixed),
      note:'The extension includes 30 recordings from the earlier evaluation. The other 14 development recordings are excluded. All 15 people have missing files. Sensitivity and alarm rates remain withheld.'}
  ];
  for(const s of studies) {
    check(s.spans.every(v=>Number.isSafeInteger(v.hz) && Number.isSafeInteger(v.seconds) && v.hz>0 && v.seconds>0));
    const sum=s.spans.reduce((a,v)=>a+v.hz*v.seconds,0);
    check(sum*s.channels===s.measurements);
  }
  check(studies[0].measurements===1780056064 && studies[1].measurements===1091174400 &&
    studies[2].spans[0].seconds===v.summarySeconds);
  return studies;
}
