import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dallasReportText } from '../web/lib/dallas-forecast-evidence.mjs';
import {
  verifiedDallas, dallasDigest, dallasComparisons, dallasLinks, dallasOutcomes, reconcileDallas
} from '../web/lib/dallas-forecast.mjs';
import { renderDallasForecast, dallasPanels } from '../web/app/js/views/dallas-forecast.mjs';

const file=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=data=>createHash('sha256').update(data).digest('hex');
const release=file('docs/DALLAS-FORECAST-RESULTS.json');
const source=JSON.parse(release);
const signed=v=>(v>0?'+':'')+v.toFixed(5).replace('-','−');

test('The exact published aggregate, original failure, plans, scripts and releases are linked',async()=>{
  const {text,report}=await verifiedDallas();
  assert.equal(text,release.toString());
  assert.equal(dallasReportText,text);
  assert.equal(hash(release),dallasDigest);
  assert.deepEqual(report,source);
  assert.equal(report.originalCheck.linkedForecasts,'blocked');
  for(const [path,digest] of Object.entries(report.codeSha256)) assert.equal(hash(file('scripts/'+path)),digest);
  for(const [path,meta] of Object.entries(report.protocols)) {
    assert.equal(hash(file('docs/'+path)),meta.sha256);
    assert.ok(Object.values(dallasLinks).some(l=>l.endsWith(meta.revision+'/docs/'+path)));
  }
  assert.equal(dallasLinks.results.split('/').at(-3),'4893b47a9a96ae1e6354cffa160512b7d7e9d3c7');
  assert.ok(dallasLinks.original.endsWith('/ds004856/versions/1.3.0'));
  assert.ok(dallasLinks.corrected.endsWith('/ds004856/versions/1.2.0'));
  for(const path of ['web/lib/dallas-forecast.mjs','web/app/js/views/dallas-forecast.mjs'])
    assert.doesNotMatch(file(path).toString(),/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB|logRun/);
});

test('Reject altered release bytes, unbound extensions, malformed evidence, and hidden fields',async()=>{
  for(const input of [null,source,JSON.stringify(source),dallasReportText.trimEnd(),
    dallasReportText.replace('0.002050986014','0.002050986015'),JSON.stringify({...source,participants:[]})])
    await assert.rejects(verifiedDallas(input),/Inconsistent Dallas/);
  const {report}=await verifiedDallas();
  assert.throws(()=>{report.outcomes.C.contrasts[0].delta=0;},TypeError);
  for(const mutate of [
    r=>r.allocation.evaluation.assigned--,r=>r.source.original.doi=r.source.correction.doi,
    r=>r.originalCheck.matchingHeaders.WorkingMemory_W2=1,r=>r.originalCheck.linkedForecasts='scored',
    r=>r.design.horizonYears=5,r=>r.design.drawsPerOutcome=500,r=>r.pointCheckMaxError.C=NaN,
    r=>r.inventory['Episodic Memory-W3'].unmatchedRoster++,r=>r.coverage.wave3.bothUsable=240,
    r=>r.coverage.wave2.H.conflict++,r=>r.coverage.evaluationEligibleW3.C.usable--,
    r=>r.outcomes.H.missing=0,r=>r.outcomes.C.observed=73,r=>r.outcomes.C.rules.sameMeasure.mae=.5,
    r=>r.outcomes.H.contrasts[2].fullGroupBounds[1]+=.01,r=>r.outcomes.C.contrasts[4].right='persistence',
    r=>r.outcomes.H.contrasts[0].ci95.reverse(),r=>r.outcomes.C.contrasts[4].delta*=-1
  ]) {
    const changed=structuredClone(source);
    mutate(changed);
    assert.throws(()=>reconcileDallas(changed),/Inconsistent Dallas/);
  }
});

test('All paired comparisons show the selected model errors, bounds, attendance and timing',async()=>{
  const {review}=await verifiedDallas();
  assert.equal(review().key,'C');
  assert.equal(review().choice,'addition');
  for(const invalid of [null,'__proto__','constructor','addition ','+',1,{},['C']]) {
    assert.throws(()=>review(invalid));
    assert.throws(()=>review('H',invalid));
  }
  for(const key of Object.keys(dallasOutcomes)) {
    const out=source.outcomes[key];
    const seen=new Set();
    for(const option of Object.keys(dallasComparisons)) {
      const r=review(key,option);
      const c=r.contrast;
      seen.add(c.left+'/'+c.right);
      const panels=dallasPanels(r);
      for(const x of [c.delta,...c.ci95,...c.fullGroupBounds]) {
        assert.ok(panels.status.includes(signed(x)));
        assert.ok(panels.comparison.includes(signed(x)));
      }
      assert.ok(panels.comparison.includes(out.rules[c.left].mae.toFixed(5)));
      assert.ok(panels.comparison.includes(out.rules[c.right].mae.toFixed(5)));
      assert.ok(panels.forecasts.includes('tabindex="0" role="region"'));
      for(const item of Object.values(out.rules)) {
        assert.ok(panels.forecasts.includes(item.mae.toFixed(5)));
        assert.ok(panels.forecasts.includes(signed(item.signedError)));
      }
      assert.ok(panels.attendance.includes(out.observed+' of 108'));
      assert.ok(panels.attendance.includes(out.medianYears+' years'));
      assert.ok(panels.attendance.includes(out.wave2Means.missing.toFixed(3)));
      for(const panel of Object.values(panels)) assert.doesNotMatch(panel,/NaN|Infinity|undefined|sub-[0-9]/);
    }
    assert.equal(seen.size,5);
    const primary=dallasPanels(review(key));
    assert.match(primary.comparison,/includes both lower and higher/);
    assert.equal(primary.comparison.includes('Primary question'),key==='C');
  }
  assert.match(dallasPanels(review('C','personal')).comparison,/most favorable missing outcomes/);
  assert.match(dallasPanels(review('H','joint')).comparison,/below zero/);
  assert.match(dallasPanels(review('H','joint')).comparison,/could change/);
});

test('CSV recovers all ten paired comparisons with the same observed and forecast denominators',async()=>{
  const {csv}=await verifiedDallas();
  const [header,...rows]=csv().trimEnd().split('\r\n');
  assert.equal(header.split(',').length,18);
  assert.equal(rows.length,10);
  let i=0;
  for(const [key,out] of Object.entries(source.outcomes)) {
    for(const c of out.contrasts) {
      const row=rows[i++].split(',');
      assert.deepEqual(row.slice(0,11),['ds004856','1.3.0','1.2.0',dallasDigest,key,source.design.units[key],
        '108',String(out.observed),String(out.missing),c.left,c.right]);
      assert.deepEqual(row.slice(11).map(Number),[out.rules[c.left].mae,out.rules[c.right].mae,
        c.delta,...c.ci95,...c.fullGroupBounds]);
    }
  }
});

test('A stale verification cannot replace the next route',async()=>{
  const marker={};
  const main={innerHTML:'',querySelector:()=>marker,contains:()=>false};
  const pending=renderDallasForecast(main);
  main.innerHTML='Another view';
  await pending;
  assert.equal(main.innerHTML,'Another view');
});
