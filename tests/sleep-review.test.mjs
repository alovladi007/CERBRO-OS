import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256 } from '../web/lib/science.mjs';
import { makeReview, checkReview, sleepReview, replayMatrix, COHORTS, SCOPES, MODELS } from '../web/lib/sleep-review.mjs';

const primary = {cohort:'telemetry', scope:'full', model:'combined', stage:1};

test('every sleep analysis replays from the release and round trips deterministically', async () => {
  const hashes = new Set();
  for (const cohort of Object.keys(COHORTS)) for (const scope of Object.keys(SCOPES))
    for (const model of Object.keys(MODELS)) for (let stage=0; stage<5; stage++) {
      const recipe = {cohort, scope, model, stage};
      const bundle = await makeReview(recipe);
      assert.deepEqual(await checkReview(JSON.stringify(bundle)), bundle);
      assert.deepEqual(await makeReview(recipe), bundle);
      const {exclusions: e} = bundle.source;
      assert.equal(e.original - e.unknown - e.movement - e.amplitude - e.outsideContext, bundle.result.epochs);
      hashes.add(bundle.sha256);
    }
  assert.equal(hashes.size, 80);
  const main = sleepReview(primary);
  assert.equal(main.result.epochs, 39835);
  assert.equal(main.result.matched - sleepReview({...primary, model:'eeg'}).result.matched, 644);
  assert.equal((main.result.macroF1 * 100).toFixed(2), '67.45');
  assert.equal(sleepReview({...primary, cohort:'cassette'}).result.epochs, 408916);
});

test('a reviewer never accepts a self-consistent edit or unlisted metadata', async () => {
  const data = await makeReview(primary);
  const canonical = v => Array.isArray(v) ? v.map(canonical) :
    v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
  for (const change of [
    d => d.matrix[0][0]++, d => d.source.exclusions.unknown--, d => d.source.protocol = 'edited',
    d => d.result.accuracy = 1, d => d.comment = '<img src=x>', d => d.recipe.stage = 9,
    d => d.recipe.scope = '__proto__', d => d.recipe.cohort = 'constructor', d => d.schema = 'other'
  ]) {
    const mutated = structuredClone(data);
    change(mutated);
    delete mutated.sha256;
    mutated.sha256 = await sha256(JSON.stringify(canonical(mutated)));
    await assert.rejects(checkReview(JSON.stringify(mutated)));
  }
  for (const bad of ['null','{','[]',' '.repeat(32769)]) await assert.rejects(checkReview(bad));
  const reordered = Object.fromEntries(Object.entries(data).reverse());
  assert.deepEqual(await checkReview(JSON.stringify(reordered)), data);
  assert.deepEqual(await makeReview(primary), data);
});

test('precision is undefined for a never-predicted stage and missed ratings receive zero F1', () => {
  const m = Array.from({length:5}, () => [0,0,0,0,10]);
  const r = replayMatrix(m);
  assert.equal(r.stages[0].precision, null);
  assert.equal(r.stages[0].f1, 0);
  assert.equal(r.kappa, 0);
  assert.equal(r.errors, 40);
  for (const bad of [null, [], m.slice(1), [...m.slice(0,4),[0,0,0,0,0]],
    [...m.slice(0,4),[1,2,3,4,-1]], [...m.slice(0,4),[1,2,3,4,1.2]]]) assert.throws(() => replayMatrix(bad));
});
