#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import * as pilot from '../server/file-restore-inventory.mjs';
import { main, privatePath, runInventory } from './recovery-command.mjs';

export async function run(argv, env) {
  const [action, filename, ...args] = argv;
  if (!filename) throw Error('Usage error.');
  const snapshot = await privatePath(filename, env.WEB_ROOT, { snapshot: true });
  return runInventory([action, ...args], { snapshot, key: env.SYNC_KEY,
    evidenceKey: env.RECOVERY_EVIDENCE_KEY, webRoot: env.WEB_ROOT }, pilot);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(run, 'File recovery check failed. Verify arguments, stopped pilot, keys and private files.');
