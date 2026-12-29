import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readPhantomShift, reconcilePhantomShift, PHANTOM_SHIFT_SHA256} from '../web/lib/phantom-shift-evidence.mjs';
import {auditWalkingTransfer, WALKING_BYTES} from '../web/lib/phantom-shift-audit.mjs';
import {walkingHash, reference} from '../web/lib/phantom-replay.mjs';

const published=readFileSync(new URL('../docs/PHANTOM-SHIFT-RESULTS.json',import.meta.url),'utf8');
const hash=raw=>createHash('sha256').update(raw).digest('hex');

test('bundled evidence is byte-identical, frozen and consistent with the original replay',async () => {
  const evidence=await readPhantomShift(), r=evidence.report;
  assert.equal(evidence.text,published);
  assert.equal(evidence.sha256,hash(published));
  assert.equal(evidence.sha256,PHANTOM_SHIFT_SHA256);
  assert.deepEqual(r,JSON.parse(published));
  assert.equal(r.memberSha256['Walking.npz'],walkingHash);
  assert.equal(r.original.revision,reference.revision);
  assert.deepEqual(r.original.excess,reference.samples_over_limit);
  assert.equal(r.protocolSha256,hash(readFileSync(new URL('../docs/PHANTOM-SHIFT-PLAN.md',import.meta.url))));
  assert.equal(r.scriptSha256,hash(readFileSync(new URL('../scripts/phantom_shift.py',import.meta.url))));
  assert.equal(new TextEncoder().encode(evidence.text).length,evidence.text.length);
  assert.throws(()=>{r.stress.families.step.exact=12;},TypeError);
  assert.equal(r.transfer.Walking.adjusted.excess,14102);
  assert.equal(r.stress.unmodified.dc,5);
  assert.equal(r.stress.families.step.exact,0);
  assert.equal(r.stress.families.step.wrongChannels,12);
  assert.equal(r.stress.families.delay.exact,12);
  assert.equal(r.stress.families.swap.exact,18);
});

test('file verification rejects altered wording, reformatting and incorrect values',async () => {
  for (const raw of [null,{},published.trim(),JSON.stringify(JSON.parse(published)),
    published.replace('Walking','Talkinx'),published.replace('14102','14103')]) {
    await assert.rejects(readPhantomShift(raw),/verification failed/);
  }
});

test('exposure, original pin, error summaries and controlled scenario accounting fail closed',() => {
  for (const edit of [
    r=>r.measuredSamples++,r=>r.prefixFrames--,r=>r.channels.reverse(),
    r=>r.original.excess[0]--,r=>r.original.reproduced=false,r=>r.original.peakUv[0]++,
    r=>r.transfer.Eyes.raw.excess++,r=>r.transfer.Brain.raw.windowRmseUv[0]++,
    r=>r.transfer.Walking.adjusted.channelRmseUv[2]++,r=>r.transfer.Walking.raw.windowExcess[1]--,
    r=>r.transfer.Walking.startupOffsetUv[0]=Infinity,r=>r.limits.shapeUvSquared=-1,
    r=>r.stress.unmodified.byWindow[1].dc.push('A6'),r=>r.stress.unmodified.byWindow[0].startSeconds++,
    r=>r.stress.families.delay.both++,r=>r.stress.families.swap.exact--,r=>r.stress.families.flat.scenarios--,
    r=>r.stress.families.gain.missed++,r=>r.stress.families.step.wrongChannels--,
    r=>r.stress.alteredWindows--,r=>r.stress.unchangedPersistentBiasWindows--,
  ]) {
    const copy=JSON.parse(published);
    edit(copy);
    assert.throws(()=>reconcilePhantomShift(copy),/verification failed/);
  }
});

test('cancellation and the original Walking digest gate precede any diagnostic result',async () => {
  const stop=new AbortController();
  stop.abort();
  await assert.rejects(auditWalkingTransfer(new ArrayBuffer(1),{signal:stop.signal}),{name:'AbortError'});
  for (const size of [12,WALKING_BYTES,WALKING_BYTES+1]) {
    await assert.rejects(auditWalkingTransfer(new ArrayBuffer(size)),/Walking\.npz/);
  }
});

test('optional independent scalar replay on the actual 30-second Walking segment', {
  skip:!process.env.PHANTOM_NPZ,
}, async () => {
  const bytes=Uint8Array.from(readFileSync(process.env.PHANTOM_NPZ));
  const progress=[];
  const result=await auditWalkingTransfer(bytes.buffer,{onProgress:(n,total)=>progress.push([n,total])});
  assert.equal(hash(bytes),walkingHash);
  assert.deepEqual(result,{reproduced:true,scenarios:22,controls:5,adjustedExcess:14102});
  assert.deepEqual(progress,Array.from({length:27},(_,i)=>[i+1,27]));
  const controller=new AbortController();
  await assert.rejects(auditWalkingTransfer(bytes.buffer,{
    signal:controller.signal,onProgress:(n,total)=>{ if (n===total) controller.abort(); },
  }),{name:'AbortError'});
});
