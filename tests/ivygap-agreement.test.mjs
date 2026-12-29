import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';

import {ivygapAgreement as release} from '../web/lib/ivygap-agreement-evidence.mjs';
import {ivygapAgreementDigest,ivygapRegion,reconcileIvygapAgreement,
  verifiedIvygapAgreement} from '../web/lib/ivygap-agreement.mjs';

const pts=x=>(100*x).toFixed(2);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-12);

test('verified aggregate preserves the public stop, amendment and export bytes',async ()=>{
  const report=await verifiedIvygapAgreement();
  assert.deepEqual(report,release);
  assert.notEqual(report,release);
  const bytes=JSON.stringify(report);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),ivygapAgreementDigest);
  assert.doesNotMatch(bytes,/SubjectID|patientId|\.csv|\.nii|\.dcm|\/workspace|participantRows/);
  assert.match(report.source,/Pati, S\., Verma/);
  assert.equal(report.collection,'IvyGAP-Radiomics');
  assert.equal(report.doi,'10.7937/9j41-7d44');
  assert.equal(report.license,'CC BY 3.0');
  assert.equal(new Set([report.protocol,report.stop,report.amendment]).size,3);
  assert.deepEqual(report.coverage,{people:37,paired:31,unpaired:6,table:29,absent:2});
});

test('no whole-tumor estimate, contrast or borrowed field survives the verification stop',()=>{
  const wt=ivygapRegion(release,'WT');
  assert.deepEqual(wt,{status:'withheld',counts:{failed:29,zeroDice:0,missing:0,undefined:0,validated:0}});
  assert.deepEqual(Object.keys(release.contrast).sort(),['reason','status']);
  assert.equal(release.contrast.status,'withheld');
  assert.match(release.contrast.reason,/29|All WT/);
  for(const key of [null,0,{},'et','whole','WT ',['WT'],'toString','__proto__'])
    assert.throws(()=>ivygapRegion(release,key));
});

test('matching support counts, Wilson denominators and missingness bounds for every retained region',()=>{
  const expected={ET:[28,4,3,'14.04'],NET:[28,9,2,'17.47'],ED:[29,5,4,'20.34'],TC:[28,11,0,'6.36']};
  let included=0;
  for(const [region,[valid,close,both,remaining]] of Object.entries(expected)) {
    const x=ivygapRegion(release,region), m=x.means;
    assert.equal(x.status,'reported');
    assert.equal(x.counts.validated,valid);
    assert.equal(x.counts.zeroDice,29-valid);
    included+=valid;
    assert.equal(x.volumeClose,close);
    assert.equal(x.joint.cases,both);
    assert.equal(x.amongClose.cases,both);
    near(x.joint.value,both/valid);
    near(x.amongClose.value,both/close);
    near(m.dice.value+m.loss.value,1);
    near(m.loss.value,m.mismatch.value+m.residual.value);
    assert.equal(pts(m.residual.value),remaining);
    near(x.residualBounds[0],valid*m.residual.value/31);
    near(x.residualBounds[1]-x.residualBounds[0],1-valid/31);
  }
  assert.equal(included,113);
  const et=ivygapRegion(release,'ET');
  assert.deepEqual(et.means.residual.bootstrap95.map(pts),['10.87','17.88']);
  assert.deepEqual(et.residualBounds.map(pts),['12.69','22.36']);
  assert.deepEqual(et.amongClose.wilson95.map(pts),['30.06','95.44']);
  assert.deepEqual(et.joint.wilson95.map(pts),['3.71','27.20']);
  assert.deepEqual(ivygapRegion(release,'TC').amongClose.wilson95.map(pts),['0.00','25.88']);
});

test('integrity checks reject source drift, fabricated estimates, participant fields and arithmetic conflicts',()=>{
  for(const change of [
    r=>r.protocol='f'.repeat(40),r=>r.stop=r.amendment,r=>r.amendment=null,r=>r.collection='other',r=>r.version='1',
    r=>r.doi='unknown',r=>r.license='CC0',r=>r.policy='https://invalid',r=>r.digests.table='0'.repeat(64),
    r=>r.digests.archive='',r=>r.method.primary='TC',r=>r.method.maximumVolumeDifference=.5,
    r=>r.method.seed++,r=>r.coverage.absent--,r=>r.coverage.paired++,r=>r.regions.ET.counts.zeroDice=0,
    r=>r.regions.WT.status='reported',r=>r.regions.WT.counts.failed--,r=>r.regions.WT.means=null,
    r=>r.contrast.value=0,r=>r.contrast.status='available',r=>r.regions.ED.roundingCorrections++,
    r=>r.regions.TC.means.dice.value=1,r=>r.regions.NET.means.mismatch.value+=.01,
    r=>r.regions.ED.residualBounds.reverse(),r=>r.regions.ED.residualBounds[0]-=.002,
    r=>r.regions.ET.means.dice.bootstrap95[0]++,r=>r.regions.ET.means.loss.bootstrap95.reverse(),
    r=>r.regions.ET.means.residual.bootstrap95[0]=NaN,r=>r.regions.TC.joint.wilson95[0]=.01,
    r=>r.regions.NET.volumeClose=-1,r=>r.regions.ED.amongClose.total--,r=>r.regions.ED.amongClose.cases=0,
    r=>r.regions.ET.joint=r.regions.ET.amongClose,r=>r.regions.TC.joint.value=null,
    r=>r.regions.NET.rows=[],r=>r.participantRows=[]
  ]) {
    const copy=structuredClone(release);
    change(copy);
    assert.throws(()=>reconcileIvygapAgreement(copy),/inconsistent/,String(change));
  }
});

test('bootstrap edits and source text changes fail the digest and pending input cannot change the snapshot',async ()=>{
  const edited=structuredClone(release);
  edited.regions.ET.means.residual.bootstrap95[1]+=.00001;
  assert.equal(reconcileIvygapAgreement(edited),true);
  await assert.rejects(verifiedIvygapAgreement(edited),/inconsistent/);
  const copy=structuredClone(release);
  const safe=verifiedIvygapAgreement(copy);
  copy.source='changed';
  assert.deepEqual(await safe,release);
  await assert.rejects(verifiedIvygapAgreement(copy),/inconsistent/);
});
