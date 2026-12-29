// Private operator accounting for opt-in replay workers. No DB write or membership API.
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, openSync, opendirSync, readFileSync,
  readSync, realpathSync, statSync, writeSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
export const monitor = fileURLToPath(new URL('./replay_usage.py', import.meta.url));
const MONITOR_SHA = 'e8cf57d284597fa1148351237afb399a18fc984c8a5930309259188f3e9eb402';
const MAX_ROWS = 6000, ROW_LIMIT = 1024;
export const outcomes = ['verified', 'interrupted', 'worker', 'source', 'memory', 'timeout', 'mismatch'];
const sha = data => createHash('sha256').update(data).digest('hex');
const hex = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const within = (a, b) => a === b || a.startsWith(b + sep);
export function demand(ok) { if (!ok) throw Error('Invalid replay accounting evidence.'); }
const count = (x, max) => Number.isSafeInteger(x) && x >= 0 && x <= max;
const fields = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));

export function ticket(id, pin, n) {
  demand(typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id) && hex(pin) && count(n, 3) && n > 0);
  return sha(JSON.stringify(['cerebro-replay-attempt-v1', id, pin, n]));
}

export function receiptDigest(result) {
  return sha(JSON.stringify([result.fingerprint, result.python, result.wallMillis, result.cpuMillis, result.peakKiB]));
}

function directory(root) {
  demand(typeof root === 'string' && resolve(root) === root && realpathSync(root) === root &&
    !within(root, ROOT) && !within(ROOT, root));
  const stat = statSync(root);
  demand(stat.isDirectory() && stat.uid === process.getuid() && !(stat.mode & 0o077));
}

// Accept one canonical compact or two-space JSON value. This also rejects duplicate/escaped keys.
export function readInput(file, limit = 2*1024*1024) {
  directory(dirname(file));
  demand(realpathSync(file) === file);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    demand(stat.isFile() && stat.uid === process.getuid() && stat.nlink === 1 && !(stat.mode & 0o077)
      && stat.size > 0 && stat.size <= limit);
    const data = Buffer.alloc(stat.size+1);
    demand(readSync(fd, data) === stat.size && stat.ctimeMs === fstatSync(fd).ctimeMs);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, stat.size)).trim();
    const value = JSON.parse(text);
    demand(JSON.stringify(value) === text || JSON.stringify(value, null, 2) === text);
    return value;
  } finally { closeSync(fd); }
}

function size(root) {
  directory(root);
  const dir = opendirSync(root);
  let total = 0;
  try {
    for (let file; (file = dir.readSync());) {
      demand(++total <= MAX_ROWS && file.isFile() && /^[0-9]{4}\.json$/.test(file.name));
    }
  } finally { dir.closeSync(); }
  return total;
}

const location = (root, n) => join(root, String(n).padStart(4, '0') + '.json');
function checked(row, n) {
  const common = ['version', 'number', 'previous', 'ticket', 'event'];
  demand(row.version === 1 && row.number === n && (n === 1 ? row.previous === null : hex(row.previous)) &&
    hex(row.ticket));
  if (row.event === 'claim') {
    demand(fields(row, [...common, 'claimAgeMillis']) &&
      (row.claimAgeMillis === null || count(row.claimAgeMillis, Number.MAX_SAFE_INTEGER)));
  } else {
    demand(row.event === 'finish' &&
      fields(row, [...common, 'claim', 'outcome', 'accepted', 'receipt', 'wallMillis', 'cpuMicros', 'peakKiB']) &&
      hex(row.claim) && outcomes.includes(row.outcome) && [true, false, null].includes(row.accepted) &&
      (row.outcome === 'verified' ? hex(row.receipt) : row.receipt === null) &&
      (row.wallMillis === null || count(row.wallMillis, 86_400_000)) &&
      ((row.cpuMicros === null && row.peakKiB === null) ||
        (row.wallMillis !== null && count(row.cpuMicros, 86_400_000_000) && count(row.peakKiB, 16*1024*1024))));
  }
  return sha(JSON.stringify(row));
}

function read(root, n) {
  const envelope = readInput(location(root, n), ROW_LIMIT);
  demand(fields(envelope, ['row', 'digest']) && checked(envelope.row, n) === envelope.digest);
  return envelope;
}

export function ledger(root) {
  const records = new Map(), total = size(root);
  let previous = null;
  for (let n = 1; n <= total; n++) {
    const { row, digest } = read(root, n);
    demand(row.previous === previous);
    previous = digest;
    const entry = records.get(row.ticket);
    if (row.event === 'claim') {
      demand(!entry);
      records.set(row.ticket, { start: row, digest, end: null });
    } else {
      demand(entry && !entry.end && row.claim === entry.digest);
      entry.end = row;
    }
  }
  demand(size(root) === total);
  return records;
}

export function accountDirectory(root, caches) {
  directory(root);
  demand(process.platform === 'linux' && caches.every(cache => !within(root, cache) && !within(cache, root)));
  checkMonitor();
  ledger(root);
  return root;
}

export function checkMonitor() {
  demand(realpathSync(monitor) === monitor && sha(readFileSync(monitor)) === MONITOR_SHA);
}

export function room(root) {
  demand(size(root) <= MAX_ROWS-2);
}

function append(root, data) {
  const n = size(root) + 1;
  demand(n <= MAX_ROWS);
  const previous = n === 1 ? null : read(root, n-1).digest;
  const row = { version: 1, number: n, previous, ...data };
  const digest = checked(row, n), body = Buffer.from(JSON.stringify({ row, digest }) + '\n');
  demand(body.length <= ROW_LIMIT);
  const fd = openSync(location(root, n), 'wx', 0o600);
  try {
    demand(writeSync(fd, body) === body.length);
    fsyncSync(fd);
  } finally { closeSync(fd); }
  const dir = openSync(root, constants.O_DIRECTORY | constants.O_RDONLY | constants.O_NOFOLLOW);
  try { fsyncSync(dir); } finally { closeSync(dir); }
  return digest;
}

export async function startClaim(root, pool, job, stop) {
  const key = ticket(job.id, job.pin, job.attempts);
  // Only the first claim's age is a queue wait. A retry overwrites the previous transition time.
  let rows;
  try {
    ({ rows } = await pool.query(`SELECT round(1000*extract(epoch FROM (updated-created)))::text AS age
      FROM cerebro_replays WHERE id=$1 AND lease=$2 AND attempts=$3
      AND state='running' AND deadline>clock_timestamp()`, [job.id, job.lease, job.attempts]));
  } catch (error) {
    stop();
    throw error;
  }
  if (rows.length !== 1) stop();
  const age = rows[0]?.age;
  const claimAgeMillis = typeof age === 'string' && /^\d+$/.test(age) && Number.isSafeInteger(Number(age))
    ? Number(age) : null;
  const claim = append(root, { ticket: key, event: 'claim', claimAgeMillis });
  return { root, ticket: key, claim, wallMillis: null, cpuMicros: null, peakKiB: null };
}

export function endClaim(meter, result, accepted) {
  const { root, ticket, claim, wallMillis, cpuMicros, peakKiB } = meter;
  const outcome = result.failure ?? 'verified';
  append(root, { ticket, event: 'finish', claim, outcome, accepted,
    receipt: outcome === 'verified' ? receiptDigest(result) : null, wallMillis, cpuMicros, peakKiB });
}

export function capture(stream, meter) {
  let size = 0, text = '';
  stream.on('error', () => { size = Infinity; });
  stream.on('data', data => {
    size += data.length;
    if (size <= 256) text += data.toString();
  });
  return () => {
    if (!size || size > 256) return;
    try {
      const row = JSON.parse(text);
      if (fields(row, ['cpuMicros','peakKiB']) && count(row.cpuMicros, 86_400_000_000) &&
          count(row.peakKiB, 16*1024*1024)) Object.assign(meter, row);
    } catch { /* Missing usage stays unknown. */ }
  };
}
