# Accounts, teams and project sync

Opt-in accounts with server project copies, teams, password recovery and organisation sign-in. The
server runs in one of two storage modes:

| | Single file (default) | PostgreSQL (`DATABASE_URL`) |
| --- | --- | --- |
| For | Trying it, one small group | Real deployments |
| Processes | One | Several, sharing one database |
| Limits | 1,000 accounts, 48 MiB of projects in total | Set by the database |
| Backups | Built-in encrypted snapshots | Your database host's backups |
| Install | Nothing | `npm install` once, for the `pg` driver |

PostgreSQL teams can [discuss a specific publication](#team-discussion). They can optionally [queue a public analysis for a second reviewer](TEAM-REPLAYS.md). Jobs are disabled by default and require a separately managed worker.

GitHub Pages, Netlify and other static hosts cannot run accounts. They need this Node server.
This has not had an independent security review; get one before storing work that matters.

## Try locally

```sh
npm run start:sync
```

Open `http://127.0.0.1:4700/app/#account`. Create an account, publish a project, then sign in from
another browser profile on the same machine and download a copy. The launcher binds to loopback
and creates `.cerebro-sync/local.key` and `.cerebro-sync/workspace.enc`, both outside `web/` and
ignored by Git. Keep the key: changing or losing it makes the encrypted database unreadable.
`PORT=4701 npm run start:sync` uses the existing development port. No new port is introduced.

Use a synthetic research project for initial evaluation. `npm start` continues to disable sync
unless explicitly configured. No credentials or keys are included in the repository.

## What is transferred

| Included when you press Publish | Always excluded by the sync projection |
| --- | --- |
| Project name, creation/update timestamps, notes | Analysis runs and their inputs/results |
| Saved publications and searches | Uploaded CSVs, signals, model files and browser caches |
| Screening decisions and identified-record counts | Workspace settings and NCBI API keys |
| Protocol text, evidence snapshots and linked-run identifiers | Session tokens, which are HttpOnly cookies |

Free-text fields and imported publication/protocol metadata are included. Do not place patient or
confidential participant information in them. Linked analyses remain local; a downloaded protocol
may refer to a run that is unavailable on the new device. Export a local backup if you need the
complete workspace. Sync does not automatically upload on sign-in or edit, and downloads never
replace an existing local project.

The current published protocol can include its evidence snapshot and linked run identifiers. [Earlier protocol text and change notes](PROTOCOL-HISTORY.md), [research notebook entries](RESEARCH-NOTEBOOK.md) and [monitoring results](SEARCH-MONITOR.md) are excluded from the project sync projection. A saved search itself is included. [Imported references](REFERENCE-EXCHANGE.md) become ordinary saved publications. Inspect their metadata before manual publication. Whole-workspace backups include local-only fields.

## Server configuration

For access from multiple devices, deploy one Node process on a persistent server behind HTTPS,
serving both the app and API at the same origin. Set:

| Environment variable | Meaning |
| --- | --- |
| `SYNC_ENABLED=1` | Enable the API; omitted means disabled |
| `SYNC_ORIGIN=https://research.example.org` | Exact public origin, with no trailing slash or path |
| `SYNC_DATA_DIR=/srv/cerebro-sync` | Private persistent directory outside the web root |
| `SYNC_KEY` | 32 random bytes encoded as 64 hexadecimal characters; inject from a secret manager |
| `SYNC_REGISTRATION=1` | Permit account creation; omitted means closed |
| `WORKERS=1` | Required for the single-file store; do not use cluster mode or replicas with it |

Use a cryptographically random key, preserve it across restarts, and back up it separately from
the encrypted database. The local launcher puts both on one machine for convenience; it does
not protect against an attacker who gains access to that machine. The server can decrypt its
database: this is encryption at rest, not end-to-end encryption.

The reverse proxy must preserve the public Host and forward `/api/sync/*` to this same server.
Responses are `Cache-Control: no-store`; never cache authenticated API paths at the CDN. The
existing static nginx/Netlify/Vercel/Cloudflare configurations do not deploy this API. The supplied
Docker image defaults to `WORKERS=auto`; override it to `1` and mount a private writable persistent
directory if using this pilot. Do not use the existing multi-replica Kubernetes manifest for sync.
Keep registration closed except during controlled enrollment.

## PostgreSQL

```sh
npm install
SYNC_ENABLED=1 SYNC_ORIGIN=https://research.example.org SYNC_KEY=… \
  DATABASE_URL='postgresql://user:password@host/cerebro?sslmode=verify-full' npm start
```

The server creates its `cerebro_*` tables on start. `WORKERS` may be more than 1. Every change runs in
a `SERIALIZABLE` transaction, so two people saving at once get a conflict instead of a silent overwrite.
Project content is encrypted with `SYNC_KEY` before it reaches the database. Usernames, team names,
roles, sizes and times are not, so use an encrypted disk and TLS. Test restoring a backup, and keep
`SYNC_KEY` separately: a database backup is unreadable without it.

On startup, each worker authenticates a key marker in `cerebro_key_check`. The first
upgrade verifies all encrypted projects in batches under a shared lock before writing the
marker. Plan a maintenance window for this one-time scan and stop old workers before
upgrading. Keep the marker in backups. If verification fails, check the deployment secret
and backup integrity before restarting. Never delete the marker to change a key. Changing
`SYNC_KEY` requires a separate re-encryption migration.

### Moving a file pilot into PostgreSQL

Stop the pilot and keep the change window closed to writes. Authenticate the source by using
the pilot's original `SYNC_KEY`. Configure a dedicated, empty PostgreSQL destination. Use a
regular file of at most 64 MiB. The importer refuses final-component symlinks and reads the
source without changing it.

```sh
SYNC_KEY=… DATABASE_URL=… npm run sync:import -- /srv/cerebro-sync/workspace.enc
```

The CLI prints a `verified-import` JSON summary after commit. Compare its counts to the
source inventory. Sessions and unused team invitations are discarded. Require a fresh login
and issue new invitations. The summary also reports any audit entries omitted because their
accounts no longer exist. Team roles and project ownership are checked before import. A
single transaction excludes competing importers, writes the rows and compares every record
to its source, including decrypted projects. A failed verification rolls back the transaction.
Schema setup and key initialization are separate. If the process loses its connection near
commit, check the target's state before retrying. The importer refuses a populated target.

Before allowing writes, verify both personal and team projects, revisions, plans and access
with designated test accounts. For rollback before reopening, keep PostgreSQL offline and use
the original pilot file with its key. After users have written to PostgreSQL, reverting to the
old file alone loses their changes. Reconcile those changes first.

### PostgreSQL recovery rehearsal

For a recovery that crosses an account deletion, credential change or team role change, [compare the isolated database with the approved inventory](POSTGRES-RECOVERY-INVENTORY.md). The checker reads both states without running migrations. A historical match still requires separate review of later deletions and identity changes.

Run `node --test tests/accounts.test.mjs tests/postgres-input.test.mjs` with the optional
`pg` dependency and a PostgreSQL installation including `initdb`, `pg_ctl`, `pg_dump` and
`pg_restore`. The suite auto-detects Debian-style installations. For other layouts, set
`POSTGRES_TEST_BIN` to the absolute directory containing those commands. It uses a private
Unix socket by default. Where Unix sockets are unavailable, `POSTGRES_TEST_TCP=1` selects
loopback port 4703 and a fresh random SCRAM password. Run one such test cluster at a time.
Check that PostgreSQL tests actually ran, since they skip if prerequisites are absent.

The rehearsal uses disposable databases and synthetic data. It migrates an encrypted
snapshot, tests simultaneous writers in two server instances, creates a local custom-format
dump excluding session rows, restores it transactionally into a fresh database and verifies
login, ownership, project identity and revision. It also tests failed imports, startup with a
wrong key, and upgrades of pre-marker databases. An ordinary dump still includes sensitive
account and team metadata. For live recovery, encrypt backup storage, keep the key separate,
and rehearse the provider's restore procedure on an isolated target. Reconcile deletions,
credential changes, recovery codes and invitations before reopening. Track elapsed recovery
time and any lost writes. This test provides no evidence of off-site backup availability,
provider recovery guarantees or independent security review.

## Passwords and recovery

Creating an account shows eight recovery codes once. Each resets the password one time and signs out
every device. The server stores only their hashes, and no email service is involved. Accounts made
before this version have none: sign in and create them under Account → Password and recovery.
**If someone loses both the password and all codes, nobody can restore that account.**

## Teams

Owners manage people, editors publish and remove projects, viewers read. Invitations are codes that work
once and expire after seven days. A team project belongs to the team and stays when its author leaves.
A team always keeps at least one owner. Limits: 50 members, 100 projects and 8 MiB per team, and
5 owned teams per account.

## Organisation sign-in (OpenID Connect)

Off unless configured. It works with any standard provider, including one you host such as Keycloak.

| Environment variable | Meaning |
| --- | --- |
| `OIDC_ISSUER` | The provider's issuer URL, exactly as it reports it |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | From registering Cerebro OS with the provider |
| `OIDC_LABEL` | Name on the button, e.g. `Example University` |

Register the redirect address `https://<your-origin>/api/sync/oidc/callback`. The server uses the
authorization code flow with PKCE and checks the token's signature (RS256 or ES256), issuer, audience,
expiry and nonce. It stores the provider's subject identifier and a username, not an email address.
Someone who signs in this way gets a separate account; it is never merged into a password account.
New people can join only while `SYNC_REGISTRATION=1`. Removing someone at the provider stops new
sign-ins but does not end a session that is already open, which can last up to seven days.
OpenAI addresses are refused as providers.

## Consistency and recovery

- Each update includes the last known `baseRevision`. An outdated write or delete returns 409.
  Refresh the server list and download the server version as a new local project. Compare the
  versions, then continue editing that downloaded copy, or publish your local changes as a new
  server copy. There is no automatic or last-writer-wins merge.
- A lost upload response leaves the local project unsynced. Retry uses the same server ID; if
  the first request committed, a conflict prompts comparison instead of duplicating or overwriting.
- Local copies and browser backups persist after sign-out/account deletion. Use Settings to erase
  local copies on a shared device. Deleting a local project does not delete its server copy.
- The store serializes writes, encrypts snapshots with AES-256-GCM and atomically renames the new
  file. An exclusive `writer.lock` rejects another writer. After an unclean process exit, stop all
  instances, back up `workspace.enc`, verify the key, then remove the stale lock before restarting.
  Do not delete a lock while a process is running. A wrong key or tampered file fails startup;
  the server never silently replaces an unreadable database with an empty one.
- Account deletion removes that user's server projects, sessions and retained activity from the
  live store. Operator backups and ordinary access logs need an explicit retention/deletion policy.
  The export contains the user's own projects, team memberships, BrainVision plans, authored
  comments when available and their retained activity.

## Team publication review

On PostgreSQL, open **Account → Team publication review**. Select the team and a linked local copy. Use **Preview shared fields** to see exactly what the server will receive and confirm the intended reviewer. Only an owner or editor can publish. The assigned reviewer must be another eligible account. Publishing creates the next server revision and a separate fixed snapshot. Changes on another device require a new download and comparison before publication.

A reviewer can sign in from another browser, select the same team and project, then load the publications and inspect a revision. The client checks the full shared projection, including its timestamp. The reviewer must make an explicit choice and confirm reading the snapshot. One final decision applies to that revision. Older or retired decisions cannot approve a later version. The server records an authenticated account action. The separate [protocol decision](PROTOCOL-SIGNOFF.md) and [calculation assessment](BUNDLE-ASSESSMENT.md) use offline signatures with their own scopes.

Download review records only to approved storage. The JSON includes the shared text and displayed reviewer names. All current members, including those who join later, can read retained records. The [publication rules](TEAM-PUBLICATIONS.md) describe eligibility, retention limits, actor changes, deletion and audit. Back up `public.cerebro_publications` together with projects, comments and related account state. Use the [eight-group version 3 recovery check](POSTGRES-RECOVERY-INVENTORY.md) before reopening access.

## Team discussion

On a PostgreSQL server, sign in and select **Account → Team discussion**. Choose a team and
a published copy. **Open comments** reads the discussion. The heading identifies the server
revision. Select the project or a published protocol, write a short note and confirm before
posting. Use **Refresh comments** to see other members' changes. **Hide comments** clears the
panel and unsent text. There is no background polling or notification service.

| Who | Available actions |
| --- | --- |
| Viewer | Read current and earlier discussions |
| Editor | Also post and reply, close or reopen own current threads and remove own posts |
| Owner | Also close or reopen other current threads and remove any post |

The server checks membership, project identity, revision and a fingerprint of the saved project
on each change. Replies inherit their root's protocol and revision. Each project holds up to
200 posts of up to 2,000 characters each, including earlier revisions. Discussion never changes
the project version. Publishing a new revision moves the existing threads into earlier revisions,
where posts can still be removed. Deleting a root leaves other authors' replies visible with
an unavailable-parent notice. A stale page can still show its last read. Refresh to check access
and clear any copied text before sharing a device.

All current members can read older discussions, including people added later. Leave out names,
participant identifiers, raw study records and credentials. Leaving a team ends server access to
that discussion and changes the displayed author to **Former member**. Account export still includes
the user's own posts while those posts exist, without colleagues' posts or protocol titles.
Deleting an account removes the account's posts. Deleting the shared project or team removes
its discussions from the live database. Previously saved copies and database backups have separate
retention rules.

The database holds encrypted comment bodies, including text and the target protocol label.
Team and project IDs, post and author IDs, revision and timestamps remain visible for indexing
and deletion. The server can read the content. Activity logs record the action and project ID.
A project download, the browser backup and a replay receipt omit the discussion. Database backup
and recovery must include `cerebro_comments`. File storage and static hosting have no comment API.

## Security and limits

Passwords use salted scrypt (`N=32768, r=8, p=3`, 64-byte output), one of the profiles in the
[OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
Authentication is limited to five attempts per minute per source IP and 20 per minute per username, per
process. Two password checks run at a time and up to 32 more wait.
Existing server request limits also apply. Configure `TRUST_PROXY=1` only with explicit `TRUSTED_PROXY_CIDRS` and a controlled ingress that sanitizes forwarding headers (see DEPLOYMENT.md).
Sessions are random 256-bit tokens, stored as SHA-256 digests and expired after seven days, with
at most 20 sessions per user. HTTPS uses a `__Host-` cookie with Secure, HttpOnly and SameSite=Strict.
Every mutation checks a fixed Origin and a session CSRF token; registration/login also check Origin.
Both Host and Origin are checked to protect local mode against DNS rebinding/cross-site access.
Existing network/AI policy remains in force.

Limits: 2 MB per project and 100 projects per account or team. The single-file store also has a 64 MB
serialized limit, keeps the most recent 1,000 activity entries globally and rewrites the file on every
change. PostgreSQL keeps 1,000 entries per account. Multi-factor sign-in (use your identity provider's),
email recovery, regional residency, automatic sync and independent security review remain open.

## Verification

`node --test tests/accounts.test.mjs` runs recovery, teams, concurrency and organisation sign-in against
both storage modes. See the PostgreSQL recovery rehearsal above for database prerequisites and test binding options. `tests/accounts-browser.py` covers the screens.

`node --test tests/sync.test.mjs` exercises real HTTP requests, persistence across server restarts,
authentication, session expiry, account ownership, CSRF/origin/Host checks, concurrent stale writes,
account export/deletion, encryption/tamper detection, and the same sync client used by the browser.
`npm test`, `npm run check` and `npm run check:hosts` remain the repository-wide checks.

`node --test --test-concurrency=1 tests/sync-restore.test.mjs tests/sync-release.test.mjs`
exercises isolated file recovery with generated accounts and no HTTP listener. A fixed clock keeps
sessions and invitations within their lifetime. After restore, the tests check rejected cookies and
invitation codes, fresh sign-in and viewer access, denied edits, malformed access records, and
unchanged snapshot and live files.

## Encrypted backup and operational monitoring

For the single-file store, set `SYNC_BACKUP_DIR` to a dedicated private directory outside both the data directory and web
root to enable automatic encrypted snapshots. Provision that directory on separate durable storage;
the server does not copy the encryption key. `SYNC_BACKUP_INTERVAL_MINUTES` defaults to 1440;
`SYNC_BACKUP_KEEP` defaults to 7 (1–90). The first successful write generates a snapshot, and
the timer makes additional snapshots. Before rotation, the source ciphertext is authenticated so corrupted live data cannot rotate away known-good backups. Backups are atomic copies of the authenticated ciphertext,
with file permissions 0600. Failed backups do not roll back successful project writes.
The server emits a `sync-health` JSON event every minute when LOG is enabled, including
successful/failed transaction counts, last write duration, last successful backup and backup failures.
Alert on backup failures or no successful backup within the configured interval, sustained failed
writes, and increasing write latency. Do not expose backup files or logs to users.

Before a file recovery drill, stop the writer and retain the live ciphertext and original key
separately. **Use the isolated restore utility below.** Starting a service on a direct copy of a
snapshot can reactivate old sessions and invitations, including codes cancelled after the backup.
The utility removes those grants only from the new workspace. It preserves the snapshot's
memberships, passwords, recovery code hashes and identity bindings. An older snapshot can therefore
restore credentials or roles that have since changed, and records that have since been deleted.
Keep the recovered service isolated until these changes and retention obligations are reconciled.

Authenticated `GET /api/sync/quota` reports only the caller's project bytes and count. The account
screen displays usage against the 8 MiB account limit and 100-project limit. The server also has
a 48 MiB aggregate project-record limit; it does not expose other accounts' usage.

### Production release gate (operator)

The [preflight checks](SYNC-PREFLIGHT.md) can pass only for single-file storage. When
`DATABASE_URL` is set, preflight checks PostgreSQL configuration without connecting and exits
unsuccessfully even for a valid configuration (`postgresql-recovery-unverified`). It reports
unused file settings by name. Follow the [PostgreSQL recovery rehearsal](#postgresql-recovery-rehearsal)
and the provider's backup procedure for that mode. The file restore command cannot recover a
PostgreSQL database, team comments or replay jobs.

Run these commands from the deployment image, as the service user, with the real environment
injected by your secret manager. Do not put the key or patient data in GitHub, CLI arguments,
tickets, monitoring payloads or application logs.

```sh
npm run sync:preflight
npm run sync:restore -- /mounted-backups/SELECTED-SNAPSHOT.enc /isolated-recovery/drill-new
```

- Leave `REPLAY_METHODS` unset or empty in file mode. File preflight requires explicit trusted
  ingress CIDRs, single-process HTTPS sync, a correctly formatted key, private writable data and
  backup directories on different filesystem device IDs, a valid schedule and enabled logs.
  It does not provision anything or print environment values. Even different device IDs can
  share a failure domain. Confirm independent storage and key escrow separately.
- Use only actual ingress addresses supplied by your infrastructure operator; close direct access
  to the sync server. Verify from outside that a forged X-Forwarded-For / Proto header cannot bypass
  rate limits or TLS checks, and that the ingress logs and backend agree on the real client.
- The file restore utility authenticates the selected snapshot and checks account and team IDs,
  membership roles, team ownership, invitation lists and project owners before creating a directory.
  Legacy v1 workspaces without teams are supported. It refuses existing destinations and paths
  overlapping the live and backup directories set in the environment. Use a private parent directory
  outside those locations and the web root. A failed write may leave an isolated directory.
  Preserve it for inspection and choose a fresh destination for any retry.
- The new encrypted workspace contains **no sessions or team invitations**. The JSON result lists
  `users`, `projects`, `revokedSessions` and `revokedInvites`. The last two count every removed
  entry, including expired entries. The original snapshot, live file and key stay unchanged.
- Start a single isolated instance on the new directory with the original key. Keep public DNS
  and ingress disconnected. Check representative revisions, accounts, deleted records and roles.
  With permitted test accounts, verify old sessions and invitations fail, then sign in afresh and
  verify a newly issued viewer invitation permits reading and denies editing. Record the recovery
  point, elapsed recovery time and any lost writes. The operator must reconcile later changes and
  approve cutover separately. Issue new invitations only for confirmed recipients and roles.

### Alert collector integration

Ship stdout JSON to an operator-only collector. Route `msg=sync-alert state=firing` to the on-call
destination, deduplicating by deployment identity and `code`; close on a matching `state=cleared`.
Critical: `backup-overdue`, `backup-failed`, `storage-write-failed`. Warnings:
`backup-disabled`, `storage-write-slow`. Expected client-side transaction rejections (including
409 revision conflicts and quota rejections) are counted separately and do not trigger write-failure
alerts. Failed writes and backups remain firing until a subsequent successful operation. The
overdue check allows two minutes beyond the configured backup interval; there is no overdue alert
for a never-written empty store. Two consecutive minute samples with new writes taking over one
second trigger the slow-write warning.

For collectors that expect an exit code, pipe the **last three minutes of one instance's trusted
JSON stdout logs** to `npm run --silent sync:alerts`. A missing heartbeat is critical (including
no logs). Exit codes: 0 healthy, 1 warning, 2 critical; output contains no paths or identifiers.
Schedule the collector independently of the server, every minute, and alert on command failure
or missing collector runs as well. Run this test on a synthetic staging deployment: disable or
make its isolated backup volume unwritable, observe delivery of a firing alert, restore access,
confirm a successful backup and a cleared alert, then stop the staging process and verify the
missing-heartbeat alert. No external notification provider or on-call endpoint is configured here.
