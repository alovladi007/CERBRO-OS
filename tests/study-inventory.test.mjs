import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkInventory, compareAudit, inventory, replaySummary, recoverySummary, checkEncoderFolds } from '../web/lib/study-inventory.mjs';

test('count each study once and keep animal, person and observation units separate', () => {
  assert.ok(checkInventory());
  const report = inventory();
  assert.equal(report.studies.length,12);
  assert.equal(new Set(report.studies.map(s => s.title)).size,12);
  assert.deepEqual(report.mouseTotals,{ samples:82447308, windows:15844243, sweeps:2327 });
  for (const row of report.studies)
    assert.ok(Object.values(row.counts).every(x => Number.isSafeInteger(x) && x > 0));
  const physio = report.studies.filter(s=>s.title.startsWith('PhysioNet'));
  assert.equal(physio.reduce((a,b)=>a+b.counts.recordings,0),1526);
  assert.equal(physio.find(s=>s.route==='cross-task').counts.recordings,981);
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

test('training replay counts pairs and rejects drift, impossible totals and unreviewed fields', () => {
  const r = inventory().encoderReplay;
  const view = replaySummary(r);
  assert.equal(view.total, r.verified.pre + r.verified.post);
  assert.equal(view.pairs, r.pairedByFold.reduce((x,y) => x+y,0));
  assert.equal(view.engine, 'NumPy');
  const cpu = replaySummary(inventory().cpuReplay);
  assert.equal(cpu.engine, 'PyTorch');
  assert.deepEqual({ ...cpu, engine:view.engine, error:view.error }, view);
  const full = { ...r, schema:'cerbro-validation-replay-v1', tolerance:1e-12, complete:true,
    maxAbsoluteError:1e-15, pairedByFold:[10,10,10,10,10], verified:{ pre:50, post:50 } };
  assert.equal(replaySummary(full).remaining,0);
  for (const invalid of [{ complete:false }, { protocol:'x' }, { trainingSha256:'x' },
    { tolerance:1 }, { maxAbsoluteError:1e-9 }, { maxAbsoluteError:null }, { schema:'__proto__' },
    { pairedByFold:[10,10,10,9,10] }, { pairedByFold:[11,9,10,10,10] },
    { verified:{ pre:51, post:49 } }, { verified:{ pre:50, post:'50' } }, { extra:[] }])
    assert.throws(() => replaySummary({ ...full, ...invalid }));
});

test('epoch reports never turn partial fits into completed pairs', () => {
  const { protocol } = inventory().encoderReplay;
  const completed = { schema:'cerbro-fit-audit-v1', protocol, complete:false, expected:100,
    verified:{pre:41,post:40}, pairedByFold:[10,10,7,3,10] };
  const r = {schema:'cerbro-recovery-v1', completed, savedEpochs:35, partialFits:2,
    remainingEpochs:725, absentFits:17};
  const view = recoverySummary(r);
  assert.deepEqual([view.total, view.pairs, view.remaining, view.remainingEpochs], [81,40,19,725]);
  assert.throws(() => replaySummary(r));
  for (const invalid of [{ savedEpochs:1, remainingEpochs:759 }, { savedEpochs:81, remainingEpochs:679 },
    { remainingEpochs:724 }, { partialFits:3 }, { absentFits:16 }, { extra:1 },
    { completed:{...completed,complete:true} }, { completed:{...completed,protocol:'wrong'} },
    { completed:{...completed, schema:'cerbro-validation-replay-v1'} }, { savedEpochs:'35' }])
    assert.throws(() => recoverySummary({...r,...invalid}));
});

test('fold coverage must agree with both independent replays and account for all training trials', () => {
  const { encoderFolds:folds, encoderReplay:a, cpuReplay:b } = inventory();
  assert.ok(checkEncoderFolds(folds,a,b));
  for (const key of ['fold','pairs','pre','post','validationLeft','validationRight','batchesPerEpoch','trainingTrials']) {
    const bad = structuredClone(folds);
    bad.rows[0][key]--;
    assert.equal(checkEncoderFolds(bad,a,b),false);
  }
  assert.equal(checkEncoderFolds(folds,a,a),false);
  assert.equal(checkEncoderFolds({...folds,trainingSha256:'x'},a,b),false);
});
