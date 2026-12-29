import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {readCHBEnrichment, reconcileEnrichment, ENRICHMENT_SHA256} from '../web/lib/chb-enrichment.mjs';
import {readCHBSignalEvidence} from '../web/lib/chb-signal-evidence.mjs';

const file=readFileSync(new URL('../docs/CHB-ENRICHMENT-RESULTS.json',import.meta.url),'utf8');
const hash=x=>createHash('sha256').update(x).digest('hex');

test('exact published bytes, both studies and original selection pins agree',async ()=>{
  const data=await readCHBEnrichment(), signal=await readCHBSignalEvidence(), r=data.report;
  assert.equal(data.text,file);
  assert.equal(data.sha256,hash(file));
  assert.equal(data.sha256,ENRICHMENT_SHA256);
  assert.deepEqual(r,JSON.parse(file));
  assert.deepEqual(data.evaluation,signal.report.evaluation);
  assert.equal(r.signalAggregateSha256,signal.sha256);
  for (const [name,path] of [['protocolSha256','docs/CHB-ENRICHMENT-PLAN.md'],
    ['selectorSha256','scripts/chb_signal_source.py'],['scriptSha256','scripts/chb_enrichment.py']]) {
    assert.equal(r[name],hash(readFileSync(new URL('../'+path,import.meta.url))));
  }
  assert.throws(()=>{r.designs.observed.events=18;},TypeError);
  assert.doesNotMatch(data.text,/chb\d\d|\.edf|latencies|personId|heldOut|\.seizures/);
});

test('compares only registered changes and separates exact event totals from participant uncertainty',async ()=>{
  const data=await readCHBEnrichment(), d=data.report.designs;
  for (const [key,from,to] of [
    ['eventPairing','uniformPairs','balancedPairs'],['fileAllocation','eligible','uniformPairs'],
    ['netDifference','eligible','observed'],['firstInList','balancedPairs','observed'],
  ]) {
    const view=data.compare(key);
    assert.equal(view.from,from);
    assert.equal(view.to,to);
    assert.ok(Math.abs(view.estimate-(d[to].eventsPerHour-d[from].eventsPerHour))<1e-12);
    assert.deepEqual(view.mixInterval95,data.report.contrast[key].mixInterval95);
  }
  for (const key of ['constructor','__proto__','newContrast','rateRatio']) assert.throws(()=>data.compare(key));
  assert.equal(d.uniformPairs.eventCountDesign.probabilityAtLeastObserved,0.031474395802062766);
  assert.equal(d.balancedPairs.eventCountDesign.probabilityAtLeastObserved,2/3);
  assert.deepEqual(d.uniformPairs.eventCountDesign.interval95,[3,17]);
  assert.equal(d.eligible.events,128);
  assert.equal(d.observed.events,17);
});

test('target calculation is integer arithmetic on unknown outcomes and cannot alter the study',async ()=>{
  const evidence=await readCHBEnrichment();
  assert.deepEqual(evidence.minimumMatches(90),{minimumTotal:116,needed:112,cap:111,status:'excluded'});
  assert.deepEqual(evidence.minimumMatches(89),{minimumTotal:114,needed:110,cap:111,status:'unknown'});
  assert.equal(evidence.minimumMatches(3).status,'covered');
  assert.equal(evidence.minimumMatches(4).status,'unknown');
  for (let p=0;p<=100;p++) {
    const {minimumTotal,needed,status}=evidence.minimumMatches(p);
    assert.ok(minimumTotal/128>=p/100 && (minimumTotal-1)/128<p/100);
    assert.equal(needed,Math.max(0,minimumTotal-4));
    assert.equal(status==='excluded',p/100>115/128);
  }
  for (const x of [NaN,Infinity,'90',true,null,101,-1,50.5]) assert.throws(()=>evidence.minimumMatches(x));
  assert.equal(evidence.text,file);
  assert.deepEqual(evidence.report,JSON.parse(file));
});

test('fails closed on corrupted files, temporal denominator changes or inconsistent bounds',async ()=>{
  for (const value of [file.trim(),file.replace('473','474'),file.replace('Guttag','Guttax'),null,{}]) {
    await assert.rejects(readCHBEnrichment(value),/verified/);
  }
  const original=(await readCHBSignalEvidence()).report;
  for (const edit of [
    r=>r.people--, r=>r.participantResampling.seed++, r=>r.missing.seconds+=60,
    r=>r.observedFractions.files=.1, r=>r.designs.observed.seconds++,r=>r.designs.uniformPairs.positiveFiles=31,
    r=>r.designs.balancedPairs.eventCountDesign.interval95.reverse(),
    r=>r.designs.uniformPairs.eventCountDesign.probabilityAtLeastObserved=2,
    r=>r.contrast.netDifference.estimate++,r=>r.contrast.firstInList.mixInterval95.reverse(),
    r=>r.contrast.rateRatio.estimate++,r=>r.designs.eligible.eventsPerHour=0,
    r=>r.performanceOuterBounds.additionalMatchCap++,r=>r.performanceOuterBounds.additionalAlarmCap=0,
    r=>r.performanceOuterBounds.precision[0]=0,r=>r.performanceOuterBounds.falseAlarmsPerHour[1]=1,
  ]) {
    const r=JSON.parse(file);
    edit(r);
    assert.throws(()=>reconcileEnrichment(r,original),/verified/);
  }
});
