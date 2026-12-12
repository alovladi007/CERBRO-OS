import test from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../web/app/js/store.mjs';
import { enforceProjectQuota, ACCOUNT_PROJECT_BYTES, TOTAL_PROJECT_BYTES } from '../server/sync-api.mjs';

test('malformed local workspace remains untouched after load and save', async () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const raw = '{invalid JSON';
  let writes = 0;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => key === 'cerebro-workspace-v2' ? raw : null,
    setItem: () => { writes++; }
  }});
  try {
    assert.equal((await store.load()).recovery, true);
    assert.equal(store.exportRecovery(), raw);
    assert.equal(await store.save(), false);
    assert.equal(writes, 0);
  } finally {
    store.recovery = null;
    if (old) Object.defineProperty(globalThis, 'localStorage', old);
    else delete globalThis.localStorage;
  }
});
test('account quota rejects growth and permits shrinkage', () => {
  const previous = { userId: 'a', data: 'x'.repeat(ACCOUNT_PROJECT_BYTES) };
  assert.throws(() => enforceProjectQuota([previous], { userId: 'a', data: 'new' }), { code: 'storage_quota', status: 413 });
  assert.doesNotThrow(() => enforceProjectQuota([previous], { userId: 'a', data: 'small' }, previous));
  assert.doesNotThrow(() => enforceProjectQuota([previous], { userId: 'b', data: 'small' }));
});
test('aggregate quota rejects additional project growth', () => {
  const projects = Array.from({length: 6}, (_, i) => ({userId: String(i), data: 'x'.repeat(TOTAL_PROJECT_BYTES / 6)}));
  assert.throws(() => enforceProjectQuota(projects, {userId: 'new', data: 'small'}), {code: 'storage_quota'});
});
