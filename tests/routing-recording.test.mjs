import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeRouting, parseRouting} from '../web/lib/routing-recording.mjs';

function fixture(flat = false) {
  const a = i => Math.sin(0.73*i*i) + Math.cos(0.1*i);
  const b = i => Math.cos(0.21*i*i) - Math.sin(0.3*i);
  return ['sample,ref_A,ref_B,dev_A,dev_B',
    ...Array.from({length:320}, (_, i) => [i,a(i),b(i),flat ? 0 : b(i-5),a(i+2)].join(','))].join('\n');
}

test('a synchronized swap with delays in both directions is inverted', () => {
  const {report:r, labels} = analyzeRouting(fixture(), 160);
  assert.deepEqual(labels, ['A','B']);
  assert.deepEqual(r.mapping, [
    {device:1, reference:2, delaySamples:5, delayMs:31.25},
    {device:2, reference:1, delaySamples:-2, delayMs:-12.5},
  ]);
  assert.equal(r.correctedRmseUv, 0);
  assert.ok(r.rawRmseUv > 1);
  assert.equal(r.unresolved, 0);
  assert.doesNotMatch(JSON.stringify(r), /ref_A|dev_A/);
});

test('missing or ambiguous channels cannot be reported as a correction', () => {
  const {report:r} = analyzeRouting(fixture(true),128);
  assert.equal(r.unresolved,1);
  assert.equal(r.correctedRmseUv,null);
  assert.equal(r.mapping[0].delayMs,null);
});

test('paired input rejects gaps, wrong header order, malformed rows and sampling errors', () => {
  const f = fixture();
  for (const value of ['', f.replace('dev_A','dev_X'), f.replace('ref_A','ref_<A>'),
    f.replace('\n42,','\n43,'), f.replace('\n5,','\n5,,'), f.replace('0,1,','0,,'),
    f.replace('\n2,','\n2,NaN'), f.slice(0, f.indexOf('\n100,'))]) assert.throws(() => parseRouting(value));
  for (const v of [null,0,1.5,250000,NaN,Infinity]) assert.throws(() => analyzeRouting(f,v));
});

test('the experimental method is opt-in and keeps the same RMSE interval and column privacy', () => {
  const f = fixture();
  const original = analyzeRouting(f,160);
  assert.deepEqual(original,analyzeRouting(f,160,'absolute'));
  const {report:r} = analyzeRouting(f,160,'relative');
  assert.match(r.method,/Experimental relative/);
  assert.doesNotMatch(JSON.stringify(r),/ref_A|dev_B/);
  assert.equal(r.correctedRmseUv,0);
  assert.equal(r.rawRmseUv,original.report.rawRmseUv);
  assert.deepEqual(r.mapping,original.report.mapping);
  const flat = analyzeRouting(fixture(true),128,'relative').report;
  assert.equal(flat.unresolved,1);
  assert.equal(flat.rawRmseUv,null);
  assert.equal(flat.correctedRmseUv,null);
  assert.throws(()=>analyzeRouting(f,160,'unknown'),/rule/);
  const short=f.slice(0,f.lastIndexOf('\n'));
  assert.doesNotThrow(()=>analyzeRouting(short,160));
  assert.throws(()=>analyzeRouting(short,160,'relative'),/divisible/);
});
