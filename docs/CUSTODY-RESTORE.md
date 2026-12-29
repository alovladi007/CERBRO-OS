# Verify and restore one locally staged object version

Use the [offline restore tool](../scripts/custody_restore.py) when a
registered derivative is missing from a private
[corpus custody directory](CORPUS-LIFECYCLE.md). The operator must already
have an authorized local replica and reviewed evidence of its precise
storage location and version. Verification is read-only. Only
`--restore` can publish a missing file.

This procedure uses the existing signed custody journal and current
release gate. It creates no registration, review, permission or
withdrawal event. It restores one registered `store` object. Source
manifests, review records, policies, journals and raw source data are
outside its repair scope. A missing ancestor must be recovered and
checked before its dependents. A corrupt file at the destination
requires a separate custody incident review. The tool never replaces it.

## Scope of the evidence

The [storage baseline](../deploy/aws/README.md) is a plan for separate
private accounts and versioned encrypted storage. The offline tool
reads no cloud credentials, fetches no data and makes no claims about
live version history, encryption, access denials, backups or deployment.
It covers the local commercial processing scope of the custody policy.
Never move artifacts between planes. Verify any real storage operation
separately with the responsible institution.

A replica version ID can distinguish versions that contain identical
bytes. The tool checks both immutable version evidence and the content
digest. It refuses an unexpected latest version even if the historical
payload itself matches. A historical restore requires explicitly
approving both the selected older ID and the distinct expected latest
ID. Either a selected or current delete marker blocks use.

## Private input contract

Use an offline POSIX machine with a trusted local clock and the
existing Python and cryptography environment. Stop consumers, isolate
the vault and obtain current pins independently of the working
directories. Acquire the four expected SHA-256 values from trusted
channels. Do not derive trust from the supplied journal or replica.
Use nonzero lowercase hexadecimal digests. Keep inputs, pins and
outputs private.

| Command option | Independently reviewed value |
| --- | --- |
| `--policy-sha256` | Exact bytes of the current institution policy |
| `--head-sha256` | Canonical complete envelope of the latest signed journal event |
| `--plan-sha256` | Exact bytes of the operator's approved version plan |
| `--capture-sha256` | Exact bytes of the reviewed retrieval record |

Keep the custody directory unchanged except for the missing target.
The replica must be a separate, non-nested private directory. Both
directories must be owned by the operator, mode 0700, outside the
repository, without symlinks in their paths. Use regular operator-owned
0600 files, one hard link each. For restoration the two directories
must share a filesystem supporting hard links, advisory locking and
directory synchronization. Reserve space for a private staging copy.

The replica contains three independently named files without extensions.
The plan and capture are UTF-8 JSON objects named by their exact byte
SHA-256. Each is at most 32 KiB. Duplicate keys and extra fields are
rejected. The third file contains the original opaque object bytes and
is named by the journal's `objectSha256`. Only these three names are
read. Version IDs are never interpreted as paths. Do not include
credentials, access URLs or participant metadata in the controls.

### Approved version plan

| Key | Value |
| --- | --- |
| `schema` | `cerebro-version-plan-v1` |
| `policySha256` | Current policy pin |
| `storeEventSha256` | Existing custody fingerprint of the complete signed `store` event, including its signature |
| `locatorSha256` | Digest of the independently reviewed, stable storage locator |
| `objectSha256` | Exact derivative bytes bound to that registration |
| `versionId` | Specific approved version to restore |
| `expectedLatestVersionId` | Explicitly reviewed latest version at the same locator |
| `validFrom`, `expiresOn` | Inclusive ISO local dates for this plan, starting on or after registration |

Agree on a stable locator encoding before creating these records. For
example, hash the existing registry's canonical ASCII JSON of the
institution, processing plane, account, region, bucket, full object key
and storage key identity. Include no session tokens. The verifier checks
digest equality only. The operator must independently verify the actual
locator, institutional ownership and account boundaries.

### Reviewed capture

| Key | Value |
| --- | --- |
| `schema` | `cerebro-version-capture-v1` |
| `planSha256` | Exact approved plan pin |
| `locatorSha256` | Independently observed locator digest |
| `requestedVersionId`, `returnedVersionId` | Both must equal the approved version exactly |
| `latestVersionId` | Must equal the expected latest ID |
| `deleteMarker`, `latestDeleteMarker` | Both JSON false |
| `objectSha256`, `bytes` | Whole-object SHA-256 and positive byte count from retrieval, matching the signed store event |
| `observedOn` | ISO local date within the plan window and no later than today |

This pilot accepts case-sensitive version IDs of 1–256 ASCII letters,
digits and characters from `._~+/=-`. It rejects empty IDs and the
placeholders `null`, `none` and `latest`. An entity tag or locator
alone cannot establish the full content digest. The records require
external review. A hash pin alone cannot authenticate a reviewer.
Changes after the retrieval observation remain unknown offline.

## Verify first

```sh
python3 -I -B scripts/custody_restore.py "$VAULT" "$REPLICA" \
  --policy-sha256 "$POLICY_SHA256" --head-sha256 "$HEAD_SHA256" \
  --plan-sha256 "$PLAN_SHA256" --capture-sha256 "$CAPTURE_SHA256"
```

The tool checks the signed chain and runs the existing
`corpus_lifecycle.inspect` for the exact target before reading replica
payload bytes. If present, the target must be consistent. If absent,
its only permitted hold is `artifact-check-failed` and the pathname must
actually be absent. Upstream failures, a missing review, expired
retention, a hold or withdrawal block recovery. Withdrawal covers all
versions of an accession and their descendants. The tool checks current
custody rather than reusing an earlier successful report.

The default operation leaves both directories unchanged. A verified
replica can coexist with a missing target. Check `targetMissing`.
Unrelated holds are reported by `vaultHoldsRemain` and stay in force.
When the target is missing it and its descendants can themselves
account for that flag.

## Restore only under separate authorization

Use the same independently reviewed pins after confirming that they
remain current. Keep the vault unavailable to consumers.

```sh
python3 -I -B scripts/custody_restore.py "$VAULT" "$REPLICA" \
  --policy-sha256 "$POLICY_SHA256" --head-sha256 "$HEAD_SHA256" \
  --plan-sha256 "$PLAN_SHA256" --capture-sha256 "$CAPTURE_SHA256" --restore
```

The restore streams at most 1 MiB per read into a new private temporary
directory inside the replica. The existing custody limit is 512 MiB
across registered derivatives. The tool independently checks staged
bytes with `corpus_lifecycle.stored`. A BIDS report also passes the
original source review, manifest, validator, descriptor and
`research_registry.check_report` checks. No registry key or database is
opened. A stored backup remains opaque. Use the dedicated
[registry restore](../scripts/registry_backup.py) for authorized
decryption and database verification.

The tool rechecks directory identities, pins, journal bytes, local
date, source state and target custody before publication. An atomic
create-only link refuses a destination created by another writer.
The temporary link is removed and the vault directory synchronized.
The tool then repeats custody checks including the restored object.
The restored inode is distinct from the replica.

| Exit | Status | Required handling |
| --- | --- | --- |
| 0 | `verified` | Read-only comparison succeeded. No restoration occurred. |
| 0 | `restored` | The new target passed reinspection. Keep it isolated until an independent operator checks current authority and dependent artifacts. |
| 1 | `refused` | The check failed before publication or a preexisting destination blocked it. Hold use and investigate. |
| 2 | `isolate` | Publication occurred or is uncertain. Keep the entire destination offline pending recovery review. |

Output schema is `cerebro-custody-restore-v1`. It omits filenames,
paths, digests, version IDs, actor names, storage identities, scientific
values and child messages. `publishedObjects` is null if interruption
or a filesystem error leaves publication uncertain. A missing output,
unexpected schema, crash or interrupted command always requires checking
the destination in isolation.

## Handling policy changes and interruption

If a policy, journal or pinned control changes before the last
prepublication check, the operation stops. Changes during the final
link or post-check can leave a published file. The tool never unlinks
a destination, since another process may have written there. After a
crash inspect the isolated vault and temporary replica directory,
including link counts, under incident procedures. Reacquire current
external pins and rerun the [custody check](CORPUS-LIFECYCLE.md)
before any use. A copied object confers no authority to process it.

Locks coordinate cooperating callers only. The filesystem and the
external authority do not share an atomic transaction. A transient
replacement, a stale external checkpoint or an unreported withdrawal
can escape offline observation. Repeat the independent custody check
at use time. Keep the restoration isolated if state changed, if a hold
is unresolved, or if any policy or storage evidence cannot be confirmed.

## Tests

```sh
python3 -B -m unittest discover -s tests -p test_custody_restore.py
```

The [generated suite](../tests/test_custody_restore.py) reuses the
original custody test builders and temporary keys. It checks current
and explicitly older versions, drift, source withdrawal, expired
reviews, missing ancestors, BIDS report integrity, private storage,
read-only behavior, policy changes, interrupted publication and a
concurrent creator. No cloud service, institutional approval, live
credential or real source object is used.
