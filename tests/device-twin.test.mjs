import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTwin } from '../web/lib/device-twin.mjs';

const fixture = {"device":"Synthetic bench","firmware":"1.0","channel":"A","unit":"µV","tolerance":0.1,"calibration":{"session":"bench-1","pairs":[[-2,-3],[0,1],[2,5]]},"validation":{"session":"bench-2","pairs":[[-1,-1],[0,1],[1,3.05]]}};
test('recovers gain and offset and detects a held-out regression', () => {
  const input = structuredClone(fixture);
  const result = evaluateTwin(input);
  assert.equal(result.gain, 2); assert.equal(result.offset, 1); assert.equal(result.passed, true);
  input.validation.pairs[1][1] += 1;
  assert.equal(evaluateTwin(input).passed, false);
  assert.equal(evaluateTwin(input).worstIndex, 1);
});
test('rejects extrapolation, constant calibration and reused identifiers', () => {
  const input = structuredClone(fixture);
  input.validation.pairs[0] = [3, 7];
  assert.equal(evaluateTwin(input).outsideRange, 1);
  assert.equal(evaluateTwin(input).passed, false);
  input.validation.session = input.calibration.session;
  assert.throws(() => evaluateTwin(input), /separate/);
  input.validation.session = 'held-out';
  input.calibration.pairs = [[0,0],[0,0],[0,0]];
  assert.throws(() => evaluateTwin(input), /vary/);
});
