import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { INPUT_SCHEMA, MAX_EVENT_BYTES, analyzeEvents, reviewEvents, CHB_ANNOTATIONS } from '../web/lib/event-review.mjs';

const file = (edits={}) => ({key:'file_1', person:'heldout_person', seconds:3600,
  coverage:[[0,3600]], events:[[30,50],[100,118]], alarms:[[32,55],[250,260]], ...edits});
const batch = (...rows) => ({schema:INPUT_SCHEMA, protocolSha256:'a'.repeat(64), sourceSha256:'b'.repeat(64),
  development:['trainer'],heldOut:['heldout_person'],recordings:rows.length ? rows : [file()]});
const score = options => analyzeEvents(batch(file(options))).metrics;

test('Event assessment counts misses, unmatched alarms and signed latency with private details separated', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify(batch()));
  const {report,details} = await reviewEvents(bytes);
  const {metrics:m} = report;
  assert.equal(m.matched,1);
  assert.equal(m.missed,1);
  assert.equal(m.precision,0.5);
  assert.equal(m.sensitivity,0.5);
  assert.equal(m.falseAlarmsPerHour,1);
  assert.deepEqual(m.latencySeconds,{min:2,max:2,median:2,early:0});
  assert.equal(report.inputSha256,createHash('sha256').update(bytes).digest('hex'));
  assert.doesNotMatch(JSON.stringify(report),/file_1|heldout_person|trainer|interval":|\[32,55\]/);
  assert.deepEqual(details[0].events[0],{interval:[30,50],alarm:0,latency:2});
  assert.equal(details[0].events[1].alarm,null);
  await assert.rejects(reviewEvents(new Uint8Array(MAX_EVENT_BYTES+1)));
  await assert.rejects(reviewEvents(new Uint8Array([255,254])));
});

test('Early alarms, one-to-one matching, sorted input and half-open boundaries', () => {
  const m = score({events:[[100,118],[30,50]],alarms:[[20,115],[23,35],[50,100]]});
  assert.equal(m.matched,2); // Earliest onset first would miss the second reference.
  assert.equal(m.falseAlarms,1);
  assert.deepEqual(m.latencySeconds,{min:-80,max:-7,median:-43.5,early:2});
  assert.equal(score({alarms:[[30,110]]}).matched,1);
  assert.equal(score({alarms:[[0,30],[50,100],[118,119]]}).matched,0);
  assert.equal(score({alarms:[[30,45],[30,45]]}).falseAlarms,1);
  assert.equal(score({alarms:[[30.000001,50]]}).latencySeconds.median,0.000001);
});

test('Coverage gaps, event-free hours, macro sensitivity and zero denominators', () => {
  const input = batch(file({alarms:[], coverage:[[100,500],[0,100]]}),
    file({key:'file_2', person:'second',coverage:[[0,300],[700,3500]],events:[[10,30]],alarms:[[10,30],[900,1100]]}),
    file({key:'file_3', person:'third',coverage:[],events:[],alarms:[]}));
  input.heldOut.push('second','third');
  const {metrics:m} = analyzeEvents(input);
  assert.equal(m.monitoredSeconds,3600);
  assert.equal(m.missingSeconds,7200);
  assert.equal(m.recordingsWithoutCoverage,1);
  assert.equal(m.peopleWithCoverage,2);
  assert.equal(m.falseAlarmsPerHour,1);
  assert.equal(m.sensitivity,1/3);
  assert.equal(m.meanParticipantSensitivity,0.5);
  const blank = score({events:[],alarms:[]});
  assert.equal(blank.latencySeconds.median,null);
  assert.equal(blank.precision,null);
  assert.equal(blank.sensitivity,null);
  assert.equal(blank.meanParticipantSensitivity,null);
  assert.equal(blank.falseAlarmsPerHour,0);
  assert.equal(score({events:[]}).falseAlarmsPerHour,2);
});

test('Reject group leakage and malformed data before scoring', () => {
  for (const edit of [
    x=>x.development.push('HeldOut_person'), x=>x.development=[], x=>x.development.push('trainer'),
    x=>x.heldOut.push('missing'), x=>x.recordings[0].person='trainer', x=>x.recordings.push(file()),
    x=>x.development=['chb03'], x=>x.subjectName='personal', x=>x.protocolSha256='bad',
    x=>x.recordings[0].extra=true, x=>x.recordings[0].key='../input',
  ]) {
    const input=batch(); edit(input);
    assert.throws(()=>analyzeEvents(input));
  }
  for (const invalid of [{seconds:0},{seconds:Infinity},{coverage:[]},{coverage:[[0,45],[60,3600]]},
    {coverage:[[0,300],[299,3600]]},{events:[[20,50],[40,55]]},{events:[[20,20]]},
    {alarms:[[120,3601]]},{alarms:[['3',8]]},{events:[[1.0000001,3]]},
    {events:[],alarms:[],coverage:[]},{alarms:Array(50001).fill([0,1])}]) {
    assert.throws(()=>score(invalid));
  }
});

test('Check the interval sweep against exhaustive assignments on small designs', () => {
  const refs=[[0,3],[3,5],[7,9]];
  const pool=[[0,2],[1,4],[3,5],[5,7],[6,8],[0,9],[3,8],[4,6]];
  function maximum(index,alarms) {
    if (index===refs.length) return 0;
    let best = maximum(index+1,alarms);
    for (const [i,[a,b]] of alarms.entries()) if (a<refs[index][1] && b>refs[index][0])
      best=Math.max(best,1+maximum(index+1,alarms.filter((_,j)=>i!==j)));
    return best;
  }
  for (const a of pool) for (const b of pool) for (const c of pool) {
    const alarms=[a,b,c];
    assert.equal(score({events:refs,alarms}).matched,maximum(0,alarms));
  }
});

test('CHB-MIT public summary counts stay separate from model output', () => {
  const r=CHB_ANNOTATIONS;
  assert.equal(r.listedRecordings,r.timedRecordings+r.untimed+r.unsummarized);
  assert.equal(r.events,198);
  assert.equal(r.timedEvents,182);
  assert.equal(r.timedSeconds,3461900);
  assert.equal(r.positiveListDisagreements,2);
  assert.equal(r.timedPeople,22);
  assert.doesNotMatch(JSON.stringify(r), /chb\d+|\.edf|sensitivity|falseAlarms/);
});
