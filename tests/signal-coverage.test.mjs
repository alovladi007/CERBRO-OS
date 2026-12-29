import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { extension, coverageSha256, reviewedCoverage, countInputs } from '../web/lib/signal-coverage.mjs';
import { readFileSync } from 'node:fs';
import { telemetry } from '../web/lib/sleep-telemetry-evidence.mjs';
import { evidence } from '../web/lib/eeg-reliability-evidence.mjs';
import { corkContinuity } from '../web/lib/cork-continuity-evidence.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('four restricted recording scopes resolve to the audited channel-value counts', () => {
  const rows=reviewedCoverage();
  assert.deepEqual(rows.map(r=>[r.people,r.count,r.measurements]), [
    [109,1526,1780056064], [53,169,1091174400], [15,213,2121078784], [22,44,272676000]]);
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


test('recordings shared by the detector and extension are counted only once',()=>{
  const r=countInputs();
  assert.equal(r.includedValues,5439499424);
  assert.equal(r.valuesBeforeDeduplication,5756273824);
  assert.equal(r.repeatedValues,316774400);
  assert.equal(r.valuesBeforeDeduplication-r.repeatedValues,r.includedValues);
  assert.equal(r.totalPeople,null);
  assert.equal(r.chb.includedFiles,227);
  assert.equal(r.chb.includedValues,2295592960);
  assert.equal(r.chb.remainingExtensionFiles,260);
  assert.equal(r.chb.extensionComplete,false);
  assert.equal(r.chb.extensionEndpoint,null);
  assert.equal(r.chb.sourceBytes,14770591744);
  assert.equal(r.rows[3].includedRecords,183);
  assert.equal(r.rows[3].includedValues,1804304384);
  const a=countInputs(['benchmark']),b=countInputs(['extension']);
  assert.equal(a.includedValues,491288576);
  assert.equal(b.includedValues,2121078784);
  assert.equal(b.chb.includedFiles,213);
  assert.equal(a.chb.includedFiles,44);
  assert.equal(a.repeatedValues+b.repeatedValues,0);
  assert.equal(countInputs(['cork','physionet']).chb,null);
  assert.deepEqual(countInputs([...r.selected].reverse()),r);
  for (const bad of [[],['extension','extension'],null,['chb'],['__proto__'],['cork',,],['all']])
    assert.throws(()=>countInputs(bad));
});

test('every nonempty scope selection agrees byte for byte with an independent public-source calculation',()=>{
  const keys=['physionet','cork','benchmark','extension','telemetry'];
  const exports=Array.from({length:31},(_,i)=>countInputs(keys.filter((_,j)=>(i+1)&(1<<j))));
  const source=fileURLToPath(new URL('../scripts/eeg_input_counts.py',import.meta.url));
  const run=(args,input)=>spawnSync(process.env.PYTHON || 'python3',['-I','-B',...args],{encoding:'utf8',input});
  const computed=run(['-c',[
    'from runpy import run_path',
    'import sys,json',
    'm=run_path(sys.argv[1])',
    'print(json.dumps([m["encode"](m["counts"](v)).decode() for v in json.load(sys.stdin)]))'
  ].join(';'),source],JSON.stringify(exports.map(x=>x.selected)));
  assert.equal(computed.status,0,computed.stderr);
  const texts=exports.map(r=>JSON.stringify(r,null,2)+'\n');
  assert.deepEqual(JSON.parse(computed.stdout),texts);
  const verify=input=>run([source,'--verify'],input);
  const all=texts.at(-1);
  assert.equal(verify(all).status,0);
  assert.equal(all,readFileSync(new URL('../docs/EEG-INPUT-COUNTS-WITH-TELEMETRY.json',import.meta.url),'utf8'));
  assert.equal(texts[14],readFileSync(new URL('../docs/EEG-INPUT-COUNTS.json',import.meta.url),'utf8'));
  assert.equal(verify(texts[14]).status,0);
  for (const bad of [all.replace('5439499424','5575837424'),all.replace('136338000','0'),all.replace('"totalPeople": null','"totalPeople": 199'),
      all.replace('"extensionComplete": false','"extensionComplete": true'),all.trimEnd(),'x'.repeat(8193)]) {
    const res=verify(bad);
    assert.notEqual(res.status,0);
    assert.equal(res.stdout,'');
    assert.match(res.stderr,/Input check failed/);
  }
});

test('sleep counts the calibrated EEG channels in complete epochs only',()=>{
  const r=countInputs(['telemetry']);
  const raw=readFileSync(new URL('../docs/SLEEP-TELEMETRY-VIEWER.json',import.meta.url));
  const ref=JSON.parse(raw);
  assert.equal(createHash('sha256').update(raw).digest('hex'),r.sleep.reportSha256);
  assert.equal(r.includedValues,ref.eegValues);
  assert.equal(r.includedValues+r.sleep.excludedEogValues,ref.calibratedValues);
  assert.equal(r.sleep.excludedTrailingSeconds,ref.trailingSeconds);
  assert.equal(r.rows.length,1);
  assert.equal(r.chb,null);
  assert.equal(r.totalPeople,null);
  assert.equal(r.repeatedValues,0);
  assert.equal(r.sleep.completeEpochs*r.sleep.secondsPerEpoch*r.sleep.samplingHz*r.sleep.eegChannels,r.includedValues);
  for (const change of [t=>t.audit.epochs++,t=>t.people--,t=>t.index='test',t=>t.nights++,t=>t.scopes.full.paired.windows--]) {
    const copy=structuredClone(telemetry);
    change(copy);
    assert.throws(()=>reviewedCoverage(extension,evidence,corkContinuity,copy));
  }
});
