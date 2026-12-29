// Compare detached local PostgreSQL rehearsal receipts against the installed queue methods.
// Does not open the database, run analysis code or contact a service.
import { assembleDrills } from '../web/lib/replay-drill-receipts.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { availableMethods, checkSource } from '../server/replay-methods.mjs';

export const reviewedSet = '403857bebe05819d11aa0ff294feadf637f83dcfdb8823492913045ee15e53ca';
const maxBytes = 256 * 1024;
const sha = data => createHash('sha256').update(data).digest('hex');
const pretty = value => JSON.stringify(value, null, 2) + '\n';
const requireMatch = b => { if (!b) throw Error('Invalid rehearsal evidence.'); };
export function reviewDrills(bytes, expected) {
  requireMatch(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= maxBytes &&
    typeof expected === 'string' && sha(bytes) === expected);
  const d = JSON.parse(bytes.toString('utf8'));
  requireMatch(bytes.equals(Buffer.from(pretty(d))));
  requireMatch(Array.isArray(d?.runs) && d.runs.length > 0 && d.runs.length <= 128);
  const catalog = availableMethods();
  for (const {kind} of catalog) checkSource(kind);
  return assembleDrills(d, expected, catalog, d.runs.map(row => sha(pretty(row.receipt))));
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
