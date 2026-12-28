import test from 'node:test';
import assert from 'node:assert/strict';
import { inventory, discrepancyReview, buildPlan } from '../web/lib/brainvision.mjs';
import { audit } from '../web/lib/brainvision-audit.mjs';

test('All ten reviews preserve the pinned cohort, keep the hold and contain no person or file paths', () => {
  for (const row of inventory.contrasts) {
    const plan = buildPlan({ ...row, commit: inventory.commit });
    const review = discrepancyReview(row);
    assert.equal(review.comparison.people.noFlags, plan.candidatePeople);
    assert.equal(review.decision, 'hold');
    assert.equal(review.scope, 'metadata-only');
    assert.doesNotMatch(JSON.stringify(review), /sub-|\.eeg|\.vhdr|\.vmrk/);
    assert.equal(plan.status, 'review-required');
  }
  const eyes = discrepancyReview(inventory.contrasts[0]);
  assert.deepEqual(eyes.comparison.people, {channelOnly:27, sizeOnly:0, both:0, noFlags:33});
  assert.equal(eyes.comparison.typeOnlyDisagreement, 80);
  assert.equal(eyes.comparison.totalDisagreement, 1);
  assert.equal(eyes.sizes.length, 0);
  const other = discrepancyReview(inventory.contrasts.at(-1));
  assert.equal(other.comparison.people.both, 1);
  assert.equal(other.comparison.bothFlags, 0);
  assert.equal(other.sizes.length, 2);
});

test('Reject mixed releases, contradictory flag totals and altered clearance', () => {
  for (const edit of [r => r.commit = '', r => r.decision = 'ready', r => r.scope = 'signals',
      r => r.contrasts[0].people.both++, r => r.contrasts[0].bothFlags++,
      r => r.contrasts[0].totalDisagreement++, r => r.contrasts[0].tasks.reverse(),
      r => r.sizeExceptions[0].task = 'eyesclosed', r => r.expectedSignalBytes--]) {
    const copy = structuredClone(audit);
    edit(copy);
    assert.throws(() => discrepancyReview(inventory.contrasts[0], copy));
  }
});
