import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectExposure } from '../web/lib/exposure-screen.mjs';
import { exposureResult } from '../web/app/js/views/exposure-screen.mjs';

const clean={people:'noneListed',recordings:'noneListed',status:'noListedOverlap'};
const base={authorized:false,checkpointMatched:true,identityVerified:false,pretraining:clean,
  pretrainingCoverage:'complete',probe:clean,protocolMatched:true,requiresReview:false,schema:'cerebro-exposure-screen-v1'};
const encode=x=>Buffer.from(JSON.stringify(x).replaceAll('":','": ').replaceAll(',"',', "')+'\n');

test('interpret all combinations of declared coverage, known links and detected overlaps',()=>{
  for(const coverage of ['missing','partial','complete'])for(const people of ['unknown','noneListed','present'])
    for(const recordings of ['unknown','noneListed','present']){
      const valid=coverage==='missing'?people==='unknown' && recordings==='unknown':recordings!=='unknown';
      const status=[people,recordings].includes('present')?'overlap':
        people==='unknown'||coverage!=='complete'?'unresolved':'noListedOverlap';
      const raw=encode({...base,pretrainingCoverage:coverage,pretraining:{people,recordings,status},
        requiresReview:status!=='noListedOverlap'});
      if(!valid){assert.throws(()=>inspectExposure(raw));continue;}
      const report=inspectExposure(raw);
      assert.equal(report.reason,status);
      assert.match(exposureResult(report),/pretraining/i);
    }
});

test('local training overlap stays visible alongside missing pretraining information',()=>{
  const report=inspectExposure(encode({...base,pretrainingCoverage:'missing',requiresReview:true,
    pretraining:{people:'unknown',recordings:'unknown',status:'unresolved'},
    probe:{people:'present',recordings:'noneListed',status:'overlap'}}));
  assert.equal(report.reason,'overlap');
  assert.match(exposureResult(report),/Investigate shared/);
  assert.match(exposureResult(report),/Unresolved/);
});

test('decline ambiguous records, contradictory status, identifiers, grants and modified file format',()=>{
  const raw=encode(base);
  for(const patch of [{authorized:true},{identityVerified:true},{checkpointMatched:false},{protocolMatched:false},
      {filename:'private'},{probe:{...clean,people:'present'}},{pretraining:{...clean,person:'hidden'}},
      {pretrainingCoverage:'partial'},{requiresReview:true},{schema:'wrong'}]){
    assert.throws(()=>inspectExposure(encode({...base,...patch})));
  }
  for(const b of [Buffer.concat([Buffer.from([239,187,191]),raw]),Buffer.of(255),Buffer.alloc(2050),
      raw.subarray(0,-1),Buffer.from('{"authorized": true, '+raw.toString().slice(1))]){
    assert.throws(()=>inspectExposure(b));
  }
});
