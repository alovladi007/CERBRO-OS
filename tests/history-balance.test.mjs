import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { study, stability } from '../web/lib/cross-task-evidence.mjs';
import { balance } from '../web/lib/history-balance-evidence.mjs';
import { checkBalance, equalHistory, transitionSummary } from '../web/lib/history-balance.mjs';

test('frozen fit matches source, cohort and transition totals',()=>{
  assert.ok(checkBalance(balance,study,stability));
  const code=readFileSync(new URL('../scripts/history_balance.py',import.meta.url));
  assert.equal(createHash('sha256').update(code).digest('hex'),balance.scriptSha256);
  const shell=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const name of ['history-balance','history-balance-evidence'])
    assert.ok(shell.includes('/lib/'+name+'.mjs'));
  assert.doesNotMatch(JSON.stringify(balance),/"(weights|participants|predictions|sequence|spatial|subject)":/);
});

test('transition means exclude first cues and respect class denominators',()=>{
  const [row]=balance.tasks.unilateral.imagery.rows;
  const equal=equalHistory(row);
  assert.equal(row.trials,1918);
  assert.equal(row.balanced.toFixed(4),'0.5847');
  assert.equal(equal.balanced.toFixed(4),'0.5720');
  const repeat=transitionSummary(row,'repeat');
  assert.equal(repeat.classes[0].ordinary,124/216);
  assert.equal(repeat.classes[1].balanced,113/209);
  const altered=structuredClone(row);
  altered.cells.first[0][0]++;
  assert.deepEqual(equalHistory(altered),equal);
  assert.throws(()=>transitionSummary(row,'bad'));
});

test('invalid aggregates cannot be exported as verified',()=>{
  for(const change of [
    a=>a.rows.reverse(), a=>a.rows[0].training.effective++,
    a=>a.rows[2].training.counts.repeat[0]++, a=>a.rows[1].trials++,
    a=>a.rows[0].cells.first[1][1]++, a=>a.rows[1].cells.switch[0][3]--,
    a=>a.rows[0].ordinary+=.001, a=>a.rows[0].balanced=NaN,
    a=>a.rows[0].interval.reverse(), a=>a.held--
  ]) {
    const altered=structuredClone(balance);
    change(altered.tasks.unilateral.imagery);
    assert.throws(()=>checkBalance(altered,study,stability));
  }
});

test('the full replay covers all four paired cohorts and each disjoint run',()=>{
  for(const task of ['unilateral','bilateral']) for(const mode of ['execution','imagery']) {
    const rows=balance.tasks[task][mode].rows;
    assert.equal(rows.length,4);
    assert.equal(rows[0].trials,study.tasks[task].targets[mode].trials);
    assert.equal(rows[0].trials,rows.slice(1).reduce((n,row)=>n+row.trials,0));
    const broken=structuredClone(balance);
    delete broken.tasks[task][mode];
    assert.throws(()=>checkBalance(broken,study,stability));
  }
});
