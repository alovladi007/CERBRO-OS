import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {CONNECTOME_CONTRASTS} from '../web/lib/connectome-contrasts-evidence.mjs';
import {sessionDistanceText} from '../web/lib/session-distance-evidence.mjs';
import {distanceComparison,distanceLinks,distanceScenarios,reconcileSessionDistance,sessionDistanceDigest,
  verifiedSessionDistance} from '../web/lib/session-distance.mjs';
import {enableSessionDistance,sessionPanels} from '../web/app/js/views/session-distance.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const original=read('docs/SESSION-DISTANCE-RESULTS.json');
const report=JSON.parse(original);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-12);

test('release is byte-identical to the full unmodified receipt and locked operator with all supporting sources',async()=>{
  const snapshot=await verifiedSessionDistance();
  assert.deepEqual(snapshot.report,report);
  assert.equal(snapshot.raw,sessionDistanceText);
  assert.equal(snapshot.raw,original.toString());
  assert.equal(hash(original),sessionDistanceDigest);
  assert.equal(report.planSha256,hash(read('docs/SESSION-DISTANCE-PLAN.md')));
  for(const [name,digest] of Object.entries(report.methodSha256))
    assert.equal(digest,hash(read((name.endsWith('.md')?'docs/':'scripts/')+name)),name);
  assert.match(report.attribution,/Wirsich et al\., Zenodo v1, CC BY 4.0/);
  assert.ok(distanceLinks.plan.includes(report.protocol+'/docs/SESSION-DISTANCE-PLAN.md'));
  assert.ok(distanceLinks.operator.endsWith('d1d2a91e8882da24aeb2193644ac2f9d09278c51/scripts/session_distance.py'));
  for(const link of Object.values(distanceLinks))
    assert.match(link,/^https:\/\/github\.com\/alovladi007\/CERBRO-OS\/blob\/[a-f0-9]{40}\//);
  assert.throws(()=>snapshot.report.primary.metrics.gain=1,TypeError);
  assert.doesNotMatch(snapshot.raw,/subjectId|personId|sessionKeys|participantRows|\.mat|\/workspace\/|individualScores/);
  for(const raw of [snapshot.raw.trim(),JSON.stringify(report),sessionDistanceText.replace('Wirsich','Unknown'),null])
    await assert.rejects(verifiedSessionDistance(raw));
});

test('same acquisition group, nested session-pair counts and primary decision are consistent',()=>{
  const {coverage:c,primary:a,patternSensitivity:b,permutation:p,screen}=report;
  assert.equal(c.triplets,23);
  assert.equal(c.dependentPairs,3*c.triplets);
  assert.equal(c.pairedSessions,c.sessions-c.twoSessionPeopleExcluded*2);
  assert.equal(c.priorPairs,c.dependentPairs+c.twoSessionPeopleExcluded);
  assert.equal(c.people,CONNECTOME_CONTRASTS.coverage.centers[report.acquisition].people);
  for(const [study,lower] of [[a,8],[b,7]]) {
    const {metrics:m,conditional95:ci,largestPair:h,errorsAfterAddingEeg:e}=study;
    near(m.gain,1-m.positionPlusEeg/m.position);
    near(m.absoluteDifference,m.position-m.positionPlusEeg);
    near(m.positionOverEqual,1-m.position/m.equal);
    near(m.eegOverEqual,1-m.positionPlusEeg/m.equal);
    assert.ok(ci.gain[0]<0 && ci.gain[1]>0 && m.gain<0 && m.eegOverEqual>0);
    assert.deepEqual(e,{lower,tied:0,higher:23-lower});
    for(const key of ['position','positionPlusEeg']) assert.deepEqual(h[key],{credits:12,predictedTies:0});
    near(h.equal.credits,c.triplets/3);
    assert.equal(h.equal.predictedTies,c.triplets);
    assert.equal(h.outOf,c.triplets);
    assert.equal(h.actualTies,0);
  }
  assert.equal(p.atLeast,7938);
  near((p.atLeast+1)/(p.draws+1),.39695);
  assert.deepEqual(screen,{positiveLowerBound:false,beatsEqual:true,permutation:false,passed:false});
  assert.equal(reconcileSessionDistance(report),true);
});

test('cross-release mismatches, leakage, arithmetical edits and decision drift fail verification',()=>{
  for(const alter of [
    x=>x.protocol='unknown',x=>x.license='unknown',x=>x.acquisition='64Ch7T',x=>x.atlas='destrieux',
    x=>x.files['eeg-fmri_connectomes_desikan.zip'].bytes++,x=>x.methodSha256['state_replay.py']='xyz',
    x=>x.methodSha256['connectome_sessions.py']='xyz',x=>x.coverage.triplets++,x=>x.coverage.edges++,
    x=>x.coverage.sessions++,x=>x.coverage.dependentPairs--,x=>x.coverage.eegBands.reverse(),
    x=>x.bootstrap.rejected++,x=>x.checks.heldTargetsAltered--,x=>x.checks.generated.excludeAllCopies=false,
    x=>x.checks.priorWithinMse.fmri=.12,x=>x.primary.metrics.gain=0,x=>x.primary.metrics.positionOverEqual=0,
    x=>x.primary.metrics.absoluteDifference*=-1,x=>x.primary.conditional95.gain.reverse(),
    x=>x.primary.individualScores=[],x=>x.primary.slopes.negative--,x=>x.primary.largestPair.position.credits=24,
    x=>x.primary.largestPair.equal.credits=8,x=>x.primary.errorsAfterAddingEeg.tied++,
    x=>x.patternSensitivity.metrics.equal=0,x=>x.patternSensitivity.conditional95.position[1]=NaN,
    x=>x.permutation.atLeast++,x=>x.permutation.quantiles.reverse(),x=>x.screen.beatsEqual=false,
    x=>x.screen.passed=true,x=>x.permutation.seed++
  ]) {
    const changed=structuredClone(report);
    alter(changed);
    assert.throws(()=>reconcileSessionDistance(changed),/Inconsistent/,String(alter));
  }
  const prior=structuredClone(CONNECTOME_CONTRASTS);
  prior.coverage.centers['64Ch3T'].sessions++;
  assert.throws(()=>reconcileSessionDistance(report,prior));
});

test('all four baseline and distance views preserve meaning, different units and available uncertainty',()=>{
  const percentages={primary:['−2.484%','+1.196%'],patternSensitivity:['−1.801%','+10.653%']};
  for(const scenario of Object.keys(distanceScenarios)) for(const [i,baseline] of ['position','equal'].entries()) {
    const choice=distanceComparison(report,scenario,baseline);
    assert.equal(choice.primary,scenario==='primary' && baseline==='position');
    assert.equal(choice.interval===null,baseline==='equal');
    const {summary,errors,pairResults,status}=sessionPanels(choice);
    assert.ok(summary.includes(percentages[scenario][i]));
    assert.ok(status.includes(percentages[scenario][i]));
    assert.equal(summary.includes('Point estimate only'),baseline==='equal');
    if(choice.primary) assert.ok(summary.includes('−14.729% to +2.884%'));
    if(scenario==='patternSensitivity' && !i) assert.ok(summary.includes('−16.135% to +4.612%'));
    for(const method of ['position','positionPlusEeg','equal']) {
      assert.ok(errors.includes(report[scenario].metrics[method].toFixed(9)));
      assert.ok(errors.includes(report[scenario].conditional95[method].map(x=>x.toFixed(9)).join(' to ')));
    }
    assert.equal((errors.match(/<circle/g)??[]).length,3);
    assert.equal((errors.match(/ · baseline/g)??[]).length,1);
    assert.match(pairResults,/7\.67 \/ 23/);
    assert.match(pairResults,/12 \/ 23/);
    assert.ok(pairResults.includes(report[scenario].errorsAfterAddingEeg.lower+' of 23'));
    assert.doesNotMatch(summary+errors+pairResults,/NaN|Infinity|undefined/);
  }
  for(const invalid of [null,{},['position'],'__proto__','foo',0]) {
    assert.throws(()=>distanceComparison(report,invalid,'equal'));
    assert.throws(()=>distanceComparison(report,'primary',invalid));
  }
});

test('interactive controls keep the primary screen fixed and fail closed on damaged selections or evidence',async()=>{
  const nodes=new Map();
  const get=id=>{
    if(!nodes.has(id)) nodes.set(id,{value:'',replaceChildren(){this.innerHTML='';}});
    return nodes.get(id);
  };
  const panel={querySelector:get};
  await enableSessionDistance(panel);
  const fixed=panel.innerHTML;
  assert.match(fixed,/7,938 of 19,999/);
  assert.match(fixed,/0\.39695/);
  assert.match(fixed,/Fixed primary checks · Did not pass/);
  assert.match(fixed,/69 comparisons/);
  assert.ok(fixed.includes(sessionDistanceDigest));
  assert.ok(Object.values(distanceLinks).every(url=>fixed.includes(url)));
  const measure=get('#sd-measure'),baseline=get('#sd-baseline');
  assert.equal(measure.value,'primary');
  assert.match(get('#sd-summary').innerHTML,/−2\.484%/);
  baseline.value='equal';
  baseline.onchange();
  assert.match(get('#sd-summary').innerHTML,/\+1\.196%/);
  measure.value='patternSensitivity';
  measure.onchange();
  assert.match(get('#sd-summary').innerHTML,/\+10\.653%/);
  assert.equal(panel.innerHTML,fixed);
  assert.equal(get('#sd-export').disabled,false);
  measure.value='other';
  measure.onchange();
  assert.equal(get('#sd-export').disabled,true);
  assert.equal(get('#sd-summary').innerHTML,'');
  await enableSessionDistance(panel,'invalid');
  assert.match(panel.innerHTML,/failed verification/);
  assert.doesNotMatch(panel.innerHTML,/sd-export|sd-gain/);
});
