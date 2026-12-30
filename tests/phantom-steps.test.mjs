import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {auditWalkingSteps,detectSteps,readSteps} from '../web/lib/phantom-steps.mjs';

test('the exact offline report includes misses, extra detections and other digital changes',async()=>{
  const {text,report:r}=await readSteps();
  assert.equal(text,readFileSync(new URL('../docs/PHANTOM-STEPS-RESULTS.json',import.meta.url),'utf8'));
  assert.equal(r.allSteps.matched+r.allSteps.missed,r.allSteps.edges);
  assert.equal(r.primary.extra,816);
  assert.equal(r.allSteps.clean,0);
  assert.equal(r.unmodified.detections,206);
  assert.equal(Object.values(r.otherChanges).reduce((n,c)=>n+c.flagged,0),18);
  await assert.rejects(readSteps(text.replace('19638','10638')));
  await assert.rejects(readSteps(text.trim()));
});

test('adjacent means retain polarity, both valid boundaries and strict threshold behavior',()=>{
  const x=new Float64Array(1024).fill(10),y=x.slice();
  y.fill(-15,128,896);
  assert.deepEqual(detectSteps(y,x,24),[{sample:128,sign:-1},{sample:896,sign:1}]);
  assert.deepEqual(detectSteps(y,x,25),[]);
  assert.deepEqual(detectSteps(y.map(v=>v+100),x,24),detectSteps(y,x,24));
  y[120]=NaN;
  assert.throws(()=>detectSteps(y,x,1));
  assert.throws(()=>detectSteps(x,x,-1));
  assert.throws(()=>detectSteps(x.slice(1),x,2));
});

test('a cancelled or unrecognized Walking file supplies no verification',async()=>{
  const stop=new AbortController();
  stop.abort();
  await assert.rejects(auditWalkingSteps(new ArrayBuffer(10),{signal:stop.signal}),{name:'AbortError'});
  await assert.rejects(auditWalkingSteps(new ArrayBuffer(2256426)));
});

test('the original Walking file independently reproduces step and specificity counts',{
  skip:!process.env.PHANTOM_NPZ
},async()=>{
  const raw=Uint8Array.from(readFileSync(process.env.PHANTOM_NPZ)).buffer;
  const result=await auditWalkingSteps(raw);
  assert.deepEqual(result,{scenarios:96,matched:182,extra:19638,baseline:206});
  const stop=new AbortController();
  await assert.rejects(auditWalkingSteps(raw,{signal:stop.signal,onProgress:()=>stop.abort()}),{name:'AbortError'});
});
