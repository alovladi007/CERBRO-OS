import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {evidence} from '../web/lib/connectome-evidence.mjs';
import {checkContrast,repeatReport} from '../web/lib/session-repeatability.mjs';
import {repeatPanel,estimates} from '../web/app/js/views/session-repeatability.mjs';

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-12);
const pins=JSON.parse(readFileSync(new URL('../scripts/connectome.lock.json',import.meta.url)));
const metrics=['fmri','eegImaginaryCoherency'];

test('The two atlases refer to a single matching cohort and agree with pinned archives',()=>{
  const report=repeatReport();
  assert.equal(report.schema,'cerbro-session-repeatability-v1');
  assert.equal(report.participants,72);
  assert.equal(report.matchedSessions,121);
  assert.equal(report.singletonPeople,46);
  assert.equal(report.repeated.people,26);
  assert.equal(report.repeated.sessions,75);
  assert.equal(report.bootstrap.resamples,10000);
  assert.equal(report.results.length,2);
  assert.deepEqual(report.results.map(r=>r.edges),[2278,10878]);
  for(const row of report.results){
    assert.equal(row.sha256,pins[row.archive].sha256);
    assert.equal(row.bytes,pins[row.archive].bytes);
    for(const key of metrics){
      const value=row[key];
      near(value.withinMse,(1-value.contrast)*value.betweenMse);
      assert.ok(value.conditional95[0]<value.contrast&&value.conditional95[1]>value.contrast);
    }
  }
});

test('Explicit pair enumeration preserves person and session denominators',()=>{
  const r=repeatReport().repeated;
  const sessions=Array.from({length:26},(_,i)=>Array(i<23?3:2).fill(i)).flat();
  let within=0,across=0;
  const distinct=new Set();
  for(let i=0;i<sessions.length;i++)for(let j=0;j<i;j++){
    if(sessions[i]===sessions[j])within++;
    else {across++;distinct.add(sessions[i]+'/'+sessions[j]);}
  }
  assert.equal(r.withinPairs,within);
  assert.equal(r.personPairs,distinct.size);
  assert.equal(r.crossPersonSessionPairs,across);
  assert.equal(within,72);
  assert.equal(across,2703);
});

test('Offline estimates show the selected measure, exact intervals and quantitative context',()=>{
  assert.match(repeatPanel,/Separate sensitivity analysis/);
  assert.match(repeatPanel,/FMRI-REPEATABILITY-PLAN\.md/);
  assert.match(repeatPanel,/FMRI-REPEATABILITY\.md/);
  assert.match(repeatPanel,/26 of 72/);
  assert.match(repeatPanel,/75 of 121/);
  assert.match(repeatPanel,/aria-controls="fc-repeat-estimates"/);
  for(const [key,expected] of [
    ['fmri',['33.52%','32.98%','28.39% to 38.53%','28.45% to 37.36%','0.04249738','0.05830901']],
    ['eegImaginaryCoherency',['60.67%','58.21%','52.15% to 68.92%','48.70% to 66.96%','0.00050851','0.00105174']]
  ]){
    const result=repeatReport(key), html=estimates(result);
    for(const expectedText of expected)assert.ok(html.includes(expectedText),expectedText);
    assert.equal((html.match(/<svg /g)||[]).length,2);
    assert.doesNotMatch(html,/NaN|undefined|Infinity/);
    assert.equal(result.selectedMeasure,key);
    result.results[0].fmri.conditional95[1]=0;
    assert.notEqual(repeatReport().results[0].fmri.conditional95[1],0);
  }
});

test('Mismatched counts, malformed estimates and unknown measures are refused',()=>{
  for(const key of ['__proto__','alpha','wrong'])assert.throws(()=>repeatReport(key));
  for(const change of [x=>x.participants++,x=>x.sites['64Ch3T']--,
    x=>x.studies['desikan-full'].sessions++,x=>x.studies['destrieux-full'].edges--]){
    const source=structuredClone(evidence);
    change(source);
    assert.throws(()=>repeatReport('fmri',source));
  }
  const valid=repeatReport().results[0].fmri;
  for(const changed of [{withinMse:-1},{betweenMse:0},{contrast:0},{betweenMse:NaN},
    {conditional95:[0]},{conditional95:[.8,.3]},{conditional95:[0,Infinity]}])
    assert.throws(()=>checkContrast({...valid,...changed}));
  assert.equal(checkContrast({withinMse:2,betweenMse:1,contrast:-1,conditional95:[-2,0]}).contrast,-1);
});

if(process.env.FMRI_REPEAT_PRIVATE) test('All published values match both private Python aggregate replays',()=>{
  const published=repeatReport();
  for(const row of published.results){
    const path=join(process.env.FMRI_REPEAT_PRIVATE,row.atlas+'-report.json');
    const report=JSON.parse(readFileSync(path));
    assert.equal(published.protocol,report.protocol);
    assert.equal(report.sourceSha256,row.sha256);
    assert.equal(report.sessions,published.matchedSessions);
    assert.equal(report.people,published.participants);
    assert.equal(report.groups[published.repeated.center].repeatedPeople,published.repeated.people);
    assert.equal(report.groups[published.repeated.center].repeatSubsetSessions,published.repeated.sessions);
    for(const key of metrics)assert.deepEqual(row[key],report.equalEligibleGroupWeights[key]);
  }
});
