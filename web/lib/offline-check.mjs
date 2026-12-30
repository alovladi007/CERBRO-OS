// The controlling service worker identifies its own build. Never choose a cache by recency.
const counts = ['verified', 'missing', 'rejected', 'unreadable'];
const fields = ['type', 'version', 'digest', 'total', ...counts];

export function readShellReport(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== fields.length || !fields.every(key => Object.hasOwn(input, key)) ||
      input.type !== 'cerebro-shell-report-v1' || typeof input.version !== 'string' ||
      !/^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-[a-z0-9-]{1,40})?$/.test(input.version) ||
      typeof input.digest !== 'string' || !/^[0-9a-f]{64}$/.test(input.digest) ||
      !Number.isSafeInteger(input.total) || input.total < 1 || input.total > 512 ||
      counts.some(key => !Number.isSafeInteger(input[key]) || input[key] < 0 || input[key] > input.total) ||
      counts.reduce((sum, key) => sum + input[key], 0) !== input.total) {
    throw Error('Invalid offline check');
  }
  return Object.freeze(Object.fromEntries(fields.map(key => [key, input[key]])));
}

export function inspectShell(workers, expectedScript, timeout = 60000) {
  return new Promise((resolve, reject) => {
    const controller = workers?.controller;
    if (!controller || controller.scriptURL !== expectedScript || controller.state !== 'activated') {
      reject(Error('No controlling worker'));
      return;
    }
    const { port1, port2 } = new MessageChannel();
    function close() {
      clearTimeout(timer);
      workers.removeEventListener('controllerchange', fail);
      port1.close();
      port2.close();
    }
    function fail() {
      close();
      reject(Error('Offline check unavailable'));
    }
    const timer = setTimeout(fail, timeout);
    workers.addEventListener('controllerchange', fail);
    port1.onmessageerror = fail;
    port1.onmessage = event => {
      if (workers.controller !== controller || controller.state !== 'activated') return fail();
      try {
        const report = readShellReport(event.data);
        close();
        resolve(report);
      } catch { fail(); }
    };
    try { controller.postMessage({ type: 'cerebro-check-shell-v1' }, [port2]); }
    catch { fail(); }
  });
}
