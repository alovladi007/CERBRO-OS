import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { extension, coverageSha256, reviewedCoverage } from '../web/lib/signal-coverage.mjs';
import { evidence } from '../web/lib/eeg-reliability-evidence.mjs';
import { corkContinuity } from '../web/lib/cork-continuity-evidence.mjs';

test('three restricted recording scopes resolve to the audited channel-value counts', () => {
  const rows=reviewedCoverage();
  assert.deepEqual(rows.map(r=>[r.people,r.count,r.measurements]), [
    [109,1526,1780056064], [53,169,1091174400], [15,213,2121078784]]);
  for (const r of rows) {
    assert.equal(r.measurements,r.spans.reduce((a,x)=>a+x.hz*x.seconds*r.channels,0));
  }
  const x=rows[2].coverage;
  assert.equal(createHash('sha256').update(JSON.stringify(x,null,2)+'\n').digest('hex'),coverageSha256);
  assert.equal(x.verified.people,x.missing.people);
  assert.equal(x.frame.people,x.verified.people);
  assert.equal(x.missing.positiveFiles,4);
  assert.equal(x.missing.events,14);
  assert.equal(x.missing.negativeFiles,256);
  assert.equal(x.complete,false);
  assert.deepEqual(Object.keys(x),['complete','frame','missing','status','verified']);
  x.complete=true;
  assert.equal(reviewedCoverage()[2].coverage.complete,false);
});

test('missing coverage cannot be counted as verified or used for an interim result', () => {
  const x=structuredClone(extension);
  x.verified.files++; x.missing.files--;
  x.verified.negativeFiles++; x.missing.negativeFiles--;
  assert.throws(()=>reviewedCoverage(x));
  assert.throws(()=>reviewedCoverage({...extension,complete:true}));
  assert.throws(()=>reviewedCoverage({...extension,sensitivity:0}));
  const m=structuredClone(evidence);
  m.totals.hz128Seconds++;
  assert.throws(()=>reviewedCoverage(extension,m));
  const c=structuredClone(corkContinuity);
  c.coverage.inputMeasurements++;
  assert.throws(()=>reviewedCoverage(extension,evidence,c));
});
