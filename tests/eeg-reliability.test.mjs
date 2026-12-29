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
