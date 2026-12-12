import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../web/app/js/ui.mjs';

test('worker failure rejects all outstanding requests and permits retry', async () => {
  const original = globalThis.Worker;
  const instances = [];
  class FakeWorker {
    constructor() { instances.push(this); }
    postMessage(message) { this.message = message; }
    terminate() { this.terminated = true; }
  }
  globalThis.Worker = FakeWorker;
  try {
    const first = compute('example');
    const second = compute('example');
    const rejected = Promise.all([assert.rejects(first, /worker failed/), assert.rejects(second, /worker failed/)]);
    instances[0].onerror();
    await rejected;
    assert.equal(instances[0].terminated, true);
    const retry = compute('example');
    assert.equal(instances.length, 2);
    instances[1].onmessage({ data: { id: instances[1].message.id, result: 42 } });
    assert.equal(await retry, 42);
    instances[1].onmessageerror();
  } finally { globalThis.Worker = original; }
});
