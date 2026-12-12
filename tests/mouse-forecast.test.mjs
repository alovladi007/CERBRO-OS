import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { report, reportSha256 } from '../web/lib/mouse-model.mjs';
import { forecast, replay } from '../web/lib/mouse-forecast.mjs';

test('model artifact is bound to public manifest and contains both outcomes', () => {
  const digest = x => createHash('sha256').update(x).digest('hex');
  const raw = readFileSync(new URL('../web/lib/mouse-model.mjs',import.meta.url),'utf8');
  assert.equal(digest(raw.split('export const report = ')[1].trim().slice(0,-1)),reportSha256);
  assert.equal(digest(readFileSync(new URL('../scripts/dandi-mouse.lock.json',import.meta.url))),report.manifestSha256);
  assert.equal(report.external.groups,5);
  assert.equal(report.external.grouping,"recording-date");
  assert.equal(report.external.sweeps+report.development.sweeps,905);
  assert.ok(report.external.results.every(x=>x.reductionPct<0));
  assert.ok(report.exploratoryPooled.results.every(x=>x.reductionPct>0));
});
test('JS matches reference Python dot products and preserves constant levels', () => {
  const x = Array.from({length:40},(_,i)=>(i*7)%13-6);
  for(const [variant,expected] of [['original',[-26.132413291160926,-15.730101177457325]],
    ['pooled',[-11.604682685975721,-6.148748216479347]]]) {
    report.leads.forEach((lead,i)=>{
      assert.ok(Math.abs(forecast(x,variant,lead)-expected[i])<1e-10);
      assert.equal(forecast(Array(40).fill(-0.3),variant,lead),-0.3);
      const run = replay(variant,lead,'pulse');
      assert.ok(Number.isFinite(run.rmse) && run.points.length>60);
    });
  }
  assert.throws(()=>forecast(x,'original',1));
  assert.throws(()=>forecast([...x,0],'pooled',5));
  assert.throws(()=>forecast(x.fill(NaN),'pooled',5));
});

import { holdout } from '../web/lib/mouse-holdout.mjs';
test('frozen study links immutable model and selected assets to all scores', () => {
  assert.equal(reportSha256,holdout.modelSha256);
  const bytes = readFileSync(new URL('../scripts/dandi-holdout.lock.json',import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),holdout.manifestSha256);
  assert.equal(JSON.parse(bytes).assets.length, holdout.files+holdout.omittedFiles);
  for (const fit of Object.values(holdout.results)) {
    assert.deepEqual(fit.map(r=>r.leadMs),[0.5,2]);
    for (const r of fit) {
      assert.ok(Math.abs(100*(1-r.nrmse/r.persistenceNrmse)-r.reductionPct)<1e-9);
      assert.ok(r.betterGroups<=holdout.subjects);
    }
  }
});
