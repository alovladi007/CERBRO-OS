import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {study} from '../web/lib/cross-task-evidence.mjs';
import {evidence} from '../web/lib/eeg-reliability-evidence.mjs';
import {validateReliability} from '../web/lib/eeg-reliability.mjs';

test('signal evidence matches the release, prior inventory and local script', () => {
  assert.equal(validateReliability(evidence), evidence);
  const script = readFileSync(new URL('../scripts/eeg_reliability.py', import.meta.url));
  assert.equal(createHash('sha256').update(script).digest('hex'), evidence.scriptSha256);
  assert.equal(evidence.source.indexSha256, study.indexSha256);
  const inventory = {baseline: study.baseline};
  for (const [side, task] of Object.entries(study.tasks)) {
    for (const [mode, audit] of Object.entries(task.audits)) {
      inventory[side + mode[0].toUpperCase() + mode.slice(1)] = audit;
    }
  }
  for (const [name, group] of Object.entries(evidence.groups)) {
    for (const field of ['bytes', 'files', 'samples']) {
      assert.equal(group[field], inventory[name][field]);
    }
  }
  assert.doesNotMatch(JSON.stringify(evidence), /S\d{3}R\d{2}|\.edf|\/(?:tmp|home|workspace)\//);
});

test('reject stale, inconsistent, unverified or row-level evidence', () => {
  for (const change of [
    x => x.protocol = 'not-the-study',
    x => x.source.indexSha256 = '0'.repeat(64),
    x => x.groups.unilateralImagery.samples++,
    x => x.totals.participants++,
    x => x.totals.channelSeconds++,
    x => x.totals.flaggedSeconds = x.totals.seconds+1,
    x => x.crossCheck = null,
    x => x.crossCheck.files--,
    x => x.crossCheck.samples--,
    x => x.replay.r12.swapMisses++,
    x => x.replay.r04.delayMisses = -1,
    x => x.replay.r12.falseAlarms = 110,
    x => x.replay.r04.exactRecoveries = 110,
    x => x.replay.r12.abstentions = 1.25,
    x => x.replay.r12.correctedRecordings++,
    x => x.replay.r04.correctedRmseUv = NaN,
    x => x.replay.r12.rows = ['S001R12.edf'],
    x => x.groups.unilateralImagery.signals = [],
    x => x.limitations = [],
  ]) {
    const broken = structuredClone(evidence);
    change(broken);
    assert.throws(() => validateReliability(broken), /EEG reliability evidence/);
  }
});

import { evidence as imagery } from '../web/lib/eeg-reliability-imagery.mjs';

test('the full native-rate screen includes the earlier imagery audit once and retains its controls', () => {
  validateReliability(imagery);
  assert.equal(imagery.scope,'imagery');
  assert.equal(evidence.scope,'all');
  assert.equal(evidence.totals.samples,1780056064);
  assert.equal(evidence.totals.files,1526);
  assert.equal(evidence.totals.participants,109);
  assert.equal(evidence.totals.seconds,174724);
  assert.equal(evidence.totals.largeChannelSeconds,1811120);
  assert.equal(evidence.totals.flaggedSeconds,97292);
  assert.equal(evidence.totals.channelSeconds,11182336);
  assert.deepEqual(evidence.groups.unilateralImagery,imagery.totals);
  assert.deepEqual(evidence.replay,imagery.replay);
  assert.deepEqual(evidence.source,imagery.source);
  assert.equal(evidence.crossCheck.method,imagery.crossCheck.method);
  const {groups,...rest}=structuredClone(evidence);
  delete groups.bilateralImagery;
  assert.throws(()=>validateReliability({...rest,groups}),/unexpected record/);
});

test('public aggregate audit binds the two readers, source release, seven scripts and both module files',()=>{
  const read=p=>readFileSync(new URL('../'+p,import.meta.url));
  const digest=raw=>createHash('sha256').update(raw).digest('hex');
  const audit=JSON.parse(read('docs/EEG-RELIABILITY-AUDIT.json'));
  assert.equal(audit.scope,'all');
  assert.equal(audit.schema,'eeg-stream-audit-v1');
  assert.equal(audit.cacheFiles,860);
  assert.equal(audit.streamedFiles,666);
  assert.equal(audit.cacheFiles+audit.streamedFiles,audit.files);
  for (const key of ['files','bytes','samples']) assert.equal(audit[key],evidence.totals[key]);
  assert.equal(audit.evidenceSha256,'89dfb4a8bf64ee291c64ec5f689ceefb8ab7f86b7dbddd68f253b4f477070d21');
  assert.equal(audit.countersSha256,'0615c9e67ed44983a5d71f377f0e3980d0d6588650a123f3b6cce8570717dabd');
  assert.equal(digest(read('web/lib/eeg-reliability-evidence.mjs')),audit.evidenceSha256);
  const b=audit.binding;
  assert.equal(digest(read('web/lib/eeg-reliability-imagery.mjs')),b.imageryModuleSha256);
  assert.equal(digest(JSON.stringify(b)),audit.bindingSha256);
  assert.equal(b.indexSha256,evidence.source.indexSha256);
  assert.equal(b.protocol,evidence.protocol);
  assert.equal(b.numpy,evidence.numpyVersion);
  assert.equal('MNE '+b.mne,evidence.crossCheck.method);
  assert.equal(Object.keys(b.scripts).length,7);
  for(const [name,hash] of Object.entries(b.scripts)){
    assert.match(name,/^[a-z_]+\.py$/);
    assert.equal(digest(read('scripts/'+name)),hash,name);
  }
  assert.doesNotMatch(JSON.stringify(audit),/S\d{3}R\d{2}|\.edf|\/(?:tmp|home|workspace)\/|hmacSha256/);
});
