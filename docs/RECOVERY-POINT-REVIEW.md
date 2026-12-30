# Review the source inventory before a restore

An authorized second operator can check the inventory copied from backup storage without a project key, a database connection or the original workspace. This step catches a switched receipt or an incorrectly recorded capture time before opening a candidate restore. The [offline reader](../scripts/review-recovery-point.mjs) never starts a service or writes to the inventory.

## What the reviewer needs

- The unchanged inventory file from the [encrypted file pilot](FILE-RECOVERY-INVENTORY.md) or [PostgreSQL](POSTGRES-RECOVERY-INVENTORY.md).
- The correct storage mode, source identity, full SHA-256, exact UTC `captured` value including milliseconds, expected counts and approval record from an independently retained log. Do not derive the expected values from the file under review.
- Authorized access to `RECOVERY_EVIDENCE_KEY` through the operator's secret manager. This symmetric key also permits creating inventory evidence. Restrict its use to trusted custodians and keep the independent approval record outside their write access. A reviewer without key access can observe an authorized custodian running the comparison.

## Check a copy offline

Use a trusted Linux checkout with Node 20 or newer. Keep the inventory in a private directory outside Git and all web roots. Use a mode-0700 directory and a mode-0600 regular file with one link, both owned by the operator. Set `WEB_ROOT` for a custom web root. Run with only the evidence key, without providing the application encryption key or database credentials. Keep command arguments and output in a restricted environment.

Choose the command for the approved source. The modes are not interchangeable.

```sh
node scripts/review-recovery-point.mjs file "$INVENTORY" "$APPROVED_INVENTORY_SHA256" "$CAPTURED_UTC"
```

```sh
node scripts/review-recovery-point.mjs postgres "$INVENTORY" "$APPROVED_INVENTORY_SHA256" "$CAPTURED_UTC"
```

Exit 1 withholds the report. Preserve the original bytes and reconcile the log, key, file access, source format and capture timestamp independently. The command rejects ambiguous JSON, added fields, a different byte encoding and an unsupported inventory. Do not edit a receipt to make a check pass.

Exit 0 returns a restricted summary. Compare every group and excluded grant count with the independent record. File inventories have five groups. PostgreSQL inventories have eight, including comments and publications. The source can still have sessions and invitations. A restored service must contain neither. Active database replay jobs block a source inventory.

**Every successful output has `restoredStateChecked: false`.** The clock identifies the time recorded by the capture process. It does not prove that the snapshot includes all required deletions, access changes or decisions. Confirm those separately and perform the storage-specific `check` on the isolated restored copy. Do not reopen the service on the strength of this review.

## Local rehearsal

On December 30, 2026 the following 11 checks passed with a disposable PostgreSQL 17 cluster and generated accounts. The file review succeeded after its test snapshot was removed. Changing the logged time by one millisecond, supplying the other storage mode, changing the key, adding fields or duplicating a JSON key prevented acceptance. The database review reproduced all eight counts without receiving a database URL. Separate tests compared stale and fresh restores and exercised sign-in recovery with a local issuer.

```sh
node --test --test-concurrency=1 tests/file-restore-inventory.test.mjs tests/restore-inventory.test.mjs tests/oidc-recovery.test.mjs
```

Use the [disposable fixture setup](SYNC.md#postgresql-recovery-rehearsal) and check for zero skips. The rehearsal does not establish independent custody, institutional sign-in, off-site recovery or retention compliance.
