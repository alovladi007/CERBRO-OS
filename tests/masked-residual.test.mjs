import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { verifyResidual, readCondition, reconcileResidual, residualDigest } from '../web/lib/masked-residual.mjs';
import { residualEvidence } from '../web/lib/masked-residual-evidence.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fingerprint=file=>hash(readFileSync(new URL('../'+file,import.meta.url)));

test('the frozen study and executable inputs match all nine source fingerprints',async()=>{
  const r=await verifyResidual();
  assert.notEqual(r,residualEvidence);
  assert.deepEqual(r,residualEvidence);
  assert.equal(hash(JSON.stringify(r)),residualDigest);
  assert.equal(fingerprint('docs/MASKED-RESIDUAL-PLAN.md'),r.method.planSha256);
  assert.equal(Object.keys(r.method.files).length,9);
  for (const [name,sha] of Object.entries(r.method.files)){
    assert.match(name,/^[a-z_]+\.py$/);
    assert.equal(fingerprint('scripts/'+name),sha,name);
  }
});

test('eight contrasts use the selected reference and report the sign of error honestly',async()=>{
  const r=await verifyResidual(),rows=[];
  for(const window of ['post','pre']) for(const montage of ['bipolar','original']) for(const rotated of [false,true]){
    const x=readCondition(r,window,montage,rotated);
    const {mse}=r.results[window][montage];
    assert.equal(x.ridge,rotated?mse.rotatedRidge:mse.ridge);
    assert.equal(x.combined,rotated?mse.rotatedCombined:mse.combined);
    assert.equal(x.reduction,1-x.combined/x.ridge);
    assert.ok(Math.abs(x.paired.mean-(x.combined-x.ridge))<1e-12);
    assert.equal(x.paired.improved+x.worse+x.paired.tied,60);
    assert.equal(x.meets,false);
    rows.push([x.primary,x.direction,x.paired.improved,x.worse]);
  }
  assert.deepEqual(rows,[[true,'uncertain',33,27],[false,'lower',36,24],
    [false,'higher',25,35],[false,'uncertain',35,25],[false,'uncertain',30,30],
    [false,'uncertain',36,24],[false,'uncertain',30,30],[false,'uncertain',32,28]]);
});

test('invalid condition selectors, endpoint swaps and non-finite fields fail closed',async()=>{
  for (const args of [['baseline','original',false],['post','all',true],['pre','original','false']]){
    assert.throws(()=>readCondition(residualEvidence,...args),/does not reconcile/);
  }
  for(const edit of [r=>r.primary='post/original/change',r=>r.method.epochs++,r=>r.trials--,
    r=>r.fits++,r=>r.results.pre.original.mse.mean=0,r=>r.results.post.bipolar.mse.seed571=Infinity,
    r=>r.results.pre.bipolar.change.byFold[0]+=0.001,r=>r.results.post.original.rotatedChange.tied=40,
    r=>r.results.pre.original.change.bootstrap95.reverse(),r=>r.results.post.original.mse.rotatedCombined=-1,
    r=>r.results.post.bipolar.maxReplayError=0.00006,r=>r.results.pre.original.mse.combined=NaN]){
    const r=structuredClone(residualEvidence);
    edit(r);
    assert.throws(()=>reconcileResidual(r),/does not reconcile/);
    await assert.rejects(verifyResidual(r));
  }
});

test('a plausible edit outside numerical checks still fails the published digest',async()=>{
  const r=structuredClone(residualEvidence);
  r.results.pre.original.change.improved--;
  assert.equal(reconcileResidual(r),r);
  await assert.rejects(verifyResidual(r),/does not reconcile/);
});
