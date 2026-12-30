# Compare a restored PostgreSQL pilot to its approved recovery point

A dump can restore cleanly and still bring back a deleted account, an old password, an invitation or an earlier team role. This procedure compares an isolated restore against a separately retained inventory of an approved source state. It never migrates a schema, changes the database, reissues a token, deletes a record or opens the service to users.

**Version 3 covers fixed team publications and decisions.** Capture a new `cerebro-restore-inventory-v3` from the approved source, including both discussion and publication tables even when empty. Keep version 1 and 2 receipts with their original recovery points. Neither can establish the publication state. The current checker refuses earlier formats, missing groups and missing tables. If the only surviving source is a historical backup, keep it isolated for a separate schema and deletion review. Never use the restored copy as its own approval reference.

## Record the approved state

1. Identify the organization, source, backup, approved recovery point and applicable deletion records in the operator's restricted incident log. Freeze writers, drain all active jobs and wait for an authorized reviewer. Select the latest authoritative state. An inventory from before a deletion cannot establish that the deletion was honored. If the current state is unavailable, keep recovery on hold pending reconciliation against independent records.
2. Use a dedicated read-only PostgreSQL role with full visibility of all eight retained record groups including `public.cerebro_publications`, the session table for its row count, and the key sentinel. The program uses a single repeatable-read, read-only transaction with row filtering disabled. A restricted row policy that would hide records causes an error. Use the same PostgreSQL version and application schema in both environments. Keep the service and workers isolated. Verify the connection target and access policy separately.
3. Inject `RECOVERY_DATABASE_URL`, the existing project `SYNC_KEY` and a separate random 32-byte `RECOVERY_EVIDENCE_KEY` in lowercase hex through the approved secret manager. Keep both keys separate from the private inventory. The command does not fall back to the service's database URL. Choose an existing operator-only directory outside the checkout, outside every web root, mode 0700. Supply a new file name.

```sh
umask 077
node scripts/restore-inventory.mjs capture "$PRIVATE/recovery.inventory"
```

Keep the returned digest, time, exclusions and source counts in the independent recovery log. Have a second operator bind that digest to the correct recovery point before the restore. The digest on its own does not identify a trustworthy source, operator or time. The capture command uses the local clock at the beginning of the operation. The file is created exclusively. An interrupted write can leave an incomplete file. Retain that file for investigation and choose a new name for a fresh capture.

The inventory stores keyed row commitments randomized for each capture. The program reads account and research metadata and decrypts projects, publications and comments in memory. The inventory omits usernames, project IDs, project texts, comment text and authors, retained snapshots and decisions, protocol titles, credential hashes, invitation and session tokens and study records. Treat the file and counts as restricted operational information. The retained row counts and capture time may themselves be sensitive. Limit access, honor deletion and retention requirements and keep the file out of Git.

An authorized second operator can [review the retained inventory offline](RECOVERY-POINT-REVIEW.md) against the independently recorded digest and capture time before opening the restore.

## Rehearse restoration offline

Restore the approved backup on an isolated target with workers, sign-in and sending disabled. Do not restore browser sessions or invitation tokens. Use the provider's approved recovery procedure for any changes. Do not bring up a service to let it expire old sessions or resume jobs. Keep a copy of the original backup, its provenance and the decision history.

Switch only `RECOVERY_DATABASE_URL` to the authorized restored database using the secret manager. Keep the keys unchanged. Supply the digest recorded independently for this point as `APPROVED_INVENTORY_SHA256`.

```sh
node scripts/restore-inventory.mjs check "$PRIVATE/recovery.inventory" "$APPROVED_INVENTORY_SHA256"
```

An authenticated comparison returns `cerebro-restore-comparison-v3` with eight groups. **Same** counts expected records whose contents match. **Changed** counts expected identities with differing content. **Missing** counts expected rows absent from the restored copy. **Extra** counts restored rows absent from the approved state. A changed identity can produce both a missing and an extra row. A row excess can indicate reinstated data. Investigate with the authorized administrator instead of assuming a cause.

| Group | Checks |
| --- | --- |
| Accounts | Account ID, username, login identity, password and recovery state in the stored document |
| Teams | Identity, membership, role and other team details, with invitations handled separately |
| Projects | Authenticated decryption, personal or team ownership, stored revision, metadata and full project content |
| Study plans | Owner and full retained BrainVision record |
| Activity | Retained audit documents, including author and time |
| Replays | Job, revision, method, results, status and reviewer decision |
| Comments | Authenticated discussion text, author, revision and project hash, protocol title and version, thread parent, creation and resolution timestamps |
| Publications | Team and project, frozen projection, revision and fingerprint, assigned accounts, retired state and recorded decision |

Every restored session, invitation and queued or running job blocks a match. Even expired rows count until removed. The inventory records only counts for source sessions and invitations because recovery must discard them. Active jobs prevent source capture. An account deletion can cascade to its personal projects, comments and activity records. A deletion and a missing newer write have different implications, so inspect all eight groups.

### Publication integrity

Preserve the publication table and all eight groups from the same recovery point. The verifier opens both sealed components of every retained publication, checks the permitted shared fields and fingerprint, and reconciles its team, project and revision. A current publication must agree with the project's release ID, time and project fingerprint. An earlier publication may still supply the historical text needed to check comments on its revision. An altered, missing or inconsistent record blocks release even when the ordinary project still opens.

Compare actor and decision history with the approved state. Recheck institutional authority and departures separately. A clean comparison cannot establish that a restored assignment is still appropriate today. See [team publication review](TEAM-PUBLICATIONS.md) for the account and retention rules.

### Discussion integrity

The checker authenticates each comment with the server's decoder and compares its complete contents plus the exact PostgreSQL timestamps. Sealing identical text and metadata again can change the ciphertext without changing the comparison. An authenticated replacement of the same length with different text counts as changed. Unreadable ciphertext or disagreement between the encrypted record and the indexed columns stops verification.

Every author must have an account. Leaving a team does not remove a former member's contributions. Deleting an account removes its comments, and deleting a project removes its discussion. Other authors can retain replies after the root is deleted. All surviving replies to one root must agree on team, project, revision, project hash and protocol. A reply cannot be a root or carry its own resolution timestamp. A missing parent is allowed by the data model. A root recorded in the approved inventory but absent after restoration still counts as missing.

Comments must point to a retained team project at an existing or older revision. The checker compares a current revision's project hash and any protocol title and version against the authenticated project. It checks agreement on the project hash among comments at each older revision. A current project alone cannot prove what previous revisions contained. Check the historical approvals separately.

| Exit | Action |
| --- | --- |
| 0 | Capture succeeded, or all compared records matched and no prohibited operational state remained. For a comparison, check `matches` and review the other evidence. |
| 1 | Cannot verify. Check the selected recovery point, full visibility, schema, file permissions, keys, integrity and database availability. No comparison should be inferred. |
| 2 | A comparison completed with differences or prohibited restored state. Retain isolation and investigate before a new rehearsal. |

The supported scope is a pilot of at most 100,000 retained application rows across the eight groups, with an inventory of at most 16 MiB. The program reads one encrypted project per fetch and at most 128 other rows. It holds thread relationships and hashes of referenced records in memory until the project check. Enforce the application's row-size limits and host resource limits separately. New tables, external object stores, browser copies, replicas, worker logs, keys, database roles, third-party identity changes and deletions after the recorded point require separate review. A match cannot certify host isolation, off-site durability, a current permissions roster or the correctness of the source data. Keep the restored service closed until an independent administrator has reconciled the intervening changes and authorized reopening.

## Test with disposable data

Run `node --test --test-name-pattern='^in-memory' tests/restore-inventory.test.mjs` for generated version, authentication and thread checks without a database. These checks exercise the same sealed record format as the service.

Run `node --test --test-concurrency=1 tests/restore-inventory.test.mjs` with the [PostgreSQL fixture prerequisites](SYNC.md#postgresql-recovery-rehearsal). Confirm that the database test ran. The test uses disposable local databases with generated records. It checks an earlier restore after deletions, edits to credentials and roles, a revised project, a changed review and lost writes. The stale copy should have two unchanged comments, an outdated resolution, a missing newer comment and an extra comment from a deleted account. The fresh restore should match all four expected comments, including a reply whose parent was deleted. The test also checks project deletion, session and invitation exclusion, queued jobs and refusal of inconsistent inputs. The fixture disables filesystem synchronization for speed, so its elapsed times cannot establish a service recovery objective.

## Version 3 rehearsal on 29 December 2026

A disposable PostgreSQL restore with generated accounts and projects detected **14 differences**. The older backup had one changed publication, three comment differences and ten differences in the original six groups. The new dump matched the approved source across all eight groups. The same test rejected an altered publication record. The stale copy still matched its own earlier receipt. This is why a reviewer needs the intended recovery point from a separate source. All five inventory tests passed on loopback TCP. No institutional data or off-site backup was involved.

## Version 2 rehearsal on 29 December 2026

All five inventory tests passed without skips, including a real dump and restore of generated data in a disposable PostgreSQL 17.9 cluster. The database test took 8.29 seconds on this host. The separately run replay-accounting test also passed. The server and inventory changes were published together in [f8c3c60c](https://github.com/alovladi007/CERBRO-OS/commit/f8c3c60c777a5a4331f828c26ce08cfe2153adc9).

The restored older copy had the **ten differences** in the six original groups described below plus **three comment differences**. Two comments matched, one had outdated resolution state, one was missing and one was extra after its author was deleted. A separate replacement with the same byte length changed one comment commitment. Changing a byte of encrypted content failed verification. A separate account test also refused a swap between two posts. A fresh restore matched all seven groups including all four expected comments and preserved a reply whose root was deleted.

These figures measure the local fixture. They give no evidence of off-site access controls, production recovery time or institutional retention compliance.

## Earlier version 1 rehearsal on 29 December 2026

This historical result covers the original six groups. It predates the comments table.

Both tests passed with zero skips on Node 24.24.0, pg 8.23.1, PostgreSQL 17.9 and PostgreSQL client utilities 17.12. The local database test took 8.66 seconds including setup, two dumps, two restores, comparisons, failure checks and teardown. It used only generated accounts in a disposable cluster.

The older copy matched its original inventory once the restored invitation was removed in the fixture. A later approved inventory then identified **ten differences** in that same copy. The fresh copy matched the later inventory with no session, invitation or active job remaining. A separately queued job in the fresh copy blocked a match. All comparisons left the candidate unchanged.

| Group | Unchanged | Changed | Missing | Extra |
| --- | ---: | ---: | ---: | ---: |
| Accounts | 1 | 1 | 0 | 1 |
| Teams | 0 | 1 | 0 | 0 |
| Projects | 0 | 1 | 1 | 1 |
| Plans | 0 | 0 | 0 | 1 |
| Activity | 0 | 0 | 1 | 1 |
| Replays | 0 | 1 | 0 | 0 |

The [test](../tests/restore-inventory.test.mjs) also refused a failed key check, an altered inventory, an old digest, a duplicate output path, permissive receipt access, an inconsistent team index and an unreadable project. This exercise did not operate an institutional login, an off-site backup or a managed database.

## Rehearsal after loss of the source cluster

On December 30, the [disposable restore test](../tests/restore-inventory.test.mjs) retained a PostgreSQL 17 custom-format backup of generated accounts, studies and team records. After a later deletion, the test shut down the source cluster and removed its data directory. A newly initialized cluster restored the earlier backup into an empty database. It received a new database login and the original test project and inventory keys.

The new login could not compare records before receiving read access. With SELECT access it matched all eight groups at the earlier approved point with zero differences. No sessions, invitations or active jobs were restored. The login could not update account rows. Revoking read access to publications prevented a comparison. The same restore **failed to match the later deletion record**. Reconcile later deletions and access changes before reopening any service.

Repeat the [three recovery suites](RECOVERY-POINT-REVIEW.md#local-rehearsal) with the PostgreSQL fixture enabled. The disposable backup exists in test process memory on one host. This exercise does not demonstrate off-site custody, survival of host loss, institutional identity recovery or an acceptable recovery time.
