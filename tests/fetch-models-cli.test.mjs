// Test the CLI with a disposable catalog and the tiny ONNX fixture. No network,
// installed weights, browser runtime, model license or user storage is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const file = name => new URL('../' + name, import.meta.url);
const bytes = readFileSync(file('tests/fixtures/tiny-logistic.onnx'));
const sha = buf => createHash('sha256').update(buf).digest('hex');

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'cerebro-model-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const models = join(root, 'web/models'), dir = join(models, 'tiny');
  mkdirSync(join(root, 'scripts'));
  mkdirSync(dir, { recursive: true });
  copyFileSync(file('scripts/fetch-models.mjs'), join(root, 'scripts/fetch-models.mjs'));
  cpSync(file('web/lib/models'), join(root, 'web/lib/models'), { recursive: true });
  const config = Buffer.from('{}'), weights = join(dir, 'model.onnx');
  const pin = (name, data, bundled) => ({
    name, sourcePath: name, bytes: data.length, sha256: sha(data), bundled,
  });
  const model = { id: 'tiny', source: { repo: 'local/fixture', revision: 'a'.repeat(40) },
    license: 'Fixture only', files: [pin('model.onnx', bytes, false), pin('config.json', config, true)] };
  const registry = { schema: 'cerebro-model-registry-1', models: [model] };
  const save = () => writeFileSync(join(models, 'registry.json'), JSON.stringify(registry));
  save();
  writeFileSync(join(dir, 'config.json'), config);
  // A fetch, including one caught by the CLI, must cause the offline assertion to fail.
  writeFileSync(join(root, 'offline.cjs'), 'globalThis.fetch = () => process.exit(77);');
  function run(args, status, preload = 'offline.cjs') {
    const result = spawnSync(process.execPath, ['--require', './' + preload, 'scripts/fetch-models.mjs', ...args],
      { cwd: root, env: {}, encoding: 'utf8', timeout: 120_000 });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    assert(!result.stdout.includes(root));
    return result;
  }
  const report = (args, status) => JSON.parse(run([...args, '--json'], status).stdout);
  return { root, dir, weights, registry, model, save, run, report };
}

test('offline catalog checks tolerate omitted weights but strict checks require every file', t => {
  const { dir, weights, registry, run, report } = fixture(t);
  const catalog = report(['--check'], 0);
  assert.equal(catalog.mode, 'catalog');
  assert.equal(catalog.registrySha256, sha(JSON.stringify(registry)));
  assert.equal(catalog.complete, false);
  assert.deepEqual(catalog.files.map(f => f.status), ['absent', 'verified']);
  assert.match(run(['--check', '--strict'], 1).stdout, /MISSING\s+tiny\/model.onnx/);
  assert.equal(report(['--strict'], 1).failures, 1);
  assert.equal(existsSync(weights), false);
  writeFileSync(weights, bytes);
  const installed = report(['--check', '--strict'], 0);
  assert.equal(installed.mode, 'strict');
  assert.equal(installed.complete, true);
  assert.equal(installed.inferenceRun, false);
  assert.equal(installed.failures, 0);
  assert.deepEqual(installed.files.map(f => f.status), ['verified', 'verified']);
  rmSync(dir, { recursive: true });
  assert.equal(report(['--check'], 1).failures, 1);
  assert.equal(report(['--strict'], 1).failures, 2);
  assert.equal(existsSync(dir), false);
});

test('both verification modes reject damaged bytes, wrong sizes and non-regular files', t => {
  const { dir, weights, run, report } = fixture(t);
  const changed = Buffer.from(bytes);
  changed[0] ^= 1;
  writeFileSync(weights, changed);
  assert.equal(report(['--strict'], 1).files[0].status, 'mismatch');
  assert.match(run(['--check'], 1).stdout, /MISMATCH/);
  assert.deepEqual(readFileSync(weights), changed);
  writeFileSync(weights, bytes.subarray(1));
  assert.equal(report(['--strict'], 1).files[0].status, 'wrong-size');
  rmSync(weights);
  symlinkSync(file('tests/fixtures/tiny-logistic.onnx'), weights);
  assert.equal(report(['--check'], 1).files[0].status, 'unavailable');
  rmSync(weights);
  writeFileSync(weights, bytes);
  writeFileSync(join(dir, 'config.json'), '[]');
  assert.equal(report(['--strict'], 1).files[1].status, 'mismatch');
});

test('empty or ambiguous catalogs and mistaken flags never fall through to downloading', t => {
  const { model, registry, save, run, report } = fixture(t);
  run(['--chek'], 2);
  run(['--json'], 2);
  run(['--strict', '--strict'], 2);
  const [weights, config] = model.files;
  for (const models of [[], [model, model], [{ ...model, files: [config] }],
    [{ ...model, files: [weights, weights] }], [{ ...model, id: '../bad' }],
    [{ ...model, files: [{ ...weights, name: '../bad.onnx' }] }]]) {
    registry.models = models;
    save();
    const result = report(['--strict'], 1);
    assert.equal(result.error, 'invalid-registry');
    assert.equal(result.complete, false);
  }
});

test('plain fetch still accepts the pinned file, then checks it without downloading again', t => {
  const { root, dir, weights, run } = fixture(t);
  writeFileSync(join(root, 'payload'), bytes);
  writeFileSync(join(root, 'local.cjs'), `globalThis.fetch = async url => {
    if (url !== "https://huggingface.co/local/fixture/resolve/" + "a".repeat(40) + "/model.onnx") process.exit(77);
    return new Response(require("node:fs").readFileSync("payload"));
  };`);
  run([], 0, 'local.cjs');
  assert.deepEqual(readFileSync(weights), bytes);
  assert.deepEqual(readdirSync(dir).sort(), ['config.json', 'model.onnx']);
  run([], 0);
});
