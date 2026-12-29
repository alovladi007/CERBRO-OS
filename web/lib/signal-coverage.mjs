// The extension snapshot contains only the public denominators recorded in
// docs/CHB-EXTENSION-STATUS.md. Never import an individual or interim result here.
import { evidence } from './eeg-reliability-evidence.mjs';
import { validateReliability } from './eeg-reliability.mjs';
import { corkContinuity } from './cork-continuity-evidence.mjs';
import { reconcileCorkContinuity } from './cork-continuity.mjs';
import { chbSignalSummary, chbInputPartitions, CHB_SIGNAL_SHA256 } from './chb-signal-evidence.mjs';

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

// Four selectable scopes across three datasets. Only measurements from repeated
// uses of a recording are deducted. We cannot infer overlap in people's identities.
const scopes=['physionet','cork','benchmark','extension'];
export function countInputs(selection=scopes) {
  check(Array.isArray(selection) && selection.length>0 && selection.length<=scopes.length &&
    selection.every(k=>scopes.includes(k)) && selection.length===new Set(selection).size);
  const selected=scopes.filter(k=>selection.includes(k));
  check(selected.length===selection.length);
  const [motor,cork,extensionRow]=reviewedCoverage();
  const [dev,test]=chbInputPartitions();
  check(dev.files===14 && test.files===30 && dev.people===7 && test.people===15 &&
    dev.samples===dev.seconds*8*256 && test.samples===test.seconds*8*256);
  const observed=2121078784, extensionBytes=13704372992;
  check(extensionRow.measurements===observed && test.samples<observed && test.files<extensionRow.count);
  const raw=[
    {id:'physionet',doi:'10.13026/C28G6P',records:motor.count,people:motor.people,values:motor.measurements},
    {id:'cork',doi:'10.5281/zenodo.7477575',records:cork.count,people:cork.people,values:cork.measurements},
    {id:'benchmark',doi:'10.13026/C2K01R',records:dev.files+test.files,people:dev.people+test.people,values:dev.samples+test.samples},
    {id:'extension',doi:'10.13026/C2K01R',records:extensionRow.count,people:extensionRow.people,values:observed}
  ];
  const overlap=selected.includes('benchmark') && selected.includes('extension');
  const rows=raw.filter(r=>selected.includes(r.id)).map(r=>{
    const shared=r.id==='extension' && overlap;
    return {...r,repeatedRecords:shared?test.files:0,repeatedValues:shared?test.samples:0,
      includedRecords:r.records-(shared?test.files:0),includedValues:r.values-(shared?test.samples:0)};
  });
  const sum=field=>rows.reduce((n,r)=>n+r[field],0);
  const chb=rows.filter(r=>r.doi==='10.13026/C2K01R');
  return {
    schema:'cerebro-eeg-input-counts-v1',asOf:'2026-12-29',unit:'channel values before quality exclusions',
    selected,rows,totalPeople:null,valuesBeforeDeduplication:sum('values'),
    repeatedValues:sum('repeatedValues'),includedValues:sum('includedValues'),
    chb:chb.length?{
      includedFiles:chb.reduce((n,r)=>n+r.includedRecords,0),
      includedValues:chb.reduce((n,r)=>n+r.includedValues,0),
      sourceBytes:(selected.includes('extension')?extensionBytes:0)+
        (selected.includes('benchmark')?dev.bytes+(overlap?0:test.bytes):0),
      remainingExtensionFiles:selected.includes('extension')?extensionRow.coverage.missing.files:null,
      extensionComplete:false,extensionEndpoint:null,
      priorReportSha256:CHB_SIGNAL_SHA256,coverageSha256
    }:null
  };
}
