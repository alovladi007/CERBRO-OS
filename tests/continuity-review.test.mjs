import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeContinuity, reviewContinuity, MAX_CONTINUITY_BYTES, CONTINUITY_INPUT } from '../web/lib/continuity-review.mjs';

const usual=[[5,'low'],[null,'missing'],[12,'above'],[10,'above']];
function fixture(windows=usual, n=5) {
  return {schema:CONTINUITY_INPUT,thresholdUv:10,windowSeconds:2,
    sourceSha256:'a'.repeat(64),protocolSha256:'b'.repeat(64),annotationSha256:'c'.repeat(64),
    blindedIndependentReview:true,development:[{person:'dev',site:'training'}],
    recordings:Array.from({length:n},(_,i)=>({key:'record'+i,person:'subject'+i,site:'heldout',
      expectedWindows:windows.length,windows:structuredClone(windows)}))};
}
const encode=data=>new TextEncoder().encode(JSON.stringify(data));
const score=windows=>analyzeContinuity(fixture(windows)).sites[0];

test('Strict threshold, observed denominator, gap limits and aggregate privacy',()=>{
  const report=reviewContinuity(encode(fixture()));
  const s=report.sites[0];
  assert.equal(s.people,5);
  assert.equal(s.coverage,.75);
  assert.equal(s.plannedSeconds,40);
  assert.equal(s.observedSeconds,30);
  assert.equal(s.burden.lowFraction,1/3);
  assert.deepEqual(s.burden.allWindowBounds,[.25,.5]);
  assert.equal(s.availability.errorFraction,0);
  assert.equal(s.agreement.meanPersonAbsoluteDifference,0);
  assert.equal(s.agreement.bothAbove,10);
  assert.equal(s.agreement.continuity.measuredFraction,null);
  assert.doesNotMatch(JSON.stringify(report),/subject0|record0|heldout|training|expectedWindows/);
});

test('Signal disagreement and missingness have separate denominators',()=>{
  const s=score([[2,'low'],[3,'above'],[10,'low'],[null,'low'],['artifact','missing'],
    [100,'missing'],[8,null],[null,null],[4,'low'],[9,'low']]);
  assert.equal(s.observedRuns,15);
  assert.equal(s.unavailableRuns,10);
  assert.equal(s.observedEdges,20);
  assert.equal(s.observedWindows,35);
  assert.equal(s.rejectedWindows,5);
  assert.equal(s.acquisitionGaps,10);
  assert.equal(s.meanUnavailableRunSeconds,3);
  assert.equal(s.burden.lowWindows,25);
  assert.equal(s.burden.lowRuns,15);
  assert.deepEqual(s.burden.allWindowBounds,[.5,.8]);
  assert.equal(s.availability.reviewed,40);
  assert.equal(s.availability.unrated,10);
  assert.equal(s.availability.agreedMissing,5);
  assert.equal(s.availability.errorFraction,.25);
  assert.equal(s.agreement.windows,25);
  assert.equal(s.agreement.lowWithNoMeasurement,5);
  assert.equal(s.agreement.disagreement,.4);
  assert.equal(s.agreement.missedLowFraction,.25);
  assert.equal(s.agreement.falseLowFraction,1);
  assert.equal(s.agreement.signedDifference,0);
  assert.equal(s.agreement.continuity.pairedEdges,15);
  assert.equal(s.agreement.continuity.measuredFraction,2/3);
  assert.equal(s.agreement.continuity.referenceFraction,.5);
});

test('File and unrated boundaries break paired transitions, even within one person',()=>{
  const data=fixture([[0,'low'],[1,null],[2,'low']]);
  data.recordings.push(...data.recordings.map(r=>({...r,key:r.key+'again'})));
  const s=analyzeContinuity(data).sites[0];
  assert.equal(s.recordings,10);
  assert.equal(s.people,5);
  assert.equal(s.burden.lowRuns,10);
  assert.equal(s.possibleEdges,20);
  assert.equal(s.agreement.continuity,null);
  assert.equal(s.burden.meanLowRunSeconds,6);
});

test('Participant mean absolute difference does not upweight longer recordings',()=>{
  const data=fixture([[1,'low']]);
  data.recordings[4].windows=Array.from({length:100},()=>[11,'low']);
  data.recordings[4].expectedWindows=100;
  const s=analyzeContinuity(data).sites[0];
  assert.equal(s.agreement.meanPersonAbsoluteDifference,.2);
  assert.equal(s.agreement.signedDifference,-100/104);
  assert.equal(s.agreement.referenceFraction,1);
  assert.equal(s.agreement.falseLowFraction,null);
});

test('Withhold sparse sites and unavailable subanalyses independently',()=>{
  const data=fixture();
  data.recordings.push({...data.recordings[0],person:'another',site:'other',key:'suppressed'});
  const result=analyzeContinuity(data);
  assert.equal(result.sites.length,1);
  assert.equal(result.sitesWithheld,true);
  assert.equal(analyzeContinuity(fixture(usual,4)).sites.length,0);
  assert.equal(score([[null,'low']]).burden,null);
  assert.equal(score([['artifact','above']]).availability.errorFraction,1);
  assert.equal(score([[2,null]]).availability,null);
  assert.equal(score([[2,null]]).agreement,null);
  const x=fixture();
  x.recordings[0].windows=x.recordings[0].windows.map(([v])=>[v,null]);
  assert.equal(analyzeContinuity(x).sites[0].agreement,null);
  const extra=fixture([[0,'low'],[0,'low']]).recordings.map(r=>({...r,site:'second',key:'x'+r.key,person:'x'+r.person}));
  data.recordings.push(...extra);
  const sites=analyzeContinuity(data).sites;
  assert.equal(sites.length,2);
  assert.equal(sites[1].coverage,1);
  assert.equal(sites[0].coverage,.75);
  assert.equal(sites[1].agreement.continuity.referenceFraction,1);
});

test('Independent blinding, site holdout, exposure and window count checks fail closed',()=>{
  for (const change of [
    d=>d.blindedIndependentReview=false,d=>d.protocolSha256='missing',d=>d.annotationSha256=d.sourceSha256,
    d=>d.development[0].person='Subject1',d=>d.development[0].site='HeldOut',d=>d.recordings[0].site='unknown',
    d=>d.recordings.push({...d.recordings[1],key:'new',site:'elsewhere'}),d=>d.recordings.push(d.recordings[0]),
    d=>d.recordings[0].expectedWindows--,d=>d.recordings[0].patientName='unwanted',
    d=>d.windowSeconds=.0001,d=>d.thresholdUv=0,d=>d.thresholdUv='10',d=>d.development=[],
    d=>d.recordings[0].windows[0]=[1],d=>d.recordings[0].windows[0]=[true,'above'],
    d=>d.recordings[0].windows[0]=[-1,'low'],d=>d.recordings[0].windows[0]=[10,'other'],
    d=>d.recordings[0].windows[0]=[Infinity,'above'],d=>d.recordings[0].windows[0]=['unknown','missing'],
  ]) {
    const input=fixture(); change(input); assert.throws(()=>analyzeContinuity(input));
  }
  assert.throws(()=>reviewContinuity(new Uint8Array([254,255])));
  assert.throws(()=>reviewContinuity(new Uint8Array(MAX_CONTINUITY_BYTES+1)));
});

test('Accounting identities hold across all combinations of two measurement and rating states',()=>{
  const states=[0,10,null,'artifact'].flatMap(v=>['low','above','missing',null].map(a=>[v,a]));
  for (const first of states) for (const second of states) {
    const s=score([first,second]);
    assert.equal(s.observedWindows+s.rejectedWindows+s.acquisitionGaps,s.windows);
    assert.equal(s.observedRuns+s.observedEdges,s.observedWindows);
    if (s.availability) assert.equal(s.availability.reviewed+s.availability.unrated,s.windows);
    const a=s.agreement;
    if (a) {
      assert.equal(a.bothLow+a.bothAbove+a.falseLow+a.missedLow,a.windows);
      assert.equal(a.windows,s.availability.reviewed-s.availability.referenceMissing-s.availability.markedMissingDespiteReference);
    }
  }
});
