import test from 'node:test';
import assert from 'node:assert/strict';
import {compareRouting} from '../web/lib/eeg-routing.mjs';

function signals(n = 800) {
  let seed = 1729;
  return Array.from({length: 4}, () => Float64Array.from({length: n}, () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return 100 * seed / 2**32 - 50;
  }));
}

test('reports the direction of a permutation and signed sample delays', () => {
  const ref = signals();
  const shifted = (row, d) => row.map((v,i) => row[i-d] ?? 0);
  const candidate = [ref[1], ref[0], shifted(ref[2], 5), shifted(ref[3], -8)];
  const result = compareRouting(ref, candidate);
  assert.deepEqual(result.mapping, [
    {channel: 1, delay: 0}, {channel: 0, delay: 0},
    {channel: 2, delay: 5}, {channel: 3, delay: -8},
  ]);
  assert.ok(result.rawRmse > 0);
  assert.equal(result.correctedRmse, 0);
  assert.equal(compareRouting(ref, ref).rawRmse, 0);
  assert.deepEqual(compareRouting(ref, candidate.map(row => row.map(v => 2 * v + 5))).mapping,
    result.mapping);
});

test('ambiguous wiring and flat channels abstain, skipping both error summaries', () => {
  const ref = signals();
  const candidate = [ref[1], ref[1], new Float64Array(800), ref[3]];
  const result = compareRouting(ref, candidate);
  assert.deepEqual(result.mapping, [null, null, null, {channel: 3, delay: 0}]);
  assert.equal(result.rawRmse, null);
  assert.equal(result.correctedRmse, null);
  assert.deepEqual(compareRouting(candidate, candidate).mapping, result.mapping);
});

test('requires bounded finite synchronized streams', () => {
  const ref = signals();
  for (const bad of [[], ref.slice(1), signals(9000), signals(10), [null], Array(4).fill(Array(800))]) {
    assert.throws(() => compareRouting(ref, bad));
  }
  ref[1][0] = Infinity;
  assert.throws(() => compareRouting(ref, ref));
});
