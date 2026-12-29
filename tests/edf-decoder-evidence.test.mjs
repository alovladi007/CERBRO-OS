import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { decoderStudyDigest, decoderStudyScripts, decoderStudyText, decoderConditions,
  decoderCondition, verifiedDecoderStudy } from '../web/lib/edf-decoder-evidence.mjs';
import { mountDecoderStudy } from '../web/app/js/views/decoder-study.mjs';

const bytes = path => readFile(new URL('../'+path, import.meta.url));
const hash = value => createHash('sha256').update(value).digest('hex');

test('reviewed aggregate retains exact source bytes, final line feed and all eight reference locks', async () => {
  const raw = await bytes('docs/EDF-DECODER.json');
  assert.equal(raw.length, 2246);
  assert.equal(raw.at(-1), 10);
  assert.equal(hash(raw), 'cb059b847c0a5d011531e682bb0578a09847534e3e907201d936e1fd2fa57d1d');
  assert.equal(hash(raw), decoderStudyDigest);
  assert.deepEqual(raw, Buffer.from(decoderStudyText));
  const study = await verifiedDecoderStudy();
  assert.equal(study.planCommit, 'fe55d964d95f74723f251f18d9b77ab2bf1fa030');
  assert.equal(decoderStudyScripts, 'eb63ca71a3dda88606b24313a0c599e1afd4d1ff');
  const inputs = ['docs/EDF-DECODER-PLAN.md', 'docs/SLEEP-TELEMETRY-VIEWER-PLAN.md',
    'scripts/verify_edf_decoder.py', 'scripts/edf-decoder-audit.mjs', 'scripts/sleep_viewer_pairs.py',
    'web/lib/edf-window.mjs', 'web/lib/recording-replay.mjs', 'web/lib/telemetry-pairs.mjs'];
  const files = {};
  for (const path of inputs) files[path.split('/').at(-1)] = hash(await bytes(path));
  assert.deepEqual(study.sourcesSha256, files);
  assert.equal(study.indexSha256, '1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf');
  assert.doesNotMatch(decoderStudyText, /\.edf\b|ST7[0-9]{2}|hypnogram|\/home\/|\/workspace\/|\/tmp\/|worstMs|startIndex|subjectId|patient/i);
  assert.doesNotMatch(decoderStudyText, /\[/); // No per-recording vectors.
});

test('changing the report, embedding a private row or changing the selected condition fails closed', async () => {
  for (const value of [null, 5, decoderStudyText.trim(), ' '.repeat(5000), decoderStudyText+' ',
    decoderStudyText.replace('93844', '93845'), decoderStudyText.replace('44,', '44,"rows":[[1]],')]) {
    await assert.rejects(verifiedDecoderStudy(value), /Inconsistent EDF/);
  }
  const study = await verifiedDecoderStudy();
  assert.throws(() => { study.comparisons.exchange.failures = 0; }, TypeError);
  for (const key of ['__proto__', 'constructor', ' exchange', ['exchange'], null, 0]) {
    assert.throws(() => decoderCondition(study, key), /Inconsistent EDF/);
  }
});

test('full frame support and paired classification support stay separate across the five conditions', async () => {
  const study = await verifiedDecoderStudy();
  assert.equal(study.sampleRateHz, 100);
  assert.equal(study.startFrame, 975);
  assert.equal(study.timestampChecks, 132000);
  assert.equal(study.calibratedValues, 396000);
  assert.equal(study.eegValues, 264000);
  assert.equal(study.eogValues, 132000);
  assert.equal(study.nightsBothDistinguishable, 44);
  assert.equal(study.codesBothDistinguishableBothNights, 22);
  const rows = decoderConditions.map(key => decoderCondition(study, key));
  assert.deepEqual(rows.map(x => [x.compared, x.failures, x.intervals, x.skippedPerNight, x.percent.toFixed(2)]),
    [[132000, 0, 0, 0, '0.00'], [132000, 93844, 590, 0, '71.09'], [131956, 88833, 5149, 1, '67.32'],
     [131956, 93812, 633, 1, '71.09'], [132000, 0, 0, 0, '0.00']]);
  for (const i of [0, 3, 4]) assert.equal(rows[i].classification, null);
  for (const i of [1, 2]) {
    assert.deepEqual(rows[i].classification, { miss: 0, ambiguous: 0, distinguishable: 44 });
  }
  assert.deepEqual(rows.map(x => x.framesPerInterval?.toFixed(1) ?? null), [null, '159.1', '17.3', '148.2', null]);
});

test('panel updates the selected interpretation and chart independently of the local recording', async () => {
  const select = { value: 'exchange' }, status = { dataset: {} }, bars = {}, save = {};
  const targets = new Map([['#decoder-study-condition', select], ['#decoder-study-result', status],
    ['#decoder-study-bars', bars], ['#decoder-study-export', save]]);
  const host = { querySelector(key) { assert.ok(targets.has(key)); return targets.get(key); } };
  await mountDecoderStudy(host);
  assert.match(host.innerHTML, /id="decoder-study-panel"/);
  assert.match(host.innerHTML, /id="decoder-study-method"/);
  assert.match(host.innerHTML, /396,000/);
  assert.ok(host.innerHTML.includes(decoderStudyDigest));
  assert.equal(status.dataset.condition, 'exchange');
  assert.equal(typeof save.onclick, 'function');
  for (const [key, expected] of [['delay', /5,149/], ['sham', /version name/], ['restore', /same range/],
    ['contrast', /93,812/], ['exchange', /93,844/]]) {
    select.value = key;
    select.onchange();
    assert.equal(status.dataset.condition, key);
    assert.match(status.innerHTML, expected);
    assert.equal((bars.innerHTML.match(/role="listitem"/g) ?? []).length, 5);
    assert.equal((bars.innerHTML.match(/aria-current="true"/g) ?? []).length, 1);
    assert.doesNotMatch(status.innerHTML, /NaN|Infinity|undefined/);
  }
});
