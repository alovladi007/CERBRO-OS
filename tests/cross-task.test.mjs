import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { study, stability } from '../web/lib/cross-task-evidence.mjs';
import { checkStudy, reweight, sameReport } from '../web/lib/cross-task.mjs';
import { evidence } from '../web/lib/motor-imagery-evidence.mjs';

test('provenance binds both reports to the pinned measurements and calculations',()=>{
  assert.ok(checkStudy(study,stability));
  assert.equal(study.indexSha256,evidence.indexSha256);
  const hash=files=>{
    const digest=createHash('sha256');
    for(const file of files) digest.update(readFileSync(new URL('../scripts/'+file,import.meta.url)));
    return digest.digest('hex');
  };
  assert.equal(study.scriptSha256,hash(['cross_task.py']));
  assert.equal(study.reductionSha256,hash(['motor_release.py','eeg_transfer.py','physionet_imagery.py','physionet_baseline.py']));
  for(const report of Object.values(stability))
    assert.equal(report.scriptSha256,hash(['cross_task_stability.py']));
  const shell=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const asset of ['lib/cross-task','lib/cross-task-evidence','app/js/views/cross-task'])
    assert.ok(shell.includes('/'+asset+'.mjs'));
});

test('inconsistent cohorts, counts, matched errors and refits disable the report',()=>{
  for(const corrupt of [
    s=>s.totals.samples--,
    s=>s.tasks.unilateral.audits.imagery.unpairedTrials++,
    s=>s.tasks.bilateral.targets.execution.shift.cells[1][0]++,
    s=>s.tasks.unilateral.targets.imagery.routes.cross.contrasts.order.mean+=.001,
    s=>s.tasks.bilateral.targets.imagery.routes.within.models.post.confusion[0][1]++,
    (_,r)=>r.unilateral.targets.imagery.negative--,
    (_,r)=>r.bilateral.targets.execution.transitions.post.cells.switch[0][1]--,
    (_,r)=>r.bilateral.targets.execution.interval.reverse(),
    (_,r)=>r.bilateral.targets.imagery.transitions.control.equal=NaN
  ]) {
    const s=structuredClone(study),r=structuredClone(stability);
    corrupt(s,r);
    assert.throws(()=>checkStudy(s,r));
  }
});

test('reweighting preserves the measured conditional recalls at both endpoints',()=>{
  for(const r of Object.values(stability)) for(const t of Object.values(r.targets)) {
    for(const m of Object.values(t.transitions)) {
      const rate=key=>m.cells[key].reduce((s,[a,n])=>s+.5*a/n,0);
      assert.equal(reweight(m,0),rate('repeat'));
      assert.equal(reweight(m,1),rate('switch'));
      assert.equal(reweight(m,.5),m.equal);
      assert.throws(()=>reweight(m,NaN));
      assert.throws(()=>reweight(m,1.2));
    }
  }
});

test('offline comparison rejects extra fields, numeric strings and distorted paired tables',()=>{
  const copy=JSON.parse(JSON.stringify(study));
  assert.ok(sameReport(copy,study));
  assert.ok(!sameReport({...copy,extra:true},study));
  assert.ok(!sameReport({...copy,draws:'10000'},study));
  const row=copy.tasks.unilateral.targets.imagery.shift.cells[0];
  row[0]++;row[1]--;row[2]--;row[3]++;
  assert.ok(!sameReport(copy,study));
  assert.ok(!sameReport({__proto__:study},study));
});

test('class mix changes pooled scores without changing the primary estimate',async()=>{
  const {instructionMix}=await import('../web/lib/cross-task.mjs');
  for(const task of Object.values(study.tasks)) for(const target of Object.values(task.targets)) {
    const rows=[target.shift,...Object.values(target.routes).flatMap(r=>Object.values(r.contrasts))];
    for(const {cells} of rows) {
      const {observed,crossover}=instructionMix(cells,.5);
      const pooled=instructionMix(cells,observed);
      const net=cells.reduce((n,[,gain,loss])=>n+gain-loss,0);
      assert.ok(Math.abs(pooled.change-net/target.trials)<1e-12);
      assert.ok(Math.abs(pooled.second-pooled.first-pooled.change)<1e-12);
      if(crossover!==null) assert.ok(Math.abs(instructionMix(cells,crossover).change)<1e-12);
    }
  }
  const cells=study.tasks.bilateral.targets.imagery.shift.cells;
  assert.equal(instructionMix(cells,1).change,-138/921);
  assert.equal(instructionMix(cells,0).change,53/912);
  assert.equal(instructionMix([[1,0,0,0],[1,0,0,0]],.2).crossover,null);
  for(const x of [null,NaN,-1,2,'0.5']) assert.throws(()=>instructionMix(cells,x));
  assert.throws(()=>instructionMix([[0,0,0,0],cells[1]],.5));
});

test('PCA score, model confusion, geometry and paired counts agree with reviewed sources',async()=>{
  const {pca}=await import('../web/lib/covariance-pca-evidence.mjs');
  const {checkPca}=await import('../web/lib/cross-task.mjs');
  assert.ok(checkPca(pca,study));
  const code=readFileSync(new URL('../scripts/covariance_pca.py',import.meta.url));
  assert.equal(createHash('sha256').update(code).digest('hex'),pca.scriptSha256);
  assert.equal((100*pca.contrasts.post.mean).toFixed(2),'-5.26');
  const shell=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  assert.ok(shell.includes('/lib/covariance-pca-evidence.mjs'));
  for(const change of [
    r=>r.seed++, r=>r.trials--, r=>r.models.post.mean+=.001,
    r=>r.variance.pre[0].fraction=1.01, r=>r.variance.post[1].projectorMaxError=.01,
    r=>r.models.pca_post.confusion[0][0]++, r=>r.contrasts.pcaTiming.mean=NaN,
    r=>r.contrasts.spatialTiming.cells[1][1]++, r=>r.contrasts.pre.interval.reverse()
  ]) {
    const r=structuredClone(pca);
    change(r);
    assert.throws(()=>checkPca(r,study));
  }
});
