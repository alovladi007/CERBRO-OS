# Interpreting the sync preflight

`npm run sync:preflight` checks the [single-file pilot release requirements](SYNC.md#production-release-gate-operator).
Run it in the deployment environment as the service user. Supply settings through the
existing secret manager. Keep secrets out of commands, tickets and logs. The command
emits fixed status codes, gate names, booleans and the names of unused options.

| Status | Exit | Interpretation |
| --- | --- | --- |
| `file-preflight-passed` | 0 | The file configuration and local directory checks passed. A restore drill is still required. |
| `configuration-rejected` | 1 | Inspect failed gates for the selected storage mode and correct the configuration. |
| `postgresql-recovery-unverified` | 1 | The PostgreSQL settings passed the listed checks. Obtain separate database recovery evidence. |

`mode` follows the server’s choice. An empty or absent `DATABASE_URL` selects
`file`. Any nonempty value selects `postgresql`, even a malformed URL.
`configurationOk` summarizes the checks for that mode. Only `ok` controls the
exit code. For PostgreSQL the additional `file-preflight-applicable` gate always
fails because the built-in encrypted file snapshots do not cover that store.

Both modes check enabled sync, an exact HTTPS origin, explicit trusted ingress CIDRs,
key format and enabled logging. The `replay-storage-compatibility` gate uses the
server’s list of [team replay methods](TEAM-REPLAYS.md). Unknown or repeated names
fail. Leave `REPLAY_METHODS` unset or empty in file mode. A valid method list for
PostgreSQL says nothing about worker availability or dataset access.

## File storage

Set `WORKERS=1`. The data and backup directories must already exist, be private
and writable, sit outside the web root and be separate from each other on
different filesystem device IDs. The command checks directory metadata,
permissions and backup schedule without writing a file. Different device IDs can
share the same failure domain. Verify independent storage and key custody, then
complete the [isolated file restore](SYNC.md#production-release-gate-operator).

## PostgreSQL

The command checks basic `postgresql://` or `postgres://` URL syntax. Leave
`WORKERS` unset for the default, use a positive integer or select `auto`.
Nonempty `SYNC_DATA_DIR`, `SYNC_BACKUP_DIR`, `SYNC_BACKUP_INTERVAL_MINUTES` and
`SYNC_BACKUP_KEEP` appear under `unusedOptions` by name only. Their values
do not configure database backups. The check skips those directories entirely.

This command never connects to PostgreSQL. Driver installation, connection
security, authentication, key continuity and backup health remain untested.
Use the [database recovery rehearsal](SYNC.md#postgresql-recovery-rehearsal)
and [approved recovery inventory](POSTGRES-RECOVERY-INVENTORY.md) to assess the
restored state. The file restore utility cannot restore a PostgreSQL database.
