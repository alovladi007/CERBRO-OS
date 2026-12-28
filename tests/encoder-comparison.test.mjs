import test from 'node:test';
import assert from 'node:assert/strict';
import {comparison as report, compareRuns} from '../web/lib/encoder-comparison.mjs';

test('Separate publications retain both references and report unrounded differences', () => {
  assert.deepEqual(report.referenceMatches,{transfer:false,cho:false});
  const {main,workbench} = report.runs;
  assert.equal(main.validation.pre.maxEpoch,29);
  assert.equal(workbench.validation.pre.maxEpoch,38);
  assert.deepEqual(Object.values(report.cohorts).map(r=>r.mainMinusWorkbenchPoints.toFixed(2)),['-0.15','-0.73','0.01']);
  for (const [id,row] of Object.entries(report.cohorts)) {
    assert.deepEqual(main.studies[id].models.spatial,workbench.studies[id].models.spatial);
    assert.equal(row.main,main.studies[id].models.post.balancedAccuracy);
    assert.equal(row.workbench,workbench.studies[id].models.post.balancedAccuracy);
    for (const run of [main,workbench]) {
      const [lo,hi]=run.studies[id].models.post.bootstrap95;
      assert.ok(id==='source' ? lo>.5 : lo<.5 && hi>.5);
    }
  }
});

test('Prevent misleading comparisons after cohort, model or baseline drift', () => {
  for(const edit of [r=>r.trainingSha256='x',r=>r.protocol='x',r=>r.fits--,
    r=>r.studies.source.trials++,r=>r.studies.graz.participants--,
    r=>r.studies.cho.models.post.confusion[1][1]--,
    r=>r.studies.graz.models.post.balancedAccuracy=NaN,
    r=>r.studies.graz.models.spatial.confusion[0]=[664,501],
    r=>r.studies.cho.models.spatial.balancedAccuracy+=.01]){
    const copy=structuredClone(report.runs.workbench);
    edit(copy);
    assert.throws(()=>compareRuns(report.runs.main,copy));
  }
});
