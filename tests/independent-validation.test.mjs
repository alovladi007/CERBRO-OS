import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evaluateTwin} from '../web/lib/device-twin.mjs';
import {pairedScreen} from '../web/lib/research-tools.mjs';
const reference=JSON.parse(readFileSync(new URL('./fixtures/stabilization-reference.json',import.meta.url)));
test('affine calibration and held-out residuals agree with scipy linregress and numpy',()=>{
  const fit=evaluateTwin(reference.calibration.input);
  for(const k of ['gain','offset','rms','peak']) assert.ok(Math.abs(fit[k]-reference.calibration[k])<1e-12,k);
  assert.equal(fit.passed,fit.peak<=reference.calibration.input.tolerance);
});
test('paired screening agreement matches independent sklearn Cohen kappa',()=>{
  const result=pairedScreen(reference.agreement.records);
  assert.ok(Math.abs(result.kappa-reference.agreement.kappa)<1e-12);
});
