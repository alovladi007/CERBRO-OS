# Enterprise readiness stabilization

PR #11 merged after 159 tests passed under Node 20 and 22, and the twin browser qualification passed.
The follow-up branch keeps the stateless frontend and encrypted single-process sync pilot intact.

## Workspace data integrity

- IndexedDB is preferred, but a workspace found in localStorage stays on that backend.
- A failed IndexedDB read is not permission to overwrite or silently fall back. Invalid current
  or AXON values, including falsy JSON, enter recovery mode. Legacy migrations that would discard
  data stop; the original legacy key is never removed.
- IndexedDB writes use a read/compare/write transaction. LocalStorage writes require Web Locks
  and compare the exact last-read value inside the lock. Conflicting edits stay in the losing tab
  in memory. Export that tab's workspace before reloading, compare backups, then restore or merge
  deliberately. There is no automatic merge. Tabs using older application code must be closed
  before relying on the new concurrency controls.
- An explicitly confirmed backup restore can replace an invalid readable workspace only if its
  stored value has not changed. The invalid original is retained in a separate recovery key.
  Unreadable storage or unknown conflicts remain protected. Export both the original and the
  unsaved session from the warning banner. Backup restoration is not a substitute for merging
  conflicting changes.
- Run history is not silently truncated; users should export provenance and clear history
  explicitly if needed. Browser quotas remain subject to the browser's storage policy.

## Provenance

New v2 records include a SHA-256 of the exact JSON-serialized input and a digest of the stored result
summary, and where available a separate full-result digest, plus a named method/version. Raw uploaded data for hash-only tools is omitted from the stored
record; hashes alone cannot reconstruct data. Keep the authorized source dataset and any explicit
evidence exports under your own research-data governance. Existing v1 entries remain readable.
A hash is not a digital signature or independent scientific validation. Coverage and retained
summary fields vary by tool; no universal reproducibility claim is made.

## Release gate

Run `npm test`, `npm run check`, `npm run check:hosts` and the new real-Chromium workspace
test alongside twin qualification. Review production proxy CIDRs and perform an encrypted backup
restore drill before enabling accounts for institutional users. PostgreSQL/OIDC, managed backups,
off-site disaster recovery and a full independent scientific/clinical validation are not shipped.

Follow-up release tooling: see [SYNC.md](SYNC.md#production-release-gate-operator) for preflight,
session-revoking recovery and alert collector integration, and [PROVENANCE-COVERAGE.md](PROVENANCE-COVERAGE.md)
for the route-by-route audit. [BDSP.md](BDSP.md) records the dataset licensing boundary; controlled
data are not imported. Production ingress, independent backup storage, recovery rehearsal and
on-call delivery require the real hosting environment. PostgreSQL implementation remains gated
on those production requirements; do not deploy the sync pilot using the multi-replica manifest.
