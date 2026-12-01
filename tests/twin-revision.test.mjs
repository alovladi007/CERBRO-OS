import test from 'node:test';
import assert from 'node:assert/strict';
import { registerTwin, qualify } from '../web/lib/twin-revision.mjs';

const calibrations = [{"device":"Synthetic bench 01","firmware":"1.0","channel":"L","unit":"uV","calibration":{"session":"A","pairs":[[-2,-4],[0,0],[2,4]]},"validation":{"session":"B","pairs":[[-1,-2],[0,0],[1,2]]},"tolerance":0.1},{"device":"Synthetic bench 01","firmware":"1.0","channel":"R","unit":"uV","calibration":{"session":"A","pairs":[[-2,-6],[0,0],[2,6]]},"validation":{"session":"B","pairs":[[-1,-3],[0,0],[1,3]]},"tolerance":0.1}];
const measurement = {"device":"Synthetic bench 01","firmware":"1.0","session":"C","channels":[{"name":"L","unit":"uV","rows":[[0,-1,-2],[5,0,0],[10,1,2]]},{"name":"R","unit":"uV","rows":[[0,-1,-3],[5,0,0],[10,1,2]]}]};
test('frozen multichannel revision reproduces a localized qualification failure', async () => {
  const twin = await registerTwin(calibrations);
  const result = qualify(twin,measurement);
  assert.equal(result.passed,false);
  assert.equal(result.traces[0].failures,0);
  assert.equal(result.traces[1].points[2].residual,-1);
  assert.equal(result.traces[1].points[2].ms,10);
  assert.deepEqual(qualify(await registerTwin(JSON.parse(JSON.stringify(calibrations))),measurement),result);
});
test('changing firmware creates a different revision and rejects stale sessions', async () => {
  const twin = await registerTwin(calibrations);
  const next = await registerTwin(calibrations.map(c => ({...c, firmware:'2'})));
  assert.notEqual(next.revision,twin.revision);
  assert.throws(() => qualify(next,measurement),/firmware/);
  assert.throws(() => qualify(twin,{...measurement,session:'A'}),/fresh/);
});
test('an exact prediction outside the calibrated range fails qualification', async () => {
  const run = structuredClone(measurement);
  run.channels[0].rows = [[0,3,6]];
  const result = qualify(await registerTwin(calibrations),run);
  assert.equal(result.traces[0].points[0].outside,true);
  assert.equal(result.traces[0].failures,1);
});
