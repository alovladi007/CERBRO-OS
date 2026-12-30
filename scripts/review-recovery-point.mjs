#!/usr/bin/env node
// Inspect a retained source inventory without opening a project store or a database.
import { pathToFileURL } from 'node:url';
import { authenticateInventory as fileInventory } from '../server/file-restore-inventory.mjs';
import { authenticateInventory as postgresInventory } from '../server/restore-inventory.mjs';
import { requireCheck, maxReceipt, validDigest } from '../server/recovery-evidence.mjs';
import { readBounded } from '../server/recovery-files.mjs';
import { main, privatePath } from './recovery-command.mjs';

export async function run(argv, env) {
  const [storage, filename, digest, captured] = argv;
  requireCheck(argv.length === 4 && (storage === 'file' || storage === 'postgres') &&
    filename && validDigest(digest) && validDigest(env.RECOVERY_EVIDENCE_KEY) &&
    typeof captured === 'string' && new Date(captured).toISOString() === captured);
  const path = await privatePath(filename, env.WEB_ROOT);
  const bytes = await readBounded(path, 1, maxReceipt, true);
  const authenticate = storage === 'file' ? fileInventory : postgresInventory;
  const data = authenticate(bytes, digest, env.RECOVERY_EVIDENCE_KEY);
  requireCheck(data.captured === captured);

  // Accept only the exact encoding produced by capture. Do not pass arbitrary
  // receipt fields to the reviewer, even if an evidence key holder added them.
  const { schema, salt, rows, exposure, ciphertext } = data;
  const envelope = { schema, captured, salt, rows, exposure };
  if (storage === 'file') envelope.ciphertext = ciphertext;
  const { tag } = JSON.parse(bytes.toString('utf8'));
  requireCheck(bytes.equals(Buffer.from(JSON.stringify({ data: envelope, tag }) + '\n')));
  return {
    schema: 'cerebro-recovery-point-review-v1', storage, inventorySchema: schema,
    captured, digest, counts: Object.fromEntries(Object.entries(rows).map(([kind, entries]) => [kind, entries.length])),
    sourceExclusions: exposure, restoredStateChecked: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(run, 'Recovery point unavailable. Check storage mode, private inventory, evidence key and independent record.');
