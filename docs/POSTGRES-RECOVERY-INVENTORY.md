# Compare a restored PostgreSQL pilot to its approved recovery point

A dump can restore cleanly and still bring back a deleted account, an old password, an invitation or an earlier team role. This procedure compares an isolated restore against a separately retained inventory of an approved source state. It never migrates a schema, changes the database, reissues a token, deletes a record or opens the service to users.

## Record the approved state

1. Identify the organization, source, backup, approved recovery point and applicable deletion records in the operator's restricted incident log. Freeze writers, drain all active jobs and wait for an authorized reviewer. Select the latest authoritative state. An inventory from before a deletion cannot establish that the deletion was honored. If the current state is unavailable, keep recovery on hold pending reconciliation against independent records.
2. Use a dedicated read-only PostgreSQL role with full visibility of the seven public application tables and the key sentinel. The program uses a single repeatable-read, read-only transaction with row filtering disabled. A restricted row policy that would hide records causes an error. Use the same PostgreSQL version and application schema in both environments. Keep the service and workers isolated. Verify the connection target and access policy separately.
3. Inject `RECOVERY_DATABASE_URL`, the existing project `SYNC_KEY` and a separate random 32-byte `RECOVERY_EVIDENCE_KEY` in lowercase hex through the approved secret manager. Keep both keys separate from the private inventory. The command does not fall back to the service's database URL. Choose an existing operator-only directory outside the checkout, outside every web root, mode 0700. Supply a new file name.

```sh
umask 077
node scripts/restore-inventory.mjs capture "$PRIVATE/recovery.inventory"
```

Keep the returned digest, time, exclusions and source counts in the independent recovery log. Have a second operator bind that digest to the correct recovery point before the restore. The digest on its own does not identify a trustworthy source, operator or time. The capture command uses the local clock at the beginning of the operation. The file is created exclusively. An interrupted write can leave an incomplete file. Retain that file for investigation and choose a new name for a fresh capture.

The inventory stores keyed row commitments randomized for each capture. The program reads account and clinical-research metadata and decrypts projects in memory. No usernames, project IDs, project texts, credential hashes, invitations, sessions or study records are needed in the inventory. Treat the file and counts as restricted operational information. The retained row counts and capture time may themselves be sensitive. Limit access, honor deletion and retention requirements and keep the file out of Git.

## Rehearse restoration offline

Restore the approved backup on an isolated target with workers, sign-in and sending disabled. Do not restore browser sessions or invitation tokens. Use the provider's approved recovery procedure for any changes. Do not bring up a service to let it expire old sessions or resume jobs. Keep a copy of the original backup, its provenance and the decision history.

Switch only `RECOVERY_DATABASE_URL` to the authorized restored database using the secret manager. Keep the keys unchanged. Supply the digest recorded independently for this point as `APPROVED_INVENTORY_SHA256`.

```sh
node scripts/restore-inventory.mjs check "$PRIVATE/recovery.inventory" "$APPROVED_INVENTORY_SHA256"
```

A successful comparison reports six groups. **Same** counts expected records whose contents match. **Changed** counts expected identities with differing content. **Missing** counts expected rows absent from the restored copy. **Extra** counts restored rows absent from the approved state. A changed identity can produce both a missing and an extra row. A row excess can indicate reinstated data. Investigate with the authorized administrator instead of assuming a cause.

| Group | Checks |
| --- | --- |
| Accounts | Account ID, username, login identity, password and recovery state in the stored document |
| Teams | Identity, membership, role and other team details, with invitations handled separately |
| Projects | Authenticated decryption, personal or team ownership, stored revision, metadata and full project content |
| Study plans | Owner and full retained BrainVision record |
| Activity | Retained audit documents, including author and time |
| Replays | Job, revision, method, results, status and reviewer decision |

Every restored session, invitation and queued or running job blocks a match. Even expired rows count until removed. The inventory records only counts for source sessions and invitations because recovery must discard them. Active jobs prevent source capture. An account deletion can cascade to its personal projects and activity records. A deletion and a missing newer write have different implications, so inspect all six groups.

| Exit | Action |
| --- | --- |
| 0 | Capture succeeded, or all compared records matched and no prohibited operational state remained. For a comparison, check `matches` and review the other evidence. |
| 1 | Cannot verify. Check the selected recovery point, full visibility, schema, file permissions, keys, integrity and database availability. No comparison should be inferred. |
| 2 | A comparison completed with differences or prohibited restored state. Retain isolation and investigate before a new rehearsal. |

The supported scope is a pilot of at most 100,000 retained application rows across the six groups, with an inventory of at most 16 MiB. The program reads one encrypted project per fetch and at most 128 other rows. Enforce the application's row-size limits and host resource limits separately. New tables, external object stores, browser copies, replicas, worker logs, keys, database roles, third-party identity changes and deletions after the recorded point require separate review. A match cannot certify host isolation, off-site durability, a current permissions roster or the correctness of the source data. Keep the restored service closed until an independent administrator has reconciled the intervening changes and authorized reopening.

## Test with disposable data

Run `node --test --test-concurrency=1 tests/restore-inventory.test.mjs` with the [PostgreSQL fixture prerequisites](SYNC.md#postgresql-recovery-rehearsal). Confirm that the database test ran. The test uses disposable local databases with generated records. It checks an earlier restore after deletions, edits to credentials and roles, a revised project, a changed review and lost writes. It compares a fresh restoration, checks exclusion of sessions and invitations, rejects a queued job and verifies refusal of inconsistent inputs. The fixture disables filesystem synchronization for speed, so its elapsed times cannot establish a service recovery objective.

## Measured local rehearsal on 29 December 2026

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
