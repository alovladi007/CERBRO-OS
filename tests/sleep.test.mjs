import test from 'node:test';
import assert from 'node:assert/strict';
import {spectrum,openNight} from '../web/lib/sleep-epoch.mjs';
import {pairs} from '../web/lib/sleep-pairs.mjs';

test('Public Sleep Cassette allowlist covers exactly 153 unique pairs',async()=>{
  assert.equal(pairs.size,153);
  const all=new Set([...pairs].flat());
  assert.equal(all.size,306);
  for(const value of all)assert.match(value,/^[0-9a-f]{64}$/);
  await assert.rejects(openNight([]),/matching hypnogram/);
  await assert.rejects(openNight([new Blob([new Uint8Array(3000)]),new Blob([new Uint8Array(514)])]),/Checksums/);
});

test('Periodic Welch integration preserves calibrated power for every sleep band',()=>{
  for(const [i,f] of [2,6,10,14,20,38].entries()){
    const samples=Float64Array.from({length:3000},(_,k)=>12+2*Math.cos(2*Math.PI*f*k/100));
    const r=spectrum(samples);
    assert.ok(Math.abs(r[i].power-2)<1e-10);
    assert.ok(Math.abs(r[i].fraction-1)<1e-10);
    assert.ok(Math.abs(r[i].log-Math.log10(2))<1e-10);
  }
  assert.throws(()=>spectrum([0,0]));
  assert.throws(()=>spectrum(Array(3000).fill(NaN)));
});
