import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkInventory, compareAudit, inventory } from '../web/lib/study-inventory.mjs';

test('count each study once and keep animal, person and observation units separate', () => {
  assert.ok(checkInventory());
  const report = inventory();
  assert.equal(report.studies.length,10);
  assert.equal(new Set(report.studies.map(s => s.title)).size,10);
  assert.deepEqual(report.mouseTotals,{ samples:82447308, windows:15844243, sweeps:2327 });
  for (const row of report.studies)
    assert.ok(Object.values(row.counts).every(x => Number.isSafeInteger(x) && x > 0));
  const human = report.studies.filter(s => s.check);
  assert.equal(human.length,5);
  assert.equal(human.find(s => s.check === 'bnci').counts.recordings,18);
  assert.equal(human.find(s => s.check === 'sleep').route,'sleep-validation');
  assert.equal(human.find(s => s.check === 'sleep').counts['feature values'],14720976);
  assert.equal(human.find(s => s.check === 'cho').counts['channel values'],527851520);
  assert.equal(report.audit.studies.cho.channelValues,report.audit.studies.cho.beforeScreening * 3584 * 14);
  const shell = readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for (const f of ['lib/study-inventory','lib/input-checks','app/js/views/study-inventory'])
    assert.ok(shell.includes('/'+f+'.mjs'));
});

test('raw EDF and lossless inputs match the same original bytes, fields and pins', () => {
  const local = structuredClone(inventory().audit);
  local.studies.phys.restored = 0;
  assert.ok(Object.values(compareAudit(local)).every(v => v === 'Match'));
  local.studies.phys.restored = 328;
  local.studies.cho.manifestSha256 = 'a'.repeat(64);
  local.studies.sleep.stages.W--;
  local.studies.bnci.unexpected = 'any';
  assert.deepEqual(compareAudit(local),{phys:'Different',cho:'Different',sleep:'Different',bnci:'Different',connect:'Match'});
  assert.ok(checkInventory());
});

test('omitted, partial and failed audits stay distinct and untrusted values never become output', () => {
  const local = structuredClone(inventory().audit);
  local.complete = false;
  delete local.studies.sleep;
  local.studies.phys = {status:'failed'};
  Object.assign(local.studies.connect,{status:'partial',archives:2,complete:false});
  assert.deepEqual(compareAudit(local),{phys:'Failed',cho:'Match',sleep:'Omitted',bnci:'Match',connect:'Partial'});
  local.complete = true;
  assert.throws(() => compareAudit(local));
  for (const studies of [[],null,{}, {bad:{}}, JSON.parse('{"__proto__":{}}')])
    assert.throws(() => compareAudit({...local,studies}));
  assert.throws(() => compareAudit({...local,schema:'wrong'}));
});
