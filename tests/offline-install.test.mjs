import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';

test('offline install bounds fetches, keeps the old release on failure and retries all routes', async t => {
  const hooks = {}, claims = [], requested = [], deleted = [];
  let fail = true, active = 0, current;
  globalThis.self = {
    location: { href: 'https://example.org/lab/sw.js' },
    addEventListener: (name, handler) => { hooks[name] = handler; },
    skipWaiting: async () => claims.push('installed'),
    clients: { claim: async () => claims.push('activated') },
  };
  globalThis.caches = {
    open: async key => {
      current = key;
      return { async addAll(urls) {
        assert.equal(active, 0);
        assert.ok(urls.length > 0 && urls.length <= 8);
        active++;
        try {
          await Promise.resolve();
          if (fail && requested.length) throw Error('interrupted');
          requested.push(...urls);
        } finally { active--; }
      }};
    },
    keys: async () => ['cerebro-shell:/lab/:old', 'cerebro-shell:/other/:old', 'cerebro-models-local', current],
    delete: async key => deleted.push(key),
  };
  t.after(() => { delete globalThis.self; delete globalThis.caches; });
  await import('../web/sw.js');
  function dispatch(name) {
    let promise;
    hooks[name]({ waitUntil(next) { promise = next; } });
    return promise;
  }
  await assert.rejects(dispatch('install'), /interrupted/);
  assert.deepEqual(claims, []);
  assert.deepEqual(deleted, []);
  fail = false;
  requested.length = 0;
  await dispatch('install');
  assert.deepEqual(claims, ['installed']);
  assert.equal(new Set(requested).size, requested.length);
  assert.ok(requested.length > 100);
  for (const url of requested) {
    assert.ok(url.startsWith('https://example.org/lab/'));
    const file = new URL('../web/' + url.slice('https://example.org/lab/'.length), import.meta.url);
    await fs.access(file);
  }
  for (const path of ['app/js/views/team-replays.mjs','lib/sleep-review.mjs','app/js/views/sleep-review.mjs','lib/brainvision-order.mjs',
    'lib/lesion-masks.mjs',
    'lib/vascular-review-worker.mjs',
    'lib/continuity-review.mjs',
    'app/js/views/continuity-review.mjs',
    'lib/vascular-review.mjs',
    'app/js/views/vascular-review.mjs',
    'lib/oncology-review.mjs',
    'app/js/views/oncology-review.mjs',
    'lib/sleep-transitions.mjs',
    'lib/sleep-transitions-evidence.mjs',
    'app/js/views/sleep-transitions.mjs',
    'lib/table-replay.mjs',
    'lib/table-replay-worker.mjs',
    'app/js/views/lab/recipes.mjs',
    'lib/signed-review.mjs',
    'lib/review-project.mjs',
    'app/js/review-key.mjs',
    'app/js/views/paired-screening.mjs',
    'app/js/views/signed-review.mjs',
    'app/js/views/project-bundle.mjs',
    'lib/project-bundle.mjs',
    'lib/state-replay.mjs','app/js/views/state-replay.mjs',
    'lib/session-repeatability.mjs',
    'app/js/views/session-repeatability.mjs',
    'lib/pediatric-review.mjs',
    'app/js/views/pediatric-review.mjs',
    'lib/longitudinal-review.mjs',
    'lib/longitudinal-review-evidence.mjs',
    'app/js/views/longitudinal-review.mjs',
    'lib/event-review.mjs', 'app/js/views/event-review.mjs', 'lib/eeg-routing.mjs', 'lib/eeg-reliability-evidence.mjs','app/js/views/signal-audit.mjs']) {
    assert.ok(requested.includes('https://example.org/lab/' + path),path);
  }
  await dispatch('activate');
  assert.deepEqual(claims, ['installed','activated']);
  assert.deepEqual(deleted, ['cerebro-shell:/lab/:old']);
});
