import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { study } from '../web/lib/cross-task-evidence.mjs';
import { balance } from '../web/lib/history-balance-evidence.mjs';
import { runTransfer } from '../web/lib/run-transfer-evidence.mjs';
import { checkRunTransfer } from '../web/lib/run-transfer.mjs';

test('crossed runs reproduce the retained trial totals, provenance and paired differences',()=>{
  assert.equal(checkRunTransfer(runTransfer,study,balance),true);
  const digest=createHash('sha256');
  for(const name of ['run_transfer','history_transfer','history_balance','cross_task','cross_task_stability'])
    digest.update(readFileSync(new URL('../scripts/'+name+'.py',import.meta.url)));
  assert.equal(digest.digest('hex'),runTransfer.scriptSha256);
  const shell=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const asset of ['run-transfer','run-transfer-evidence']) assert.ok(shell.includes('/lib/'+asset+'.mjs'));
  let trials=0;
  for(const t of Object.values(runTransfer.tasks)) for(const group of Object.values(t.targets)) {
    trials+=group.trials;
    const s=group.summary;
    assert.ok(Math.abs(s.interaction.mean-(s.same.change.mean-s.other.change.mean))<1e-12);
    const n=group.rows.flatMap(r=>r.tests).reduce((count,cell)=>count+cell.trials,0);
    assert.equal(n,3*group.trials);
  }
  assert.equal(trials,7494);
  const primary=runTransfer.tasks.bilateral.targets.imagery.summary;
  assert.equal(primary.same.ordinary.toFixed(4),'0.5811');
  assert.equal(primary.other.ordinary.toFixed(4),'0.5827');
  assert.doesNotMatch(JSON.stringify(runTransfer),/S\d{3}R\d{2}|\.edf|"(subject|weights|predictions|sequence|drawIndices)":/);
});

test('reject wrong run alignment, changed cells, sensitive extras and inconsistent arithmetic',()=>{
  for(const change of [
    t=>t.rows.reverse(), t=>t.rows[0].tests.reverse(), t=>t.source='imagery', t=>t.rows[1].trainingTrials--,
    t=>t.rows[0].tests[1].cells[0][0]++, t=>t.rows[0].tests[1].predictions=[],
    t=>t.rows[1].tests[2].ordinary=NaN, t=>t.rows[1].tests[1].change.interval.reverse(),
    t=>t.summary.other.balanced+=.01, t=>t.summary.same.change.mean--,
    t=>t.summary.interaction.mean+=.02, t=>t.summary.ordinary.interval=[-2,1],
    t=>t.trials*=3, t=>t.rows[2].tests[2].run='14'
  ]) {
    const data=structuredClone(runTransfer);
    change(data.tasks.bilateral.targets.imagery);
    assert.throws(()=>checkRunTransfer(data,study,balance));
  }
});
