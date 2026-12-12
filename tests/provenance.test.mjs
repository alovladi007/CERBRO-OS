import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../web/app/js/provenance.mjs';
import {sha256} from '../web/lib/science.mjs';
test('hash-only provenance binds exact data and options without retaining rows', async()=>{
  const input={rows:[['synthetic-participant',43]],options:{cutoff:6}};
  const result={count:1};
  const a=await createRun('example',input,result,{fingerprintOnly:true,methodVersion:'example-v1',summary:{cutoff:6},resultData:{private:'synthetic-participant'}});
  const b=await createRun('example',{...input,rows:[['synthetic-participant',44]]},result,{fingerprintOnly:true});
  assert.equal(a.inputSha256,await sha256(JSON.stringify(input)));
  assert.equal(a.resultSha256,await sha256(JSON.stringify(result)));
  assert.equal(a.fullResultSha256,await sha256(JSON.stringify({private:'synthetic-participant'})));
  assert.notEqual(a.inputSha256,b.inputSha256);
  assert.equal(a.methodVersion,'example-v1');
  assert.ok(!JSON.stringify(a).includes('synthetic-participant'));
  assert.equal(a.input.summary.cutoff,6);
});
test('provenance snapshots are independent of caller mutation', async()=>{
  const input={values:[1,2,3]}, result={count:3};
  const run=await createRun('example',input,result);
  input.values.push(4);result.count=4;
  assert.deepEqual(run.input,{values:[1,2,3]});
  assert.deepEqual(run.result,{count:3});
});
