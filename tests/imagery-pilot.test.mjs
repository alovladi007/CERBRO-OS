import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {checkedPilot,pilotDigest,pilotText,reconcilePilot} from '../web/lib/imagery-pilot.mjs';
import {pilotFigure,pilotContrast} from '../web/app/js/views/motor-imagery.mjs';
import {evidence as larger} from '../web/lib/motor-imagery-evidence.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12);

test('the installed pilot is byte-identical to the released Python aggregate and matches its frozen design',async()=>{
  const file=read('docs/IMAGERY-PILOT-RESULTS.json');
  assert.deepEqual(file,Buffer.from(pilotText));
  assert.equal(hash(file),pilotDigest);
  const result=JSON.parse(pilotText);
  assert.equal(result.planSha256,hash(read('docs/IMAGERY-PILOT-PLAN.md')));
  for(const path of ['imagery_pilot.py','imagery_pilot_source.py'])
    assert.equal(result.codeSha256[path],hash(read('scripts/'+path)));
  const summary=await checkedPilot();
  assert.equal(summary.trainingTrials,270);
  assert.equal(summary.testTrials,90);
  assert.equal(larger.files,327);
  assert.equal(larger.testTrials,1918);
  assert.equal(larger.test,43);
  assert.deepEqual(larger.models.post.confusion,[[555,416],[401,546]]);
  assert.ok(!Object.hasOwn(larger,'matched'));
});

test('recalculate both cue recalls, the pooled score and exact measured paired counts on identical support',async()=>{
  const {models,pairs}=await checkedPilot();
  for(const [name,left,right] of [['postCue',8,45],['preCue',21,35],['cueHistory',31,34]]) {
    const score=models[name];
    assert.deepEqual(score.support,[45,45]);
    assert.deepEqual(score.confusion,[[left,45-left],[45-right,right]]);
    assert.deepEqual(score.recall,[left/45,right/45]);
    assert.equal(score.correct,left+right);
    close(score.balancedAccuracy,(left+right)/90);
    assert.equal(score.predictedRight,45-left+right);
  }
  for(const [name,corrected,lost,both,neither] of [['preCue',12,15,41,22],['cueHistory',13,25,40,12]]) {
    const row=pairs[name];
    assert.deepEqual([row.corrected,row.lost,row.bothCorrect,row.bothWrong],[corrected,lost,both,neither]);
    assert.equal(corrected+lost+both+neither,90);
    assert.equal(row.net,corrected-lost);
    close(row.change,(corrected-lost)/90);
  }
});

test('reject shifted eligibility, changing plans, unsupported controls and impossible decision overlap',()=>{
  for (const mutate of [
    r=>r.planSha256='0'.repeat(64), r=>r.input.testPeople=43, r=>r.input.runs.pop(),
    r=>r.input.archiveBytes++, r=>r.checks.annotations--,r=>r.checks.featureTolerance=1e-7,
    r=>r.checks.independentReadersAgree=false, r=>r.checks.reproducesArchive=false,
    r=>r.checks.spectralDecisionsAgree=false, r=>r.checks.featureComparisons--,
    r=>r.historical.trainingTrials--, r=>r.matched.testTrials--,r=>r.matched.supported=false,
    r=>r.historical.confusion.reverse(), r=>r.matched.postCue.confusion[1]=[false,45],
    r=>r.matched.cueHistory.confusion[0][0]++, r=>r.matched.preCue.confusion.push([0,0]),
    r=>r.matched.postCue.balancedAccuracy=NaN, r=>r.matched.cueHistory.recall[0]+=.0001,
    r=>r.matched.postMinusHistory.balancedAccuracyChange*=-1,
    r=>r.matched.postMinusPre.improved++, r=>r.matched.postMinusHistory.lost--,
    r=>Object.assign(r.matched.postMinusHistory,{improved:1,lost:13}),
    r=>Object.assign(r.matched.postMinusPre,{improved:30,lost:33})
  ]){
    const data=JSON.parse(pilotText);
    mutate(data);
    assert.throws(()=>reconcilePilot(data));
  }
});

test('withhold altered, reserialized and substituted pilot bytes even when arithmetic remains possible',async()=>{
  const alternate=pilotText.replace('"improved": 13','"improved": 14').replace('"lost": 25','"lost": 26');
  assert.equal(reconcilePilot(JSON.parse(alternate)).pairs.cueHistory.corrected,14);
  for(const data of [alternate,pilotText.replace('1.0\n','1.00\n'),pilotText.trim(),null,'',
    JSON.stringify(larger),pilotText.replace('Schalk','Other1')])
    await assert.rejects(checkedPilot(data));
});

test('interactive chart labels match the denominator and the all-trial contrasts remain distinct',async()=>{
  const data=await checkedPilot();
  for(const [key,expected] of [['balanced',[53,56,65]],['left',[8,21,31]],['right',[45,35,34]]]){
    const html=pilotFigure(data,key), n=key==='balanced'?90:45;
    const bars=Array.from(html.matchAll(/data-pilot-bar="(\w+)"[^>]+width="([\d.]+)%"/g));
    assert.equal(bars.length,3);
    expected.forEach((hits,i)=>{
      assert.ok(html.includes(hits+' of '+n+' correct'));
      assert.ok(html.includes((100*hits/n).toFixed(2)+'%'));
      close(+bars[i][2],100*hits/n);
    });
  }
  assert.match(pilotContrast(data,'preCue'),/−3.33 percentage points.*same 90 trials/);
  assert.match(pilotContrast(data,'cueHistory'),/−13.33 percentage points.*same 90 trials/);
  assert.throws(()=>pilotContrast(data,'postCue'));
  assert.throws(()=>pilotFigure(data,'__proto__'));
});
