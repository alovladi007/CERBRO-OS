// Only the reduced fields from the inspected replay and fixed joint counts can leave the private directory.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {inspectEncoder} from '../web/lib/encoder-report.mjs';

const read=name=>JSON.parse(fs.readFileSync(process.argv[2]+'/'+name+'.json'));
const result=inspectEncoder(read('encoder')), numpy=read('independent'), joint=read('joint');
assert.ok(numpy.complete && numpy.verified.pre===50 && numpy.verified.post===50 &&
  numpy.trainingSha256===result.trainingSha256 && numpy.protocol===result.protocol &&
  Number.isFinite(numpy.maxAbsoluteError) && numpy.maxAbsoluteError>=0 && numpy.maxAbsoluteError<=1e-6);
result.numpyError=numpy.maxAbsoluteError;
result.schema='cerbro-encoder-rebuild-v1';
result.limitations='Exploratory instructed-side prediction. Directional cues may confound interpretation. Intervals condition on the trained models. No clinical use.';
result.joint={};
const hits=m=>m.confusion[0][0]+m.confusion[1][1];
for(const [k,r] of Object.entries(result.studies)){
  result.joint[k]={};
  for(const model of ['pre','spatial']){
    const key='post-'+model;
    const {bothCorrect,corrected,lost,bothWrong}=joint[k][key];
    assert.ok([bothCorrect,corrected,lost,bothWrong].every(x=>Number.isSafeInteger(x)&&x>=0));
    assert.equal(bothCorrect+corrected+lost+bothWrong,r.trials);
    assert.equal(bothCorrect+corrected,hits(r.models.post));
    assert.equal(bothCorrect+lost,hits(r.models[model]));
    result.joint[k][key]={bothCorrect,corrected,lost,bothWrong};
  }
}
console.log('export const encoder = '+JSON.stringify(result)+';');
