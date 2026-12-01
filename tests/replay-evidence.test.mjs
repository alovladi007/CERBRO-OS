import test from 'node:test';
import assert from 'node:assert/strict';
import { createEvidence, verifyEvidence } from '../web/lib/replay-evidence.mjs';

const config = { version: '1', weights: [1], delaySamples: 0 };
const input = { channels: ['A'], unit: 'uV', rows: [[0, 1], [1, 2]], tolerance: 0, baseline: config, candidate: config };

test('export survives JSON round trip and reordered result keys', async () => {
  const saved = JSON.parse(JSON.stringify(await createEvidence(input)));
  saved.result = Object.fromEntries(Object.entries(saved.result).reverse());
  assert.deepEqual(await verifyEvidence(saved), await createEvidence(input));
});

test('rejects changed input, reported results and unsupported versions', async () => {
  const saved = await createEvidence(structuredClone(input));
  await assert.rejects(verifyEvidence({ ...saved, schema: 'unknown' }), /version/);
  await assert.rejects(verifyEvidence({ ...saved, result: { ...saved.result, passed: false } }), /result/);
  saved.input.rows[0][1] = 9;
  await assert.rejects(verifyEvidence(saved), /fingerprint/);
});
