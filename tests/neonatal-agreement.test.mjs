import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {neonatalAgreement as release} from '../web/lib/neonatal-agreement-evidence.mjs';
import {agreementRates,agreementWindow,neonatalAgreementDigest,reconcileNeonatalAgreement,
  verifiedNeonatalAgreement} from '../web/lib/neonatal-agreement.mjs';

const percent=x=>(100*x).toFixed(2);

test('reproduces complete public annotation counts and the export fingerprint',async ()=>{
  const report=await verifiedNeonatalAgreement();
  assert.deepEqual(report,release);
  assert.notEqual(report,release);
  assert.equal(createHash('sha256').update(JSON.stringify(report)).digest('hex'),neonatalAgreementDigest);
  assert.doesNotMatch(JSON.stringify(report),/clinical_information|\.edf|recordingId|patientID|dates|eventTimes/);
  assert.equal(report.coverage.recordings,79);
  assert.equal(report.coverage.complete,402825);
  assert.equal(report.coverage.csvPaddingCells,2445117);
  assert.deepEqual(report.votes,[328983,23230,11353,39259]);
  assert.equal(2*(report.votes[1]+report.votes[2]),report.all.disagreements);
  assert.equal(report.all.disagreements,69166);
  assert.equal(report.all.control.eligible,69166);
  assert.equal(report.all.close.within5,7953);
  assert.equal(report.all.close.beyond10,56004);
  assert.equal(report.all.control.displaced,15982);
  assert.equal(report.means.positiveAgreement.undefined,22);
  assert.deepEqual([report.means.positiveAgreement.value,report.all.pooled.positiveAgreement].map(percent),
    ['56.49','78.88']);
});

test('undefined agreement measures do not become zeros or perfect scores',()=>{
  assert.deepEqual(agreementRates([[0,0],[0,0]]),
    {agreement:null,positiveAgreement:null,negativeAgreement:null});
  assert.deepEqual(agreementRates([[12,0],[0,0]]),
    {agreement:1,positiveAgreement:null,negativeAgreement:1});
  assert.deepEqual(agreementRates([[0,0],[0,12]]),
    {agreement:1,positiveAgreement:1,negativeAgreement:null});
  assert.deepEqual(agreementRates([[0,3],[10,0]]),
    {agreement:0,positiveAgreement:0,negativeAgreement:0});
  for(const value of [null,[],[[1,2],[3]],[[0,-1],[1,2]],[[0,.1],[1,2]],[[NaN,1],[0,0]]])
    assert.throws(()=>agreementRates(value));
});

test('proximity never changes the original agreement cells or exposes invented per-pair intervals',()=>{
  for(const pair of ['all','AB','AC','BC']) {
    const selections=[1,5,10].map(radius=>agreementWindow(release,pair,radius));
    assert.ok(selections[0].close<=selections[1].close && selections[1].close<=selections[2].close);
    for(const row of selections) {
      assert.equal(row.close+row.far,row.disagreements);
      assert.equal(row.fraction,row.close/row.disagreements);
      assert.equal(row.agreement,selections[0].agreement);
      assert.equal(row.seconds,pair==='all'?1208475:402825);
      if(pair!=='all') assert.equal(row.recordingMean,null);
    }
  }
  const primary=agreementWindow(release,'all',5);
  assert.equal(primary.recordingMean.defined,57);
  assert.deepEqual([primary.recordingMean.value,...primary.recordingMean.bootstrap95].map(percent),
    ['18.54','12.50','25.15']);
  assert.equal(percent(primary.fraction),'11.50');
  assert.equal(percent(release.means.controlDifference.value),'3.75');
  assert.equal(percent(release.all.pooled.controlDifference),'-11.61');
  assert.ok(release.means.controlDifference.bootstrap95[0]<0 && release.means.controlDifference.bootstrap95[1]>0);
  for(const [pair,radius] of [['BA',5],['all',0],['AC','1'],['AB',2],['__proto__',1],['all',Infinity]])
    assert.throws(()=>agreementWindow(release,pair,radius));
});

test('reconciliation rejects source drift, padding changes, vote conflicts and invalid control denominators',()=>{
  for(const edit of [
    r=>r.protocol='f'.repeat(40),r=>r.license='CC0',r=>r.version='v3',
    r=>r.files['annotations_2017_A.csv']='legacy',r=>r.files['annotations_2017_A_fixed.csv']='changed',
    r=>r.coverage.recordings--,r=>r.coverage.csvPaddingCells++,r=>r.coverage.complete++,r=>r.coverage.missingRatings[0]++,
    r=>r.coverage.incomplete++,r=>r.votes.reverse(),r=>r.pairs.BC.cells[0][0]--,r=>r.pairs.AC.pooled.agreement=.2,
    r=>r.all.cells[0][1]=null,r=>r.all.pooled.positiveAgreement=1,r=>r.all.control.observed++,
    r=>r.pairs.AB.close.within5=0,r=>r.all.close.within10++,r=>r.pairs.BC.control.excluded++,
    r=>r.pairs.AB.control.displaced=999999,r=>r.means.controlObserved.value=0,r=>r.means.within5.undefined=0,
    r=>r.means.controlDifference.value=0,r=>r.means.negativeAgreement.bootstrap95.reverse(),
    r=>r.means.positiveAgreement.bootstrap95=[null,1],r=>r.means.agreement.value=Infinity,
    r=>r.bootstrap.unit='second',r=>r.bootstrap.seed++,r=>r.method.primarySeconds=1,r=>r.rows=[]
  ]) {
    const copy=structuredClone(release);
    edit(copy);
    assert.throws(()=>reconcileNeonatalAgreement(copy),/inconsistent/,String(edit));
  }
});

test('private recording uncertainty remains protected by the exact published digest',async ()=>{
  const edited=structuredClone(release);
  edited.means.positiveAgreement.bootstrap95[0]+=.001;
  assert.equal(reconcileNeonatalAgreement(edited),true);
  await assert.rejects(verifiedNeonatalAgreement(edited),/inconsistent/);
  const copy=structuredClone(release);
  const pending=verifiedNeonatalAgreement(copy);
  copy.files={};
  assert.deepEqual(await pending,release);
});
