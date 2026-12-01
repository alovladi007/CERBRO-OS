import test from 'node:test';
import assert from 'node:assert/strict';
import { replayRecording } from '../web/lib/recording-replay.mjs';

const fixture = {"channels":["C3","C4"],"unit":"µV","rows":[[0,0,0],[4,1,1],[8,5,0],[12,4,1],[16,0,0]],"baseline":{"version":"reference","delaySamples":0,"weights":[1,0]},"candidate":{"version":"swapped","delaySamples":0,"weights":[0,1]},"tolerance":1};
test('channel reassignment localizes the mismatching interval', () => {
  const result = replayRecording(fixture);
  assert.equal(result.failures, 2);
  assert.deepEqual(result.intervals, [{ startIndex: 2, endIndex: 3, startMs: 8, endMs: 12 }]);
});
test('identical configuration agrees and causal delay skips warmup', () => {
  const input = structuredClone(fixture);
  input.candidate = structuredClone(input.baseline);
  assert.equal(replayRecording(input).passed, true);
  input.candidate.delaySamples = 1;
  const result = replayRecording(input);
  assert.equal(result.compared, 4);
  assert.equal(result.failures, 2);
});
test('rejects nonmonotonic times', () => {
  const input = structuredClone(fixture);
  input.rows[1][0] = 0;
  assert.throws(() => replayRecording(input), /timestamps/);
});
