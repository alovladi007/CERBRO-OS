import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {verifiedDallas} from '../web/lib/dallas-forecast.mjs';
import {verifiedDallasCompleteCase} from '../web/lib/dallas-complete-case.mjs';
import {dallasTimingText} from '../web/lib/dallas-timing-evidence.mjs';
import {
  dallasTimingDigest,dallasTimingLinks,reconcileDallasTiming,timingChoices,verifiedDallasTiming
} from '../web/lib/dallas-timing.mjs';
import {timingPanels,timingSection,wireTiming} from '../web/app/js/views/dallas-timing.mjs';

const file=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const raw=file('docs/DALLAS-TIMING-RESULTS.json');
const source=JSON.parse(raw);
const original=await verifiedDallas();
const common=await verifiedDallasCompleteCase();
const evidence=await verifiedDallasTiming(original,common);
const signed=n=>(n>0?'+':'')+n.toFixed(6).replace('-','−');
const interval=v=>v.map(signed).join(' to ');

test('timing release verifies literal bytes, two earlier reports, plan, operator lock and pinned publications',async()=>{
  const {text,report}=evidence;
  assert.equal(raw.toString(),dallasTimingText);
  assert.equal(text,raw.toString());
  assert.equal(hash(raw),dallasTimingDigest);
  assert.equal(hash(file('docs/DALLAS-FORECAST-RESULTS.json')),report.originalReportSha256);
  assert.equal(hash(file('docs/DALLAS-COMPLETE-CASE-RESULTS.json')),report.commonReportSha256);
  assert.equal(hash(file('docs/DALLAS-TIMING-PLAN.md')),report.protocol.sha256);
  for(const [path,digest] of Object.entries(report.codeSha256))assert.equal(hash(file(path)),digest);
  assert.equal(hash(JSON.stringify(report.codeSha256)),report.codeLock);
  assert.ok(dallasTimingLinks.results.endsWith('/54cedd8b2e748c957150a19acbefbf7bc61f2c7a/docs/DALLAS-TIMING-RESULTS.md'));
  assert.ok(dallasTimingLinks.method.endsWith('/73284f91d88bca887b7b1aa2a281d5122ab40f04/scripts/dallas_timing.py'));
  assert.ok(dallasTimingLinks.plan.endsWith('/'+report.protocol.revision+'/docs/DALLAS-TIMING-PLAN.md'));
  assert.equal(report.source.originalLinkedForecasts,'blocked');
  assert.deepEqual(report.source.correction,original.report.source.correction);
  assert.throws(()=>{report.outcomes.H.contrasts.ownMinusIssued.ci95[1]=99;},TypeError);
  for(const bad of [null,{},text.trimEnd(),text+' ',text.replace('0.097532','0.097531')])
    await assert.rejects(verifiedDallasTiming(original,common,bad));
  for(const prior of [original,common]){
    for(const bad of [undefined,{...prior,text:prior.text+' '},{...prior,report:{...prior.report,issued:999}}]){
      const refs=prior===original?[bad,common]:[original,bad];
      await assert.rejects(verifiedDallasTiming(...refs));
    }
  }
});

test('timing reconciliation checks distinct-person support, paired refits, controls and rounding of all six contrasts',()=>{
  const reconcile=r=>reconcileDallasTiming(r,original.report,common.report);
  assert.equal(reconcile(source),source);
  for(const mutation of [
    r=>r.schema='cerebro.dallas-timing.v2',r=>r.protocol.sha256='x',r=>r.commonReportSha256='x',
    r=>r.originalReportSha256='x',r=>r.codeLock='x',r=>r.source.originalLinkedForecasts='scored',
    r=>r.source.correction.doi=r.source.original.doi,r=>r.design.development++,
    r=>r.design.issued--,r=>r.design.primary='C.ownMinusMismatched',r=>r.design.bothObserved++,
    r=>r.design.nominalYears=5,r=>r.design.rule='groupSlope',r=>r.design.penalty=11,
    r=>r.design.bootstrap.draws--,r=>r.design.bootstrap.seed++,r=>r.design.bootstrap.refit=false,
    r=>r.design.bootstrap.pairedAcrossEndpoints=false,r=>r.design.bootstrap.distinctPeopleOnly=false,
    r=>r.design.bootstrap.unit='pair',r=>r.design.bootstrap.percentiles.reverse(),
    r=>r.outcomes.H.observed--,r=>r.outcomes.C.observedWithInterval--,r=>r.outcomes.H.missing++,
    r=>r.outcomes.C.orderedAssignments/=2,r=>r.outcomes.H.orderedAssignments=69*69,
    r=>r.outcomes.H.publishedMedianYears=4.5,r=>r.outcomes.C.unit=r.outcomes.H.unit,
    r=>r.outcomes.H.lossMinusPersistence.issued+=.000001,r=>r.outcomes.C.lossMinusPersistence.own=NaN,
    r=>r.outcomes.H.lossMinusPersistence.mismatched+=.000003,r=>r.outcomes.C.individual=[],
    r=>r.outcomes.H.contrasts.ownMinusMismatched.difference+=.000002,
    r=>r.outcomes.C.contrasts.mismatchedMinusIssued.ci95.reverse(),
    r=>r.outcomes.C.contrasts.ownMinusIssued.ci95[1]=0,
    r=>r.outcomes.H.contrasts.ownMinusIssued.ci95[0]+=.0000001,
    ...Object.keys(source.checks).map(key=>r=>r.checks[key]=false)
  ]){
    const changed=structuredClone(source);
    mutation(changed);
    assert.throws(()=>reconcile(changed));
  }
  for(const row of Object.values(source.outcomes)){
    const c=row.contrasts;
    const residual=c.ownMinusMismatched.difference+c.mismatchedMinusIssued.difference-c.ownMinusIssued.difference;
    assert.ok(Math.abs(Math.abs(residual)-.000001)<1e-12);
    assert.equal(row.observed*(row.observed-1),row.orderedAssignments);
    assert.equal(row.observed+row.missing,source.design.issued);
  }
});

test('all timing selections report exact eligibility, differences, intervals, hindsight and direction',()=>{
  const panel=timingSection(evidence);
  for(const link of Object.values(dallasTimingLinks))assert.ok(panel.includes(link));
  assert.match(panel,/Only the 4.5-year horizon was available at issue/);
  assert.match(panel,/5,000 draws/);
  assert.match(panel,/Both outcomes were available for 67 people/);
  assert.ok(panel.includes(dallasTimingDigest));
  assert.equal(evidence.review().primary,true);
  assert.deepEqual(Object.keys(timingChoices),['ownMinusMismatched','mismatchedMinusIssued','ownMinusIssued']);
  for(const key of ['H','C']){
    const row=source.outcomes[key];
    for(const [choice,label] of Object.entries(timingChoices)){
      const review=evidence.review(key,choice);
      const {body,status}=timingPanels(review);
      const cell=row.contrasts[choice];
      assert.equal(review.primary,key==='H'&&choice==='ownMinusMismatched');
      assert.ok(body.includes(review.primary?'Primary timing question':'Descriptive timing comparison'));
      assert.ok(body.includes('id="dt-estimate">'+signed(cell.difference)+'</strong>'));
      assert.ok(body.includes('id="dt-ci">'+interval(cell.ci95)+'</strong>'));
      assert.ok(body.includes(row.observed+' of 108 people'));
      assert.ok(body.includes(row.missing+' missing outcomes'));
      assert.ok(body.includes(row.publishedMedianYears+' years'));
      assert.ok(body.includes(row.orderedAssignments.toLocaleString('en-US')+' ordered pairs'));
      assert.ok(body.includes(label+' · selected'));
      assert.equal(body.includes('above zero'),key==='C'&&choice==='mismatchedMinusIssued');
      assert.equal(body.includes('spans zero'),cell.ci95[0]<0);
      for(const loss of Object.values(row.lossMinusPersistence))assert.ok(body.includes(signed(loss)));
      for(const c of Object.values(row.contrasts))assert.ok(body.includes(interval(c.ci95)));
      for(const part of [label,row.unit,signed(cell.difference),interval(cell.ci95)])assert.ok(status.includes(part));
      assert.equal(body.match(/tabindex="0" role="region"/g).length,2);
      assert.equal(body.match(/<circle /g).length,3);
      assert.doesNotMatch(body+status,/NaN|Infinity|undefined|sub-[0-9]/);
    }
  }
  for(const bad of ['__proto__','constructor','',false,null,1,{},['H'],['ownMinusIssued']]){
    assert.throws(()=>evidence.review(bad));
    assert.throws(()=>evidence.review('H',bad));
  }
});

test('changing or resetting timing keeps controls local and invalid selections clear prior estimates',()=>{
  const controls={};
  for(const id of ['outcome','contrast','status','results','reset','export','tables'])controls['#dt-'+id]={};
  const get=id=>controls['#dt-'+id];
  const out=get('outcome'),contrast=get('contrast');
  out.value='H';
  out.focus=()=>out.focused=true;
  contrast.value='ownMinusMismatched';
  wireTiming({querySelector:s=>controls[s]},evidence);
  const first=get('results').innerHTML;
  assert.ok(first.includes('−0.002581'));
  get('tables').open=true;
  out.value='C';
  out.onchange();
  assert.ok(get('status').textContent.includes('−0.020156 words'));
  contrast.value='mismatchedMinusIssued';
  contrast.onchange();
  assert.ok(get('status').textContent.includes('+0.097532 words'));
  assert.equal(get('tables').open,true);
  contrast.value='__proto__';
  contrast.onchange();
  assert.equal(get('export').disabled,true);
  assert.doesNotMatch(get('results').innerHTML,/dt-estimate|0.097532/);
  assert.match(get('status').textContent,/Unavailable/);
  get('reset').onclick();
  assert.equal(get('export').disabled,false);
  assert.equal(out.focused,true);
  assert.equal(get('results').innerHTML,first);
  assert.equal(evidence.text,raw.toString());
});
