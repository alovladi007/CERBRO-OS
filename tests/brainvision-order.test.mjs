import test from 'node:test';
import assert from 'node:assert/strict';
import { orderAudit } from '../web/lib/brainvision-order.mjs';
import { inventory, buildPlan, orderReview } from '../web/lib/brainvision.mjs';

test('Position controls cover every pair without changing the EEG protocol', () => {
  const results = inventory.contrasts.map(row => {
    const before = buildPlan({...row, commit:inventory.commit});
    const result = orderReview(row);
    assert.equal(result.decision, 'hold');
    assert.equal(result.scope, 'metadata-only');
    assert.equal(result.comparison.people, before.candidatePeople);
    assert.deepEqual(buildPlan({...row, commit:inventory.commit}), before);
    assert.doesNotMatch(JSON.stringify(result), /sub-|participant_id|\.eeg|\.vhdr|\.vmrk/);
    return result;
  });
  assert.equal(results.filter(r => r.disjointPositions).length, 7);
  const {comparison:eyes,fullPositions} = results[0];
  assert.deepEqual(fullPositions.eyesopen, Array(3).fill([60,0,0,0,0]));
  assert.deepEqual(fullPositions.eyesclosed, Array(3).fill([0,60,0,0,0]));
  assert.deepEqual(eyes.controls.session1, {correct:66,ties:0,trials:66});
  assert.equal(eyes.selection.retained.female, 15);
  assert.equal(eyes.selection.excluded.people, 27);
  for (const result of results.slice(7)) {
    const {controls,selection} = result.comparison;
    assert.equal(selection, undefined);
    assert.deepEqual(controls.session1, {correct:33,ties:1,trials:68});
    assert.deepEqual(controls.session3, {correct:66,ties:1,trials:68});
  }
});

test('Reject altered provenance, non-conserving votes, mixed cohorts and impossible rank tables', () => {
  for (const mutate of [
    s => s.commit = '', s => s.comparisonRelease.commit = '', s => s.sourceSha256['participants.tsv'] = '',
    s => s.decision = 'approved', s => s.scope = 'signals', s => s.fullPositions.music[0][3]++,
    s => s.fullPositions.music[0].reverse(), s => s.contrasts[0].tasks.reverse(),
    s => s.contrasts[0].positions[0].reverse(), s => s.contrasts[0].people--,
    s => s.contrasts[0].controls.session1.trials--, s => s.contrasts[0].controls.session3.correct--,
    s => s.contrasts[0].controls.session3.ties++, s => s.contrasts[0].selection.retained.female = 2,
    s => s.contrasts[0].selection.excluded.meanAgeYears = -1,
  ]) {
    const source = structuredClone(orderAudit);
    mutate(source);
    assert.throws(() => orderReview(inventory.contrasts[0], source));
  }
});
