// Offline operator-only summary. No database requests and no worker credentials.
import { pathToFileURL } from 'node:url';
import { pilotSummary } from './pilot-measures.mjs';
import { demand, ledger, outcomes, readInput, receiptDigest, ticket } from './replay-accounting.mjs';

const closed = new Set(['failed','cancelled','verified']);
function classify(job, n, entry) {
  const last = n === job.attempts;
  if (!entry) return 'missing';
  if (!entry.end) return last && job.state === 'running' ? 'inFlight' : 'missingFinish';
  const { accepted, outcome, receipt } = entry.end;
  if (accepted === null) return 'unconfirmed';
  if (!accepted) {
    demand(!last || job.state === 'running' || job.state === 'cancelled' ||
      (n === 3 && job.state === 'failed' && job.failure === 'interrupted'));
    return last && job.state === 'cancelled' ? 'cancelled' : 'superseded';
  }
  if (outcome === 'interrupted' && n < 3) {
    demand(!last || job.state === 'queued' || job.state === 'cancelled');
    return 'requeued';
  }
  demand(last);
  if (outcome === 'verified') {
    demand(job.state === 'verified' && receiptDigest(job.result) === receipt);
    return 'verified';
  }
  demand(job.state === 'failed' && job.failure === outcome);
  return 'failed';
}

function totals(numbers) {
  const known = numbers.filter(Number.isSafeInteger);
  const sum = known.reduce((a,b) => a+b, 0);
  demand(Number.isSafeInteger(sum));
  return { measured: known.length, missing: numbers.length-known.length,
    measuredSum: known.length ? sum : null, maximum: known.length ? Math.max(...known) : null };
}

function usage(rows) {
  const counter = k => totals(rows.map(row => row.end?.[k]));
  const { measured, missing, maximum } = counter('peakKiB');
  return { attempts: rows.length, cpuMicros: counter('cpuMicros'), wallMillis: counter('wallMillis'),
    peakKiB: { measured, missing, maximum } };
}

// One integer rate and one final rounding. Do not approximate a bill from peak memory or queue age.
function pricing(rate, pilot, rows, cpu) {
  const verified = pilot.observedStates.verified;
  const gate = !pilot.reconciled ? 'unreconciled-jobs' :
    pilot.observedStates.queued || pilot.observedStates.running ? 'open-jobs' :
    rows.some(r => r.status === 'unconfirmed') ? 'unconfirmed-publication' :
    cpu.missing ? 'uncaptured-usage' : !cpu.measured ? 'no-measured-attempts' : null;
  if (rate !== null) {
    demand(rate && Object.keys(rate).sort().join(',') === 'currency,microsPerHour,unit' &&
      rate.unit === 'cpu-hour' && ['USD','EUR','GBP','CAD','AUD','CHF','JPY'].includes(rate.currency) &&
      typeof rate.microsPerHour === 'string' && /^(0|[1-9]\d{0,17})$/.test(rate.microsPerHour));
  }
  const reason = rate ? gate : 'no-rate';
  const estimate = divisor => {
    const denominator = 3_600_000_000n * BigInt(divisor);
    return String((BigInt(cpu.measuredSum) * BigInt(rate.microsPerHour) + denominator/2n) / denominator);
  };
  return { rate, unpricedObservedAttempts: rate ? cpu.missing : rows.length, reason,
    measuredEstimateMicros: rate && cpu.measured ? estimate(1) : null,
    fullEstimateMicros: reason ? null : estimate(1),
    perVerifiedEstimateMicros: reason || !verified ? null : estimate(verified),
    settledExpense: pilot.cost };
}

export function costReport(window, root, rate = null) {
  demand(window?.schema === 'cerebro-pilot-window-v1');
  const pilot = pilotSummary(window); // Validates unique receipts, methods, result pins and the original submission set.
  const records = ledger(root), rows = [], beforeClaim = [], firstWait = [];
  for (const job of window.receipts) {
    const duration = Date.parse(job.updated)-Date.parse(job.created);
    if (!job.attempts && job.state === 'cancelled') beforeClaim.push(duration);
    for (let n = 1; n <= 3; n++) {
      const entry = records.get(ticket(job.id, job.method.pin, n));
      if (n > job.attempts) {
        demand(!entry); // The supplied receipt is older than this job's captured attempt history.
        continue;
      }
      const age = entry?.start.claimAgeMillis;
      if (age != null) demand(age <= duration+1); // PostgreSQL clocks cross the wire at millisecond precision.
      if (n === 1) firstWait.push(age);
      rows.push({ status: classify(job, n, entry), retry: n > 1, end: entry?.end });
    }
  }
  const group = status => usage(rows.filter(r => r.status === status));
  const names = ['verified','failed','requeued','cancelled','superseded','unconfirmed','missing','missingFinish','inFlight'];
  const byDisposition = Object.fromEntries(names.map(name => [name, group(name)]));
  const byWorkerOutcome = Object.fromEntries(outcomes.map(name => [name,
    usage(rows.filter(row => row.end?.outcome === name))]));
  const attempts = usage(rows);
  const retry = usage(rows.filter(row => row.retry));
  return {
    schema: 'cerebro-replay-costs-v1',
    jobs: { submitted: pilot.submitted, reconciled: pilot.reconciled, observed: pilot.observed,
      missingReceipts: pilot.missingReceipts, states: pilot.observedStates, failureReasons: pilot.observedFailureReasons,
      cancelledBeforeClaim: beforeClaim.length },
    queue: { firstWaitMillis: totals(firstWait), cancelledBeforeClaimMillis: totals(beforeClaim),
      retryWaitMillis: totals(Array(retry.attempts).fill(null)) },
    observedAttempts: attempts, retries: retry, byDisposition, byWorkerOutcome,
    evidence: { chainChecked: true, capturedClaims: rows.length-byDisposition.missing.attempts,
      capturedFinishes: rows.filter(row => row.end).length,
      possibleAbandonments: byDisposition.missingFinish.attempts },
    pricing: pricing(rate, pilot, rows, attempts.cpuMicros),
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [root, input, rate, ...extra] = process.argv.slice(2);
  try {
    demand(root && input && !extra.length);
    const result = costReport(readInput(input), root, rate === undefined ? null : readInput(rate, 512));
    console.log(JSON.stringify(result, null, 2));
  } catch {
    console.error('Accounting unavailable. Check private ledger, receipt window and optional CPU rate.');
    process.exitCode = 2;
  }
}
