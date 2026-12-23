import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkRunRefits } from '../web/lib/run-transfer.mjs';
import { runTransfer } from '../web/lib/run-transfer-evidence.mjs';
import { runRefits } from '../web/lib/run-refits-evidence.mjs';
import { stability } from '../web/lib/cross-task-evidence.mjs';

test('both resampled run studies use the reviewed grid, draws and program',()=>{
  assert.equal(checkRunRefits(runRefits,runTransfer),true);
  const hash=createHash('sha256').update(readFileSync(new URL('../scripts/run_refits.py',import.meta.url))).digest('hex');
  for(const [task,data] of Object.entries(runRefits)) {
    assert.equal(data.seed,stability[task].seed);
    assert.equal(data.scriptSha256,hash);
    for(const results of Object.values(data.targets))
      for(const effect of Object.values(results))
        assert.equal(effect.positive+effect.negative+effect.tied,1000);
  }
  const shell=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  assert.ok(shell.includes('/lib/run-refits-evidence.mjs'));
});

test('refit checks reject partial bundles, raw fields, altered links and impossible intervals',()=>{
  for(const mutate of [
    d=>delete d.unilateral, d=>d.bilateral.gridSha256='0'.repeat(64),
    d=>d.bilateral.targets.execution.ordinary.positive++, d=>d.unilateral.targets.imagery.same.draws=[],
    d=>d.bilateral.targets.imagery.other.interval.reverse(),d=>d.unilateral.targets.execution.interaction.interval=[-3,2],
    d=>d.unilateral.targets.imagery.balanced.interval=[.2,.4]
  ]) {
    const altered=structuredClone(runRefits);
    mutate(altered);
    assert.throws(()=>checkRunRefits(altered,runTransfer));
  }
});
