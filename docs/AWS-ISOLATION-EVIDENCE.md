# Offline review of AWS isolation and recovery evidence

This checker compares a private operator summary with the [two-account storage plan](../deploy/aws/README.md).
It reads no credentials and makes no AWS requests. It cannot authenticate an identity, check a live
policy, prove a denial or a restore, authorize data use, or approve deployment. The operator must
independently inspect the original records and retain them in approved private storage.

Use an exact SHA-256 of the UTF-8 JSON bytes obtained separately from the reviewer. Keep the
summary and digest outside Git and public storage. Never supply passwords, tokens, keys, raw
CloudTrail logs or participant data. The command emits counts only on a consistent result and
returns nonzero for rejected input. Both outcomes carry `liveVerified=false` and `authorized=false`.

```sh
python scripts/aws_isolation_evidence.py "$REVIEWED_SHA256" < "$PRIVATE/isolation-summary.json"
```

## Summary format

Use one object with `schema` equal to `cerbro-aws-evidence-v1` and two objects named
`commercial` and `research`. The input limit is 64 KiB. Unknown and duplicate fields
are refused. Timestamps use UTC `YYYY-MM-DDTHH:MM:SSZ`. The checker uses a 30-day freshness
window as a project review convention. All fingerprints are nonzero lowercase SHA-256 hex.
Keep distinct evidence records for each plane and action.

| Field per plane | Meaning |
|---|---|
| `account`, `caller`, `workloadRole` | Twelve-digit string, observed STS assumed-role ARN and its IAM role ARN in the same account |
| `storageKey` | Full us-east-1 KMS key ARN matching the account, without aliases |
| `stateBackendSha256` | Digest of the canonical state backend identity, excluding workspace and credentials |
| `identitySha256` | Digest of a stable upstream identity reference, excluding session IDs, timestamps and credentials |
| `observedUTC` | Time of the reviewed account and identity observation |
| `denials` | Three event summaries as described below |
| `restore` | Encrypted off-site restore summary as described below |

For each plane, `denials` contains exactly `sts:AssumeRole`, `kms:Decrypt` and `s3:GetObject`.
Each entry contains `principal` matching that plane's caller, `target`, `result` equal to
`AccessDenied`, `observedUTC` and `evidenceSha256` of its reviewed event. Targets are the opposite
plane's workload role ARN, storage key ARN and synthetic object ARN
`arn:aws:s3:::cerbro-<other-plane>-<other-account>-science/isolation-probe`, respectively.
A missing object, an invalid request or a network failure cannot substitute for a reviewed denial.

For the [encrypted registry backup](../scripts/registry_backup.py), `restore` contains
`completedUTC`, `offsite` set to true, `encryption` equal to `AES-256-GCM`,
`backupKeyRefSha256` of a stable vault identifier (never key material), matching `sourceSha256`
and `restoredSha256` of the same immutable synthetic snapshot, and `evidenceSha256` of the drill
record. Verify the separate storage location, access boundaries, integrity checks and recovery
time independently. Never copy one plane's backups into the other. This schema does not cover
database-provider disaster recovery. An incomplete deployment should leave this check pending.
