// Run from the reviewed checkout. Keep the worker and server on the same release.
import { spawn } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { checkSource, exactReport, getMethods, sourceMethod } from '../server/replay-methods.mjs';
import { claimReplay, finishReplay, renewReplay } from '../server/replay-queue.mjs';

const runner = fileURLToPath(new URL('./replay_cpu.py', import.meta.url));
const cacheVars = { 'chb-annotations':'REPLAY_CHB_DIR', 'eeg-integrity':'REPLAY_EEG_DIR' };

export function workerConfig(env = process.env) {
  const methods = getMethods(env.REPLAY_METHODS);
  if (!methods.length) throw Error('Choose at least one approved method.');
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
  return { methods, python, roots };
}

export async function runMethod(config, method, signal) {
  checkSource(method.kind);
  if (signal?.aborted) return { failure:'interrupted' };
  const started = performance.now();
  const child = spawn(config.python, ['-I','-B',runner,sourceMethod(method.kind),config.roots[method.kind],method.scope], {
    shell:false, stdio:['ignore','pipe','ignore'], cwd:'/',
    env: { LANG:'C.UTF-8', PATH:'/usr/bin:/bin', OPENBLAS_NUM_THREADS:'1', OMP_NUM_THREADS:'1', MKL_NUM_THREADS:'1', NUMEXPR_NUM_THREADS:'1' }
  });
  let reason, size = 0;
  const chunks = [];
  const stop = failure => { reason ??= failure; child.kill('SIGKILL'); };
  const interrupt = () => stop('interrupted');
  signal?.addEventListener('abort',interrupt,{once:true});
  const timer = setTimeout(() => stop('timeout'),method.wallSeconds * 1000);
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
    if (status.error || status.sig) return { failure:'worker' };
    if (status.code) return { failure:status.code === 3 ? 'memory' : 'source' };
    const { report, peakKiB, cpuMillis, python } = JSON.parse(Buffer.concat(chunks).toString());
    if (!exactReport(method.kind,report)) return { failure:'mismatch' };
    checkSource(method.kind);
    return { fingerprint:method.expected, peakKiB, cpuMillis, wallMillis:Math.round(performance.now()-started), python };
  } catch {
    return { failure:'worker' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',interrupt);
  }
}

export async function pollOne(pool, config, { signal, runnerFn = runMethod, heartbeat = 15000 } = {}) {
  if (signal?.aborted) return null;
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
  let result;
  try {
    result = await runnerFn(config,method,controller.signal);
  } catch {
    result = { failure:'worker' };
  } finally {
    clearInterval(timer);
    signal?.removeEventListener('abort',stop);
    await renewal;
  }
  const accepted = await finishReplay(pool,job,method,result);
  return { method:method.kind, attempt:job.attempts, outcome:accepted ? (result.failure || 'verified') : 'superseded' };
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
  main().catch(() => { console.error('Replay worker stopped. Check the deployed release, private cache and database connection.'); process.exitCode = 1; });
