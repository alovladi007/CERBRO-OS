// Compare detached local PostgreSQL rehearsal receipts against the installed queue methods.
// Does not open the database, run analysis code or contact a service.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { availableMethods, checkSource } from '../server/replay-methods.mjs';

export const reviewedSet = 'fe0f1f0790f66042bf7382671da010d7bdffea646f983e80571b7e6013e693e4';
const earlier = new Set([
  '654d52c87d5937ebb73b286b61cccf72dcde193495799ece7809fd953ff5248b',
  'd17f17532c5cf779002d01876ae241e2f671a2912fcc5e874a00ab21d9341abb',
  '174fa086132044205d7883ce6c15e083aed612e2bfc761b13b4f79fbb0f0d718'
]);
const maxBytes = 256 * 1024;
const sha = data => createHash('sha256').update(data).digest('hex');
const pretty = value => JSON.stringify(value, null, 2) + '\n';
const requireMatch = b => { if (!b) throw Error('Invalid rehearsal evidence.'); };
const exact = (o, names) => requireMatch(o !== null && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).length === names.length && names.every(key => Object.hasOwn(o, key)));
const measured = n => requireMatch(Number.isSafeInteger(n) && n >= 0);
const fields = ['schema','method','methodPin','state','failure','attempts','interruptionRequested',
  'setupMillis','submitToResultMillis','workerReconnectMillis','restoreMillis','workerLoginChecks',
  'generatedTeam','humanReview','decision','restoredReceiptMatches','measurement','usage'];

function reviewRun(row, methods, seen) {
  exact(row, ['sha256','receipt']);
  const {sha256, receipt:r} = row;
  requireMatch(sha(pretty(r)) === sha256 && !seen.has(sha256));
  seen.add(sha256);
  // Only three pinned historical receipts predate the timer field. Do not infer its value.
  const legacy = earlier.has(sha256);
  exact(r, legacy ? fields : [...fields,'interruptAfterMillis']);
  const spec = methods.get(r.method);
  requireMatch(spec && r.methodPin === spec.pin && r.schema === 'cerebro-team-replay-drill-v1');
  requireMatch(r.generatedTeam === true && r.humanReview === false &&
    r.restoredReceiptMatches === true && r.workerLoginChecks === 'passed');
  const interrupted = r.interruptionRequested;
  requireMatch(typeof interrupted === 'boolean' && r.attempts === (interrupted ? 2 : 1));
  for (const n of [r.setupMillis, r.submitToResultMillis, r.restoreMillis]) measured(n);
  const u = r.usage;
  exact(u, ['firstWaitMillis','attemptCpuMicros','peakAttemptKiB','interruptedCpuMicros','settledCost']);
  for (const n of [u.firstWaitMillis, u.attemptCpuMicros, u.peakAttemptKiB]) measured(n);
  requireMatch(u.settledCost === null);
  if (interrupted) {
    measured(r.workerReconnectMillis);
    measured(u.interruptedCpuMicros);
    requireMatch(u.interruptedCpuMicros <= u.attemptCpuMicros);
    if (!legacy) {
      requireMatch(r.interruptAfterMillis === 250 ||
        (r.interruptAfterMillis === 10000 && ['eeg-integrity','eeg-archive'].includes(r.method)));
    }
  } else {
    requireMatch(r.workerReconnectMillis === null && u.interruptedCpuMicros === null &&
      (legacy || r.interruptAfterMillis === null));
  }
  const delay = r.interruptAfterMillis ?? 0;
  const minimum = (r.workerReconnectMillis ?? 0) + delay;
  const success = r.state === 'verified';
  if (success) {
    requireMatch(r.failure === null && r.decision === 'investigate');
    const m = r.measurement;
    exact(m,['wallMillis','cpuMillis','peakKiB']);
    for (const n of Object.values(m)) measured(n);
    // Both intervals use the local monotonic clock. Allow each rounded reading its own error.
    requireMatch(m.peakKiB > 0 && m.wallMillis + minimum <= r.submitToResultMillis + 3);
  } else {
    requireMatch(r.state === 'failed' && r.decision === null && r.measurement === null &&
      ['timeout','memory','source','mismatch','worker'].includes(r.failure) &&
      minimum <= r.submitToResultMillis + 3);
  }
  return {sha256, method:r.method, attempts:r.attempts, state:r.state, failure:r.failure,
    interruption:!interrupted ? 'none' : legacy ? 'delay-unrecorded' : delay === 250 ? '250ms' : '10s',
    workerReconnectMillis:r.workerReconnectMillis, submitToResultMillis:r.submitToResultMillis,
    restoreMillis:r.restoreMillis, interruptedCpuMicros:u.interruptedCpuMicros,
    attemptCpuMicros:u.attemptCpuMicros, peakAttemptKiB:u.peakAttemptKiB};
}

export function reviewDrills(bytes, expected) {
  requireMatch(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= maxBytes &&
    typeof expected === 'string' && sha(bytes) === expected);
  const d = JSON.parse(bytes.toString('utf8'));
  requireMatch(bytes.equals(Buffer.from(pretty(d))));
  exact(d,['schema','runs']);
  requireMatch(d.schema === 'cerebro-drill-set-v1' && Array.isArray(d.runs) &&
    d.runs.length > 0 && d.runs.length <= 128);
  const catalog = availableMethods();
  for (const {kind} of catalog) checkSource(kind);
  const methods = new Map(catalog.map(m => [m.kind,m]));
  const seen = new Set();
  const runs = d.runs.map(row => reviewRun(row,methods,seen));
  const count = list => list.reduce((n, r) => n + r.attempts, 0);
  const coverage = catalog.map(({kind, pin}) => {
    const inputs = runs.filter(x => x.method === kind);
    const verified = inputs.filter(x => x.state === 'verified');
    return {method:kind, methodPin:pin, reports:inputs.length, attempts:count(inputs),
      verified:verified.length, failures:inputs.length - verified.length,
      verifiedAfterRetry:verified.filter(x => x.attempts === 2).length};
  });
  return {schema:'cerebro-drill-review-v1', setSha256:expected, reports:runs.length,
    attempts:count(runs), failures:runs.filter(x => x.state === 'failed').length,
    methodsWithVerifiedReport:coverage.filter(x => x.verified).length,
    methodsWithoutVerifiedReport:coverage.filter(x => !x.verified).map(x => x.method),
    missingRetryEvidence:coverage.filter(x => !x.verifiedAfterRetry).map(x => x.method),
    coverage, runs, generatedTeams:true, humanReviews:0, freshExecutions:0, billedCost:null,
    limitations:'Checks the supplied set only. Matching receipts cannot prove completeness, independent operation, durable backups, off-site recovery or production readiness.'};
}

async function stdinBytes() {
  const parts = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    requireMatch(length <= maxBytes);
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [mode,expected,...rest] = process.argv.slice(2);
    requireMatch(rest.length === 0 && ((mode === '--published' && expected === undefined) ||
      (mode === '--expect-set' && /^[0-9a-f]{64}$/.test(expected))));
    const report = mode === '--published'
      ? reviewDrills(readFileSync(new URL('../docs/TEAM-REPLAY-RECEIPTS.json',import.meta.url)),reviewedSet)
      : reviewDrills(await stdinBytes(),expected);
    process.stdout.write(pretty(report));
    if (report.failures) process.exitCode = 2;
  } catch {
    console.error('Receipt check stopped. Check the set digest, exact JSON and installed worker versions.');
    process.exitCode = 1;
  }
}
