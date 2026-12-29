import test from 'node:test';
import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import path from 'node:path';
import { syncPreflight } from '../scripts/sync-preflight.mjs';

const common = {
  TRUST_PROXY: 'true', TRUSTED_PROXY_CIDRS: '192.0.2.5/32', SYNC_ENABLED: '1',
  SYNC_KEY: 'd5'.repeat(32), SYNC_ORIGIN: 'https://opaque-portal.example.invalid',
};
const file = {
  ...common, WORKERS: '1', WEB_ROOT: path.resolve('opaque-web'),
  SYNC_DATA_DIR: path.resolve('opaque-live'), SYNC_BACKUP_DIR: path.resolve('opaque-backup'),
};
const postgres = {
  ...common, DATABASE_URL: 'postgresql://opaque-user:opaque-pw@opaque-db.invalid/opaque-project?sslmode=verify-full',
};
const failures = result => result.gates.filter(g => !g.ok).map(g => g.name);

// No need to create directories, provision a second volume or connect to a service.
function storage() {
  const checked = [];
  const files = {
    realpath: async name => name,
    stat: async name => ({ isDirectory: () => true, mode: 0o700, dev: name === file.SYNC_DATA_DIR ? 1 : 2 }),
    access: async (name, flags) => { checked.push([name, flags]); },
  };
  return { checked, files };
}

async function checkPostgres(env) {
  let reads = 0;
  const files = new Proxy({}, { get() { reads++; throw Error('opaque-unexpected-read'); } });
  const result = await syncPreflight(env, files);
  assert.equal(reads, 0);
  assert.equal(result.mode, 'postgresql');
  assert.equal(result.ok, false);
  assert.ok(failures(result).includes('file-preflight-applicable'));
  assert.equal(result.gates.some(g => /volume|backup/.test(g.name)), false);
  assert.doesNotMatch(JSON.stringify(result), /opaque-|192\.0\.2\.5|d5d5d5d5|postgresql?:\/\//i);
  return result;
}

test('only a compatible file configuration can pass the file release gate', async () => {
  const { checked, files } = storage();
  const result = await syncPreflight({ ...file, DATABASE_URL: '', REPLAY_METHODS: '' }, files);
  assert.equal(result.mode, 'file');
  assert.equal(result.status, 'file-preflight-passed');
  assert.equal(result.ok, true);
  assert.equal(result.configurationOk, true);
  assert.deepEqual(result.unusedOptions, []);
  assert.deepEqual(failures(result), []);
  const rwx = constants.R_OK | constants.W_OK | constants.X_OK;
  assert.deepEqual(checked, [[file.SYNC_DATA_DIR, rwx], [file.SYNC_BACKUP_DIR, rwx]]);
  assert.doesNotMatch(JSON.stringify(result), /opaque-|d5d5d5d5/);
});

test('file replay methods cannot pass even with valid volumes, HTTPS and backup settings', async () => {
  for (const REPLAY_METHODS of ['chb-annotations', 'eeg-integrity,neonatal-agreement', 'opaque-unknown', ' ']) {
    const result = await syncPreflight({ ...file, REPLAY_METHODS }, storage().files);
    assert.equal(result.ok, false);
    assert.equal(result.configurationOk, false);
    assert.equal(result.status, 'configuration-rejected');
    assert.deepEqual(failures(result), ['replay-storage-compatibility']);
    assert.doesNotMatch(JSON.stringify(result), /opaque-|chb-annotations|eeg-integrity|neonatal-agreement/);
  }
});

test('file volume separation, permissions, workers, schedule and logging remain mandatory', async () => {
  for (const overrides of [
    { WORKERS: 'auto' }, { WORKERS: '' }, { SYNC_DATA_DIR: '' }, { SYNC_BACKUP_DIR: '' },
    { SYNC_BACKUP_DIR: path.join(file.SYNC_DATA_DIR, 'sub') }, { SYNC_BACKUP_DIR: file.WEB_ROOT },
    { SYNC_BACKUP_INTERVAL_MINUTES: '35792' }, { SYNC_BACKUP_KEEP: '0' }, { LOG: 'false' },
  ]) {
    assert.equal((await syncPreflight({ ...file, ...overrides }, storage().files)).ok, false);
  }
  for (const overrides of [
    { stat: async () => ({ isDirectory: () => true, mode: 0o700, dev: 1 }) },
    { stat: async name => ({ isDirectory: () => true, mode: 0o750, dev: name === file.SYNC_DATA_DIR ? 1 : 2 }) },
    { access: async name => { throw Error('denied ' + name); } },
  ]) {
    const result = await syncPreflight(file, { ...storage().files, ...overrides });
    assert.deepEqual(failures(result), ['private-separate-volume']);
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /opaque-|denied/);
  }
});

test('PostgreSQL can pass configuration checks but never the file gate, even with file settings', async () => {
  for (const WORKERS of [undefined, '1', '3', 'auto']) {
    const result = await checkPostgres({ ...postgres, WORKERS, REPLAY_METHODS: 'neonatal-agreement,eeg-integrity' });
    assert.equal(result.status, 'postgresql-recovery-unverified');
    assert.equal(result.configurationOk, true);
    assert.deepEqual(failures(result), ['file-preflight-applicable']);
    assert.deepEqual(result.unusedOptions, []);
  }
  const mixed = await checkPostgres({ ...file, ...postgres, SYNC_BACKUP_KEEP: 'opaque-irrelevant',
    SYNC_BACKUP_INTERVAL_MINUTES: '0' });
  assert.equal(mixed.configurationOk, true);
  assert.deepEqual(mixed.unusedOptions,
    ['SYNC_DATA_DIR', 'SYNC_BACKUP_DIR', 'SYNC_BACKUP_INTERVAL_MINUTES', 'SYNC_BACKUP_KEEP']);
});

test('PostgreSQL rejects unsupported settings without falling back to the file checks or echoing inputs', async () => {
  for (const [overrides, gate] of [
    [{ DATABASE_URL: ' ' }, 'postgresql-url-format'],
    [{ DATABASE_URL: 'https://opaque-host.invalid/db' }, 'postgresql-url-format'],
    [{ DATABASE_URL: 'postgres://' }, 'postgresql-url-format'],
    [{ DATABASE_URL: 'postgres://opaque-user:%xx@opaque-db.invalid/db' }, 'postgresql-url-format'],
    [{ REPLAY_METHODS: 'opaque-invalid' }, 'replay-storage-compatibility'],
    [{ REPLAY_METHODS: 'eeg-archive,eeg-archive' }, 'replay-storage-compatibility'],
    [{ WORKERS: '2x' }, 'postgresql-workers'],
    [{ SYNC_ENABLED: '0' }, 'postgresql-https-sync'],
    [{ SYNC_ORIGIN: 'http://opaque-local.invalid' }, 'postgresql-https-sync'],
    [{ TRUSTED_PROXY_CIDRS: '0.0.0.0/0' }, 'explicit-trusted-ingress-cidrs'],
    [{ SYNC_KEY: 'opaque-bad-key' }, 'encryption-key-format'],
    [{ LOG: '0' }, 'operator-logs'],
  ]) {
    const result = await checkPostgres({ ...file, ...postgres, ...overrides });
    assert.equal(result.configurationOk, false);
    assert.equal(result.status, 'configuration-rejected');
    assert.deepEqual(failures(result), [gate, 'file-preflight-applicable']);
  }
});
