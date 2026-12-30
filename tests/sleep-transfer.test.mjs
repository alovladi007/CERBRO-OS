import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {verifiedSleepTransfer,transferProfile} from '../web/lib/sleep-transfer.mjs';
import {evidence as linear} from '../web/lib/sleep-linear-evidence.mjs';
import {evidence as paired} from '../web/lib/sleep-linear-stages-evidence.mjs';
import {telemetry} from '../web/lib/sleep-telemetry-evidence.mjs';
import {publicComparison} from '../web/lib/public-comparison.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const raw=read('docs/SLEEP-TRANSFER-MIX-RESULTS.json'),reference=JSON.parse(raw);
function match(actual,expected) {
  if(typeof expected==='number') {
    assert.ok(Number.isFinite(actual) && Math.abs(actual-expected)<1e-12,actual+' vs '+expected);
  } else if(expected && typeof expected==='object') {
    if(Array.isArray(expected))assert.equal(actual.length,expected.length);
    for(const [key,value] of Object.entries(expected))match(actual[key],value);
  } else assert.equal(actual,expected);
}

test('the browser recomputes both decomposition paths and every stage from the original matrices',async()=>{
  const measured=await verifiedSleepTransfer();
  assert.equal(hash(raw),'ce73fd9fe5cecc3b6936164c0c747cab242eeb15fb5edf8118fac5af03d2b162');
  assert.equal(measured.pins.plan,hash(read('docs/SLEEP-TRANSFER-MIX-PLAN.md')));
  for(const [file,digest] of Object.entries(reference.inputs))assert.equal(hash(read(file)),digest);
  assert.equal(measured.digest,hash(JSON.stringify(measured.pins)));
  match(measured.retained,reference.retained);
  const {assignments,...limits}=reference.allRatedSensitivity;
  assert.equal(assignments,32);
  // JS uses coefficient bounds, while Python enumerates endpoint assignments.
  match(measured.allRatedSensitivity,limits);
  assert.throws(()=>{measured.retained.full.stages[2].cassetteShare=0;},TypeError);
});

test('eight reproducible profiles retain the observed denominators and isolate scenarios',async()=>{
  const report=await verifiedSleepTransfer();
  for(const [scope,r] of Object.entries(reference.retained)){
    const values={observed:[r.cassetteGain,r.telemetryGain],cassette:[r.cassetteGain,r.telemetryAtCassetteMix],
      telemetry:[r.cassetteAtTelemetryMix,r.telemetryGain],equal:[r.equalStages.cassette,r.equalStages.telemetry]};
    for(const [mix,[c,t]] of Object.entries(values)){
      const p=transferProfile(report,scope,mix);
      match([p.cassette,p.telemetry,p.difference],[c,t,t-c]);
      assert.ok(p.stages.every(x=>Math.abs(x.contribution)<=.1));
      const {result,source}=await publicComparison({study:'sleepTransfer',variant:scope+'-'+mix});
      assert.equal(source.evidenceSha256,report.digest);
      match([result.first.value,result.second.value,result.effect],[100*c,100*t,100*(t-c)]);
      for(const [row,stats] of [[result.first,r.cassette],[result.second,r.telemetry]]){
        assert.equal(row.denominator,mix==='observed'?stats.epochs:null);
        if(row.denominator)assert.equal(row.numerator,stats.netCorrect);
      }
    }
  }
  for(const args of [['__proto__','equal'],['full','constructor'],['sleepContext',['telemetry']]])
    assert.throws(()=>transferProfile(report,...args));
});

test('altering any upstream table blocks calculation and pending verification uses a snapshot',async()=>{
  const c=structuredClone(linear),b=structuredClone(paired),t=structuredClone(telemetry);
  const pending=verifiedSleepTransfer(c,b,t);
  c.scopes.full.models.eeg.confusion[0][0]--;
  b.scopes.sleepContext[0].epochs++;
  t.scopes.full.paired.stages[4].lost++;
  match((await pending).retained,reference.retained);
  await assert.rejects(verifiedSleepTransfer(c));
  await assert.rejects(verifiedSleepTransfer(undefined,b));
  await assert.rejects(verifiedSleepTransfer(undefined,undefined,t));
});
