import { fileURLToPath } from 'node:url';
import { restoreSnapshot } from '../server/sync-restore.mjs';

const [snapshot, destination, ...extra] = process.argv.slice(2);
try {
  if (extra.length || !snapshot || !destination) throw Error('Usage: npm run sync:restore -- SNAPSHOT.enc NEW_DIRECTORY (SYNC_KEY must be injected securely).');
  const result = await restoreSnapshot({
    snapshot, destination, key: process.env.SYNC_KEY,
    webRoot: process.env.WEB_ROOT || fileURLToPath(new URL('../web', import.meta.url)),
    protectedDirectories: [process.env.SYNC_DATA_DIR, process.env.SYNC_BACKUP_DIR],
  });
  console.log(JSON.stringify({ status: 'isolated-restore-complete', ...result }));
} catch (error) {
  // Filesystem errors may contain paths; do not leak them to central logs.
  console.error(error.code ? 'Restore failed: ' + error.code : error.message);
  process.exitCode = 1;
}
