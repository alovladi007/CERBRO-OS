import test from 'node:test';
import assert from 'node:assert/strict';
import { pairedEvidence } from '../web/lib/brainvision.mjs';

const primary = {informativePairs:2, accuracy:0.7, bootstrap95:[0.5,0.9], pairedTwoSidedP:0.5};

test('Reconstruct paired outcomes from two class totals and validate exact tails', () => {
  assert.deepEqual(pairedEvidence([[4,1],[2,3]],5,primary),
    {bothCorrect:2, bothWrong:0, oneCorrect:3, pairedTwoSidedP:0.5});
  const unanimous = {informativePairs:6, accuracy:1, bootstrap95:[1,1], pairedTwoSidedP:0.03125};
  assert.equal(pairedEvidence([[6,0],[0,6]],6,unanimous).bothCorrect, 6);
  const allTied = {informativePairs:0, accuracy:0.5, bootstrap95:[0.5,0.5], pairedTwoSidedP:1};
  assert.equal(pairedEvidence([[5,0],[5,0]],5,allTied).oneCorrect, 5);
  const mixed = {informativePairs:8, accuracy:0.75, bootstrap95:[0.5,1], pairedTwoSidedP:74/256};
  assert.equal(pairedEvidence([[6,2],[2,6]],8,mixed).bothWrong, 2);
});

test('Reject impossible pair allocations and misleading p-values despite plausible accuracy', () => {
  for (const change of [{pairedTwoSidedP:0.02},{informativePairs:1},{informativePairs:3},
      {informativePairs:2.5},{informativePairs:6},{bootstrap95:[0.3,0.9]},{accuracy:0.71}]) {
    assert.throws(() => pairedEvidence([[4,1],[2,3]],5,{...primary,...change}));
  }
  assert.throws(() => pairedEvidence([[5,0],[3,2]],5,{...primary,informativePairs:4}));
  assert.throws(() => pairedEvidence([[13,0],[13,0]],13,
    {informativePairs:0,accuracy:0.5,bootstrap95:[0.5,0.5],pairedTwoSidedP:1}));
});
