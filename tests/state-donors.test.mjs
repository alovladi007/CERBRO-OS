import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {STATE_REPLAY} from '../web/lib/state-replay.mjs';
import {donorReportText} from '../web/lib/state-donors-evidence.mjs';
import {
  donorDigest, donorLinks, donorScenarios, donorForecasts, verifiedDonors, reconcileDonors
} from '../web/lib/state-donors.mjs';
import {donorPanels, enableDonors} from '../web/app/js/views/state-donors.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=data=>createHash('sha256').update(data).digest('hex');
const bytes=read('docs/STATE-DONORS-RESULTS.json');
const receipt=JSON.parse(bytes);

test('Exact donor report binds the prior scan replay, source and method pins',async()=>{
  const {text,report}=await verifiedDonors();
  assert.equal(text,donorReportText);
  assert.equal(text,bytes.toString());
  assert.equal(hash(bytes),donorDigest);
  assert.deepEqual(report,receipt);
  for(const [path,digest] of Object.entries(report.methodSha256)) assert.equal(hash(read(path)),digest,path);
  const lock=JSON.parse(read('scripts/connectome.lock.json'));
  for(const [key,row] of Object.entries(report.files)) assert.deepEqual(row,lock[key]);
  assert.equal(report.priorProtocolCommit,STATE_REPLAY.protocolCommit);
  assert.ok(donorLinks.plan.includes(report.protocolCommit+'/docs/STATE-DONORS-PLAN.md'));
  assert.ok(donorLinks.report.includes('db1ed4759c908883849a79591bfe05ffe895591b/docs/STATE-DONORS-RESULTS.json'));
  for(const path of ['web/lib/state-donors.mjs','web/app/js/views/state-donors.mjs'])
    assert.doesNotMatch(read(path).toString(),/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB|logRun/);
  assert.throws(()=>{report.primary.estimates.penalty=0;},TypeError);
});

test('Changed bytes and disagreements with the previously released MSEs block review',async()=>{
  for(const bytes of [null,receipt,JSON.stringify(receipt),donorReportText.trimEnd(),
    donorReportText.replace('0.02272365601100724','0.02272365601100725')])
    await assert.rejects(verifiedDonors(bytes),/Inconsistent/);
  for(const mutate of [b=>b.site='other',b=>b.sourceSha256.desikan='0'.repeat(64),b=>b.calibrationSessions--,
    b=>b.results.desikan.fmri.reverse.mse.history+=.001,b=>b.results.desikan.fmri.forward.mse.recent*=1.01]) {
    const base=structuredClone(STATE_REPLAY);
    mutate(base);
    await assert.rejects(verifiedDonors(donorReportText,base),/Inconsistent/);
  }
});

test('Reconcile exclusions, sampling corrections, paired intervals and group coverage independently',()=>{
  for(const mutate of [
    r=>r.protocolCommit=r.priorProtocolCommit,r=>r.coverage.targets++,r=>r.coverage.twoPriorScans--,
    r=>r.coverage.externalPeople++,r=>r.coverage.groups['64Ch7T']--,r=>r.coverage.sessions++,
    r=>r.checks.inclusionScenarios--,r=>r.checks.maxErrors.inclusionMse=1e-9,
    r=>r.checks.maxErrors.publishedMse=1.01e-12,r=>r.checks.earlierMse.reverse.combined+=.00001,
    r=>r.primary.localAvailable++,r=>r.primary.externalDraws['64Ch1_5T']++,r=>r.primary.externalAvailable['64Ch7T']--,
    r=>r.primary.mse.history=0,r=>r.primary.terms.localCombined.meanPrediction=NaN,
    r=>r.primary.terms.externalOnly.sampling=0,r=>r.primary.terms.externalCombined.meanPrediction=-1,
    r=>{const x=r.primary.terms.externalCombined;x.meanPrediction+=1e-5;x.sampling-=1e-5;},
    r=>r.primary.estimates.absoluteDifference*=-1,r=>r.primary.estimates.penalty=0,r=>r.primary.estimates.localGain++,
    r=>r.primary.estimates.externalGain*=.99,r=>r.sensitivity.reverse(),r=>r.sensitivity.pop(),
    r=>r.sensitivity[0].order='release',r=>r.sensitivity[1].omitted=null,r=>r.sensitivity[1].externalDraws['64Ch7T']--,
    r=>r.sensitivity[2].mse.localOnly++,r=>r.sensitivity[3].localDraw--,
    r=>r.jackknife.deletions--,r=>r.jackknife.byGroup['64Ch3T']--,r=>r.jackknife.favoredReference='local',
    r=>r.jackknife.statistics.penalty.conditional95[0]=0,r=>r.jackknife.statistics.penalty.degenerate=true,
    r=>r.jackknife.statistics.absoluteDifference.se+=.001,r=>r.jackknife.statistics.externalGain.se=-1,
    r=>r.jackknife.statistics.localGain.conditional95.reverse()
  ]) {
    const changed=structuredClone(receipt);
    mutate(changed);
    assert.throws(()=>reconcileDonors(changed),/Inconsistent/,String(mutate));
  }
});

test('The five matched scenarios distinguish combined forecasts from donor-only MSEs',async()=>{
  const {review}=await verifiedDonors();
  const expected={primary:['15.65714%','13.38478%','+2.27237'],reverse:['18.40821%','16.53168%','+1.87653'],
    '64Ch1_5T':['15.65714%','13.22015%','+2.43699'],'64Ch7T':['15.65714%','13.75730%','+1.89984'],
    '256Ch3T':['15.65714%','11.94100%','+3.71614']};
  assert.deepEqual(Object.keys(donorScenarios),Object.keys(expected));
  assert.equal(review().forecast,'combined');
  assert.equal(review().id,'primary');
  const primary=review();
  assert.ok(primary.intervals.penalty.conditional95[0]<0&&primary.intervals.penalty.conditional95[1]>0);
  for(const id of Object.keys(expected)) for(const mode of Object.keys(donorForecasts)) {
    const selection=review(id,mode);
    const panels=donorPanels(selection);
    for(const value of expected[id]) assert.ok(panels.comparison.includes(value));
    assert.equal(selection.intervals!==null,id==='primary');
    assert.equal(panels.comparison.includes('Descriptive check'),id!=='primary');
    assert.equal(panels.comparison.includes('Point estimate only'),id!=='primary');
    assert.equal(panels.bars.match(/<svg /g).length,4);
    assert.ok(panels.bars.includes(donorForecasts[mode]));
    for(const side of selection.selected) {
      const name=side.source+(mode==='only'?'Only':'Combined');
      assert.equal(side.expected,selection.row.mse[name]);
      assert.equal(side.expected,side.meanPrediction+side.sampling);
      assert.ok(side.expected<=.05);
      assert.ok(panels.bars.includes(side.expected.toFixed(9)));
      assert.ok(panels.terms.includes(side.sampling.toFixed(10)));
      assert.ok(panels.status.includes(side.expected.toFixed(9)));
    }
    assert.doesNotMatch(Object.values(panels).join(''),/NaN|undefined|Infinity/);
  }
  assert.match(donorPanels(review('reverse','only')).terms,/lower MSE than history/);
  assert.match(donorPanels(review('primary','only')).terms,/higher MSE than history/);
  for(const bad of [null,'__proto__','constructor',false,[],['primary'],1,'release','primary ']) {
    assert.throws(()=>review(bad));
    assert.throws(()=>review('reverse',bad));
  }
});

test('A closed or detached panel cannot replace the active page after an asynchronous check',async()=>{
  const host={innerHTML:'',isConnected:false};
  const details={open:false,querySelector:()=>host};
  enableDonors(details);
  await details.ontoggle();
  assert.equal(host.innerHTML,'');
  details.open=true;
  await details.ontoggle();
  assert.doesNotMatch(host.innerHTML,/donor-primary|donor-export/);
});
