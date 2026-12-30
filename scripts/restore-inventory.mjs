#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import * as postgres from '../server/restore-inventory.mjs';
import { main, runInventory } from './recovery-command.mjs';

export async function run(argv, env) {
  return runInventory(argv, { databaseUrl: env.RECOVERY_DATABASE_URL, key: env.SYNC_KEY,
    evidenceKey: env.RECOVERY_EVIDENCE_KEY, webRoot: env.WEB_ROOT }, postgres);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(run, 'Recovery check failed. Verify arguments, isolated database, keys and private inventory.');
