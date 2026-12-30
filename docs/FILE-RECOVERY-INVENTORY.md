# Check a restored file pilot against the approved recovery point

A backup can open with the right key even after a user has been deleted, a recovery code has been consumed or a team role has changed. This offline check compares the restored file with a private inventory captured from a trusted source. It can run without the original workspace once the inventory and its approved digest are available.

Use this procedure for the [single-file pilot](SYNC.md#encrypted-backup-and-operational-monitoring). PostgreSQL has a [separate eight-group check](POSTGRES-RECOVERY-INVENTORY.md). The two commands share receipt handling and reject each other's inventories.

## Record the approved point

1. Stop the writer, isolate the source, and confirm the current account, deletion and access history with the responsible administrator. Choose the most recent independently approved state. Preserve the selected backup and its date separately. A historical inventory alone cannot establish whether later changes were honored.
2. Supply the existing `SYNC_KEY` and a separate random 32-byte `RECOVERY_EVIDENCE_KEY` in lowercase hexadecimal through the operator's secret manager. Keep the keys separate from the receipt. Keep inventory files in a private directory outside the checkout and all web roots. Set `WEB_ROOT` when using a custom web root.
3. Set `SOURCE` to the stopped pilot's approved encrypted file. The local launcher normally uses `.cerebro-sync/workspace.enc`. Supply its key explicitly. The checker does not load key files automatically. Set `PRIVATE` to an existing restricted directory. The inventory name must be new.

```sh
umask 077
node scripts/file-restore-inventory.mjs capture "$SOURCE" "$PRIVATE/approved.inventory"
```

The command returns a digest, capture time, group counts and the source counts of excluded sessions and invitations. Have another operator retain the digest in the independent recovery log with the organization, source, approval time and deletion cutoff. The local clock records capture time. It does not identify the recovery point. Keep an interrupted or incomplete receipt isolated for investigation and choose a new name for another capture.

The receipt contains randomized keyed commitments to the encrypted file and each retained identity and record. It omits the actual account names, identifiers, password and recovery hashes, session and invitation tokens, project contents, plans and activity text. Counts, timing and the inventory itself are still restricted operational information. Apply the approved retention and deletion rules.

An authorized second operator can [review the retained inventory offline](RECOVERY-POINT-REVIEW.md) against the independently recorded digest and capture time before opening the restore.

## Check the isolated restore before any login

Keep the writer stopped. Follow the [operator recovery procedure](SYNC.md#production-release-gate-operator) to restore the selected backup to a new isolated directory. Use the original key and an unchanged evidence key for comparison. Supply `APPROVED_INVENTORY_SHA256` from the independent log.

```sh
node scripts/restore-sync.mjs "$SELECTED_BACKUP" "$NEW_DIRECTORY" &&
node scripts/file-restore-inventory.mjs check "$NEW_DIRECTORY/workspace.enc" \
  "$PRIVATE/approved.inventory" "$APPROVED_INVENTORY_SHA256"
```

Check each command's exit status before continuing. Comparison reads both files without opening the service or creating a lock. It rejects a file with a neighboring `writer.lock`. This check cannot prevent a concurrent start. Keep both directories quiescent and restrict access throughout. Even one successful sign-in changes the session and activity records.

| Retained group | What the comparison covers |
| --- | --- |
| Users | Entire account, including identity binding, password and remaining recovery state |
| Teams | Team details, membership and roles after counting and excluding invitations |
| Projects | Owner and project ID together, revision, metadata and complete stored content |
| BrainVision | Plan ID, owner and complete retained plan |
| Audit | All retained activity entries including account, time and action |

The check compares JSON records as written, so a field order change can require investigation. Team and plan groups absent in older v1 files count as empty. The checker refuses unknown top-level groups, duplicate identities, ambiguous ownership, invalid team roles, projects with a database publication ID and orphaned plans or activity. It checks consistency with the recorded source. It cannot establish the validity of every field in that source or the current status of a user at an external identity provider.

| Exit | Meaning and next step |
| --- | --- |
| 0 | Capture succeeded, or comparison returned `matches: true`. Retain the evidence for independent review. |
| 1 | No verified comparison. Check the versions, isolated files, access, keys and approved digest. |
| 2 | Comparison completed and found discrepancies. Keep the service isolated. |

For each group, `same` and `changed` count shared identities, `missing` counts expected rows absent from the restore, and `extra` counts unexpected rows. A change of identity can produce both a missing and an extra row. Review all groups together. A deleted account can reappear along with its projects, plans and activity.

The `differences` total counts changed, missing and extra rows. Three other conditions block a match even with zero row differences.

- Any remaining session or invitation, including expired entries.
- A change in record order within a group with the same identities. Order matters for activity eviction and project lookup.
- The exact encrypted source bytes. The restore utility always encrypts the restored file afresh. A new ciphertext by itself cannot prove that the restore command ran.

The supported limits are 64 MiB per encrypted snapshot, 100,000 retained rows and a 16 MiB inventory. The process reads the bounded snapshot into memory. Provision memory for decoding and comparison separately. The command expects private directories and regular files owned by the operator with no group or other access. It rejects hard-linked inputs and final symlinks. Keep the parent directories trusted.

## Repeat the local checks

```sh
node --test --test-concurrency=1 tests/file-restore-inventory.test.mjs tests/oidc-recovery.test.mjs
```

On December 30, 2026, these five tests passed using Node 24.24.0 with generated accounts. The earlier restore matched its own historical receipt. Against the later approved point it had **nine row differences** across the five groups. The current restore matched with all sessions and invitations removed. The separate organization sign-in rehearsal detected one changed project and one missing activity entry after a post-backup edit. Both returning accounts and the retained team matched.

These checks use local storage and a generated identity provider. They do not demonstrate off-site durability, independent operator approval, real institutional access or a production recovery time. Continue with controlled sign-in tests and reconcile later changes before reopening the service.
