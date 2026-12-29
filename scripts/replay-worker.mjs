// Run from the reviewed checkout. Keep the worker and server on the same release.
import { spawn } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { repeatPair } from './replay-study-pair.mjs';
import { checkSource, exactReport, getMethods, sourceMethod, repeatedStudy } from '../server/replay-methods.mjs';
import { claimReplay, finishReplay, renewReplay } from '../server/replay-queue.mjs';
import { accountDirectory, capture, checkMonitor, endClaim, monitor, room, startClaim } from './replay-accounting.mjs';

const runner = fileURLToPath(new URL('./replay_cpu.py', import.meta.url));
const observers = fileURLToPath(new URL('./replay_observers.py', import.meta.url));
const study = fileURLToPath(new URL('./replay_study.py', import.meta.url));
const cacheVars = { 'neonatal-intervals':'REPLAY_NEONATAL_DIR', 'epi-motion':'REPLAY_EPI_DIR',
  'state-donors':'REPLAY_CONNECTOME_DIR', 'neonatal-agreement':'REPLAY_NEONATAL_DIR', 'chb-annotations':'REPLAY_CHB_DIR', 'eeg-integrity':'REPLAY_EEG_DIR' };

export function workerConfig(env = process.env) {
  const methods = getMethods(env.REPLAY_METHODS);
  if (!methods.length) throw Error('Choose at least one approved method.');
  if (methods.some(m=>m.kind==='epi-motion') &&
      methods.some(m=>['neonatal-agreement','neonatal-intervals','state-donors'].includes(m.kind)))
    throw Error('Use separate workers for the frozen EPI and transfer environments.');
  const python = env.REPLAY_PYTHON;
  if (!python || !isAbsolute(python) || !statSync(python).isFile()) throw Error('Specify an absolute Python executable.');
  const roots = {};
  for (const { kind } of methods) {
    checkSource(kind);
    const dir = env[cacheVars[sourceMethod(kind)]];
    if (!dir || !isAbsolute(dir) || realpathSync(dir) !== dir || !statSync(dir).isDirectory() || (statSync(dir).mode & 0o077))
      throw Error('Each cache must be an operator-private directory at its canonical path.');
    roots[kind] = dir;
  }
  const config = { methods, python, roots };
  if (env.REPLAY_ACCOUNTING_DIR !== undefined)
    config.accounting = accountDirectory(env.REPLAY_ACCOUNTING_DIR, Object.values(roots));
  return config;
}

export async function runMethod(config, method, signal, meter) {
  if (!repeatedStudy(method.kind)) return runChild(config,method,signal,meter,method.wallSeconds*1000);
  return repeatPair(method,signal,meter,(pass,remaining)=>runChild(config,method,signal,pass,remaining));
}

async function runChild(config, method, signal, meter, timeout) {
  checkSource(method.kind);
  if (signal?.aborted) return { failure:'interrupted' };
  if (meter) checkMonitor();
  const started = performance.now();
  const program = repeatedStudy(method.kind) ? study : method.kind==='neonatal-agreement' ? observers : runner;
  const child = spawn(config.python, ['-I','-B',meter ? monitor : program,sourceMethod(method.kind),config.roots[method.kind],method.scope], {
    shell:false, stdio:meter ? ['ignore','pipe','ignore','pipe'] : ['ignore','pipe','ignore'], cwd:'/',
    detached:!!meter,
    env: { ...(repeatedStudy(method.kind)?{MALLOC_ARENA_MAX:'2'}:{}), LANG:'C.UTF-8', PATH:'/usr/bin:/bin', OPENBLAS_NUM_THREADS:'1', OMP_NUM_THREADS:'1', MKL_NUM_THREADS:'1', NUMEXPR_NUM_THREADS:'1' }
  });
  const usage = meter && capture(child.stdio[3], meter);
  let reason, fallback, size = 0;
  const chunks = [];
  const stop = failure => {
    if (reason) return;
    reason = failure;
    if (!meter) return void child.kill('SIGKILL');
    // Let the monitor stop and reap its own child. Bound an unresponsive monitor as well.
    child.stdio[3].write('x');
    fallback = setTimeout(() => {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Group already exited. */ }
      }
    }, 1000);
  };
  const interrupt = () => stop('interrupted');
  signal?.addEventListener('abort',interrupt,{once:true});
  const timer = setTimeout(() => stop('timeout'),timeout);
  child.stdout.on('data', chunk => {
    size += chunk.length;
    if (size > 131072) stop('worker');
    else chunks.push(chunk);
  });
  try {
    const status = await new Promise(resolve => {
      child.once('error', () => resolve({ error:true }));
      child.once('close', (code, sig) => resolve({ code, sig }));
    });
    if (reason) return { failure:reason };
    if (status.error || status.sig || (meter && ![0, 2, 3].includes(status.code))) return { failure:'worker' };
    if (status.code) return { failure:status.code === 3 ? 'memory' : 'source' };
    const payload = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
    if (repeatedStudy(method.kind)) {
      if (!payload || Object.keys(payload).sort().join(',')!=='cpuMillis,peakKiB,python,serialized')
        return {failure:'worker'};
      return payload;
    }
    const { report, peakKiB, cpuMillis, python } = payload;
    if (!exactReport(method.kind,report)) return { failure:'mismatch' };
    checkSource(method.kind);
    return { fingerprint:method.expected, peakKiB, cpuMillis, wallMillis:Math.round(performance.now()-started), python };
  } catch {
    return { failure:'worker' };
  } finally {
    clearTimeout(fallback);
    usage?.();
    clearTimeout(timer);
    signal?.removeEventListener('abort',interrupt);
  }
}

export async function pollOne(pool, config, { signal, runnerFn = runMethod, heartbeat = 15000 } = {}) {
  if (signal?.aborted) return null;
  if (config.accounting) room(config.accounting);
  const job = await claimReplay(pool,config.methods);
  if (!job) return null;
  const method = config.methods.find(m => m.pin === job.pin && m.kind === job.method);
  if (!method) throw Error('Invalid queued analysis.');
  const controller = new AbortController(), stop = () => controller.abort();
  signal?.addEventListener('abort',stop,{once:true});
  if (signal?.aborted) stop();
  let renewal;
  const timer = setInterval(() => {
    if (renewal) return;
    renewal = renewReplay(pool,job).then(alive => { if (!alive) stop(); },stop).finally(() => { renewal = null; });
  }, heartbeat);
  let result, meter, incomplete = false;
  if (config.accounting) {
    try { meter = await startClaim(config.accounting, pool, job, stop); }
    catch { incomplete = true; }
  }
  const started = performance.now();
  try {
    result = meter ? await runnerFn(config,method,controller.signal,meter) : await runnerFn(config,method,controller.signal);
  } catch {
    result = { failure:'worker' };
  } finally {
    if (meter) meter.wallMillis = Math.round(performance.now() - started);
    clearInterval(timer);
    signal?.removeEventListener('abort',stop);
    await renewal;
  }
  let accepted = null;
  try {
    accepted = await finishReplay(pool,job,method,result);
  } finally {
    if (meter) {
      try { endClaim(meter, result, accepted); }
      catch { incomplete = true; }
    }
  }
  const summary = { method:method.kind, attempt:job.attempts, outcome:accepted ? (result.failure || 'verified') : 'superseded' };
  if (config.accounting) summary.accounting = incomplete ? 'incomplete' : meter.cpuMicros === null ? 'unmeasured' : 'recorded';
  return summary;
}

async function main() {
  const once = process.argv[2] === '--once';
  if (process.argv.length > (once ? 3 : 2) || !process.env.DATABASE_URL) throw Error('Missing database or bad invocation.');
  const config = workerConfig();
  const pg = (await import('pg')).default;
  const pool = new pg.Pool({ connectionString:process.env.DATABASE_URL, max:2, connectionTimeoutMillis:10000, statement_timeout:15000 });
  const controller = new AbortController();
  for (const event of ['SIGTERM','SIGINT']) process.once(event,() => controller.abort());
  pool.on('error',() => controller.abort());
  try {
    do {
      const next = await pollOne(pool,config,{signal:controller.signal});
      if (next) console.log(JSON.stringify(next));
      if (next?.accounting === 'incomplete') {
        console.error('Worker claim processed with incomplete accounting. Check the private ledger before restarting.');
        process.exitCode = 1;
        break;
      }
      if (once) {
        if (next && next.outcome !== 'verified') process.exitCode = 1;
        break;
      }
      if (!next && !controller.signal.aborted) await sleep(2500);
    } while (!controller.signal.aborted);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]))
  main().catch(() => {
    console.error('Replay worker stopped. Check the deployed release, private cache and database connection.');
    if (process.env.REPLAY_ACCOUNTING_DIR !== undefined)
      console.error('Check the private accounting directory, capacity and integrity before restarting.');
    process.exitCode = 1;
  });
