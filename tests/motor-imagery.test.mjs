import test from 'node:test';
import assert from 'node:assert/strict';
import { trials, eligible, evaluate, matches } from '../web/lib/motor-imagery.mjs';
import { evidence } from '../web/lib/motor-imagery-evidence.mjs';

test('Unilateral cues respect event boundaries, preceding instruction, and amplitude gates',()=>{
  const local=[20,10].map(a=>Float64Array.from({length:3200},(_,i)=>a*Math.sin(2*Math.PI*i/16)));
  const events=[[0,640,'T0'],[640,640,'T1'],[1280,640,'T0'],[1920,640,'T2']];
  const audit={cues:0,timing:0,amplitude:0};
  const rows=trials({local,events},4,audit);
  assert.deepEqual(rows.map(r=>r.sequence),[[0,1],[-1,2]]);
  assert.ok(Math.abs(rows[0].post[0]-Math.log10(4))<1e-8);
  local[0][820]=1000;
  assert.deepEqual(trials({local,events},4,audit),[rows[1]]);
  assert.equal(audit.amplitude,1);
  events.at(-1)[1]=400;
  assert.deepEqual(trials({local,events},4,audit),[]);
  assert.equal(audit.timing,1);
  assert.throws(()=>trials({local,events},6,audit),/Wrong imagery run/);
});

test('Cross-participant and personalized decoders keep the final run separate',()=>{
  const person=direction=>[4,8,12].flatMap(run=>[-1,1].flatMap(label=>Array.from({length:3},(_,i)=>({
    run,label,post:[direction*label,0,0],pre:[0,0,0],sequence:[0,i]
  }))));
  assert.ok(eligible(person(1)));
  assert.ok(!eligible(person(1).slice(1)));
  const train=Array.from({length:30},()=>person(1)),test=Array.from({length:20},()=>person(-1));
  const {models}=evaluate(train,test);
  assert.equal(models.frozen.balancedAccuracy,0);
  assert.equal(models.personal.balancedAccuracy,1);
  assert.equal(models.pre.balancedAccuracy,.5);
  assert.throws(()=>evaluate(train,test.slice(1)),/Insufficient/);
});

test('A partial report or altered replay never counts as a match',()=>{
  const report=structuredClone(evidence);
  assert.ok(matches(report,evidence));
  assert.ok(!matches({},evidence));
  report.power.pre[0][0]+=.01;
  assert.ok(!matches(report,evidence));
  report.power=evidence.power;
  delete report.models.sequence;
  assert.ok(!matches(report,evidence));
});
