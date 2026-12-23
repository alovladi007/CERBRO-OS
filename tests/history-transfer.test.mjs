import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {transferReport} from '../web/lib/history-transfer.mjs';
import {historyTransfer} from '../web/lib/history-transfer-evidence.mjs';
import {study,stability} from '../web/lib/cross-task-evidence.mjs';
import {balance} from '../web/lib/history-balance-evidence.mjs';

test('paired draws match the published cohort, sources and original transfer seeds',()=>{
  const report=transferReport(historyTransfer,study,balance);
  const code=readFileSync(new URL('../scripts/history_transfer.py',import.meta.url));
  const hash=createHash('sha256').update(code).digest('hex');
  const shell=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const asset of ['history-transfer','history-transfer-evidence'])
    assert.ok(shell.includes('/lib/'+asset+'.mjs'));
  assert.doesNotMatch(JSON.stringify(report),/"(weights|people|predictions|sequence|spatial|subject|scores)":/);
  for(const [key,arm] of Object.entries(report.tasks)) {
    assert.equal(arm.scriptSha256,hash);
    assert.equal(arm.seed,stability[key].seed);
    assert.equal(arm.testSeed,study.tasks[key].seed);
    for(const [mode,target] of Object.entries(arm.targets)) {
      const {cross,within,interaction}=target;
      assert.ok(Math.abs(interaction.mean-((cross.balanced-within.balanced)-
        study.tasks[key].targets[mode].shift.mean))<1e-12);
      for(const row of [cross,within])
        assert.equal(row.cells.flat().reduce((a,b)=>a+b),study.tasks[key].targets[mode].trials);
    }
  }
});

test('invalid counts, sign summaries, ranges, extra records and source drift block export',()=>{
  for(const mutate of [
    x=>delete x.unilateral,
    x=>x.bilateral.seed--,
    x=>x.unilateral.held++,
    x=>x.bilateral.scriptSha256='0'.repeat(64),
    x=>x.bilateral.targets.imagery.within.cells[1][2]++,
    x=>x.unilateral.targets.execution.cross.cells[0][1]--,
    x=>x.bilateral.targets.imagery.interaction.mean+=.01,
    x=>x.unilateral.targets.execution.interaction.refit.positive--,
    x=>x.bilateral.targets.imagery.cross.balanced=NaN,
    x=>x.bilateral.targets.execution.within.interval.reverse(),
    x=>x.unilateral.targets.execution.cross.refit.interval=[.2,.3],
    x=>x.unilateral.targets.execution.cross.rows=[]
  ]) {
    const data=structuredClone(historyTransfer);
    mutate(data);
    assert.throws(()=>transferReport(data,study,balance));
  }
});
