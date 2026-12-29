import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { conditions, checkNative, readNative, nativeDigest } from '../web/lib/routing-native.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');

test('the amended comparison pins both protocols and both implementations', async () => {
  const {raw, report:r} = await readNative();
  assert.equal(hash(raw), nativeDigest);
  assert.equal(r.previousProtocol,'9f8b0e5be6de1c91abcbebce7e0f8571f68ba5ce');
  assert.equal(r.numpy,'2.3.5');
  assert.equal(r.passed,true);
  for (const [name,digest] of Object.entries(r.files)) {
    assert.match(name, /^(?:docs|scripts|web\/lib)\/[a-zA-Z0-9_.-]+$/);
    assert.equal(hash(await readFile(new URL('../'+name,import.meta.url))),digest,name);
  }
  await assert.rejects(readNative(raw+' '));
});

test('preserve paired endpoints and all control counts for each run', async () => {
  const {report:r} = await readNative();
  assert.equal(r.decisionsChecked,30520);
  assert.equal(Object.keys(conditions).length,7);
  for (const [run,k,high] of [['08',56,68],['03',55,72]]) {
    const rows = r.results[run];
    assert.equal(rows.fault.absolute.swap,k);
    assert.equal(rows.fault.relative.swap,106);
    assert.equal(rows.fault.relative.delay,109);
    assert.equal(rows.fault.paired.swap.absoluteOnly,0);
    assert.equal(rows.fault.paired.swap.relativeOnly,106-k);
    assert.equal(rows.noisy.relative.fullyCorrect,high);
    assert.equal(rows.differentRun.relative.unresolvedChannels,1090);
    assert.equal(rows.duplicate.absolute.anyError,run==='03'?2:0);
    assert.equal(rows.duplicate.relative.anyError,0);
    assert.equal(rows.synchronous.relative.anyAbstention,3);
  }
});

test('an internally inconsistent count cannot pass even without checking byte integrity',async () => {
  for (const change of [
    r=>r.peopleByRate['128']++,
    r=>r.results['08'].fault.relative.swap--,
    r=>r.results['08'].fault.paired.swap.relativeOnly++,
    r=>r.results['03'].fault.paired.delay.changePP++,
    r=>r.results['03'].fault.paired.delay.interval95=[102,103],
    r=>r.results['03'].duplicate.relative.anyError++,
    r=>r.results['08'].differentRun.relative.anyAbstention--,
    r=>r.results['08'].identical.relative.unaffectedComplete++,
    r=>r.results['08'].substitution.relative.unaffectedCorrect=981,
    r=>r.results['03'].synchronous.relative.ineligibleClaims++,
    r=>r.results['08'].noisy.relative.unresolvedChannels=1100,
    r=>r.gates.cleanControls=false, r=>r.passed=false,
  ]) {
    const {report:r} = await readNative();
    change(r);
    assert.throws(()=>checkNative(r),String(change));
  }
});
