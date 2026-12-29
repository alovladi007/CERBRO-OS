import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readCHBSignalEvidence, reconcileCHBSignal, CHB_SIGNAL_SHA256} from '../web/lib/chb-signal-evidence.mjs';
import {CHB_ANNOTATIONS} from '../web/lib/event-review.mjs';

const file = readFileSync(new URL('../docs/CHB-SIGNAL-RESULTS.json',import.meta.url),'utf8');
const digest = text => createHash('sha256').update(text).digest('hex');

test('the offline aggregate and its export match the frozen study bytes exactly',async () => {
  const result = await readCHBSignalEvidence();
  assert.equal(result.text,file);
  assert.equal(result.sha256,digest(file));
  assert.equal(CHB_SIGNAL_SHA256,result.sha256);
  const r = result.report;
  assert.deepEqual(r,JSON.parse(file));
  assert.equal(r.manifestSha256,CHB_ANNOTATIONS.manifestSha256);
  assert.equal(r.protocolSha256,digest(readFileSync(new URL('../docs/CHB-SIGNAL-PLAN.md',import.meta.url))));
  assert.equal(r.coverage.samples,491288576);
  assert.equal(r.evaluation.people,15);
  assert.equal(r.evaluation.matched,4);
  assert.equal(r.evaluation.missed,13);
  assert.equal(r.evaluation.alarms,33);
  assert.equal(r.evaluation.falseAlarms,29);
  assert.equal(r.development.positiveOnly.matched,0);
  assert.equal(r.development.positiveOnly.missed,7);
  assert.deepEqual(r.evaluation.latencySeconds,{min:8,max:15,median:11,early:0});
  assert.equal(r.evaluation.background.seconds,79237);
  assert.equal(r.evaluation.exposure.readySeconds,151590);
  assert.equal(r.evaluation.exposure.seconds,154675);
  assert.equal(r.evaluation.falseAlarmsPerHour,29*3600/154675);
  assert.doesNotMatch(file,/\.edf|chb\d\d|"person"|"latencies"|"recordings"/);
});

test('corrupted, reordered or reserialized data cannot be exported as this release',async () => {
  for (const data of [file.slice(0,-1),file.replace('Guttag','Guttax'),file.replace('491288576','491288577'),
    JSON.stringify(JSON.parse(file)),null,{}]) {
    await assert.rejects(readCHBSignalEvidence(data),/verification failed/);
  }
});

test('arithmetic checks reject inconsistent exposure, scoring, uncertainty or provenance',() => {
  for (const edit of [
    r=>r.coverage.samples++, r=>r.coverage.bytes++, r=>r.coverage.qualityFraction=1,
    r=>r.coverage.markerDifferences++, r=>r.development.exposure.warmupSeconds--,
    r=>r.development.positiveOnly.falseAlarms--, r=>r.evaluation.exposure.readySeconds--,
    r=>r.evaluation.exposure.unreadyAfterWarmup++, r=>r.evaluation.alarms--,
    r=>r.evaluation.missed++, r=>r.evaluation.background.seconds+=60,
    r=>r.evaluation.falseAlarmsPerHour=29*3600/151590, r=>r.evaluation.latencySeconds.early=1,
    r=>r.evaluation.uncertainty.seed++, r=>r.evaluation.uncertainty.sensitivity.reverse(),
    r=>r.evaluation.uncertainty.meanParticipantSensitivity[0]=-0.1, r=>r.threshold=NaN,
    r=>r.checks.evaluationChecks--, r=>r.checks.independentEventChecks--, r=>r.protocolCommit='',
  ]) {
    const r=JSON.parse(file);
    edit(r);
    assert.throws(()=>reconcileCHBSignal(r),/verification failed/);
  }
});

test('research limits use unrounded points, inclusive bounds and fixed intervals only', async () => {
  const result = await readCHBSignalEvidence();
  const e = result.report.evaluation;
  assert.deepEqual(result.compare(70,.5),{
    sensitivity:{meets:false,interval:'misses'},falseAlarmsPerHour:{meets:false,interval:'crosses'}});
  assert.deepEqual(result.compare(10,2),{
    sensitivity:{meets:true,interval:'crosses'},falseAlarmsPerHour:{meets:true,interval:'meets'}});
  assert.deepEqual(result.compare(0,0),{
    sensitivity:{meets:true,interval:'meets'},falseAlarmsPerHour:{meets:false,interval:'misses'}});
  assert.deepEqual(result.compare(e.sensitivity*100,e.falseAlarmsPerHour),{
    sensitivity:{meets:true,interval:'crosses'},falseAlarmsPerHour:{meets:true,interval:'crosses'}});
  assert.deepEqual(result.compare(23.53,.675),{
    sensitivity:{meets:false,interval:'crosses'},falseAlarmsPerHour:{meets:true,interval:'crosses'}});
  for (const input of [[-1,2],[101,0],[10,-1],[NaN,0],[0,Infinity],[null,0],[0,'1']]) {
    assert.throws(()=>result.compare(...input),/Enter a sensitivity/);
  }
  assert.throws(()=>{ e.matched=17; },TypeError);
  assert.throws(()=>{ e.uncertainty.sensitivity.reverse(); },TypeError);
  assert.equal(result.text,file);
  assert.deepEqual(result.report,JSON.parse(file));
});
