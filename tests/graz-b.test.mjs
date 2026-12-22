import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { calibration as report } from '../web/lib/graz-b-evidence.mjs';
import { checkCalibration, classMix, matchesReport, calibrationCSV, bands, days, plans } from '../web/lib/graz-b.mjs';
import { inventory } from '../web/lib/study-inventory.mjs';

test('calibration has a pinned manifest, aggregate inventory and offline assets',()=>{
  assert.ok(checkCalibration(report));
  const lock=readFileSync(new URL('../scripts/graz-2b.lock.json',import.meta.url));
  assert.equal(createHash('sha256').update(lock).digest('hex'),report.manifestSha256);
  const record=inventory().studies.find(s=>s.route==='graz-b');
  assert.equal(record.counts['EEG channel samples'],70942680);
  const sw=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const name of ['lib/graz-b','lib/graz-b-evidence','app/js/views/graz-b'])
    assert.ok(sw.includes('/'+name+'.mjs'));
  assert.doesNotMatch(JSON.stringify(report), /B0\d[ET]|\.mat|participantId|subjectId|trialId|\/workspace\//);
});

test('fail closed on broken screening, paired cells, splits or scores',()=>{
  for(const mutate of [
    r=>r.totals.samples--, r=>r.screening[2].flagged++, r=>r.training.add80++,
    r=>r.results.post.full.both.all.cells[0][1]++, r=>r.results.post.high.both.add20.score=NaN,
    r=>r.results.post.full.both.all.change+=.001, r=>r.results.post.full.both.all.paired95.reverse(), r=>r.results.post.full.both.all.declined=12
  ]) {
    const r=structuredClone(report);
    mutate(r);
    assert.throws(()=>checkCalibration(r));
    assert.throws(()=>calibrationCSV(r));
    assert.ok(!matchesReport(report,r));
  }
});

test('pooled cue scenarios and equal-person outcomes answer different questions',()=>{
  const a=report.results.post.full.both.all;
  assert.deepEqual(a.cells,[[749,102,42,225],[705,68,84,266]]);
  assert.equal(classMix(a.cells,1).change,60/1118);
  assert.equal(classMix(a.cells,0).change,-16/1123);
  assert.notEqual(classMix(a.cells,.5).change,a.change);
  assert.throws(()=>classMix(a.cells,1.1));
  assert.throws(()=>classMix(a.cells,NaN));
  assert.ok(a.paired95[0]<0 && a.paired95[1]>0);
  assert.equal(a.improved,7);
});

test('summary comparison rejects extra fields and CSV enumerates all published settings',()=>{
  const other=structuredClone(report);
  assert.ok(matchesReport(report,other));
  other.extra=true;
  assert.ok(!matchesReport(report,other));
  const rows=calibrationCSV(report).trim().split('\r\n');
  assert.equal(rows.length,1+2*Object.keys(bands).length*Object.keys(days).length*Object.keys(plans).length);
  assert.ok(rows.every(row=>row.split(',').length===21));
  assert.equal(new Set(rows.slice(1).map(row=>row.split(',').slice(0,4).join(','))).size,144);
});

test('equal-size calibration matches the script, paired differences and trial counts',async()=>{
  const {matched}=await import('../web/lib/graz-b-evidence.mjs');
  const {checkMatched}=await import('../web/lib/graz-b.mjs');
  const source=readFileSync(new URL('../scripts/graz_b_matched.py',import.meta.url));
  assert.equal(createHash('sha256').update(source).digest('hex'),matched.scriptSha256);
  assert.ok(checkMatched(matched,report));
  for(const mutate of [a=>a.training[1]--,a=>a.decisions--,a=>a.results.post.session.change+=.01,
      a=>a.results.pre.size.positiveDraws=251,a=>a.results.post.session.participant95.reverse()]) {
    const a=structuredClone(matched);
    mutate(a);
    assert.throws(()=>checkMatched(a,report));
  }
});
