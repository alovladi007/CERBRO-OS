# OpenNeuro real-data intake — operator-only pilot

**Status:** This stage supports limited local processing of previously downloaded, independently reviewed public OpenNeuro datasets. It does not automatically download any recordings, provision AWS accounts, authenticate reviewers, or qualify a medical device. PRs #12 and #13 remain draft release dependencies.

## Data protection and authorization

- Work exclusively with exact published OpenNeuro Git tags and independently verified 40-character commit hashes. A CC0 listing at the repository level is not a replacement for checking each dataset's license, consent, de-identification and intended use.
- The review must specify `purpose: "local-processing"`, `processingCleared: true`, `publicSnapshot: true`, `privacyCleared: true`, `commercialUseCleared: true`, `restrictions: "none"` and a `permittedModalities` list. An authorized reviewer must approve and date these claims. The JSON is an attestation, **not** an identity or permissions system.
- The local checkout's HEAD and exact tag must match the reviewed commit. The checked-out BIDS description must match the Git object, with a declared CC0 license; tracked modifications are rejected. Unavailable payloads and symlinks escaping the Git-annex object store are rejected.
- An operator supplies a locally installed, vetted BIDS Validator executable and its independently recorded SHA-256. The program runs it on the complete approved local checkout and refuses to proceed if it fails. The current official validator uses Deno; the older npm validator is deprecated.
- Commands must be run offline in a sandbox with strict filesystem permissions and blocked outbound network access. External Git, validator and scientific packages can have their own behavior; vet them separately. Do not put participant records in the source repository, browser app or publicly hosted files.

## Initial bounded scientific processors

| Input | Implemented | Not yet implemented |
|---|---|---|
| BIDS EEG `_eeg.edf` | MNE reader; first up to 30 seconds/32 EEG channels, RMS, periodogram frequency-band estimates | Artifact rejection, seizure detection, sleep classification, full-session QC |
| BIDS anatomical MRI `_T1w.nii[.gz]` | nibabel reader; voxel counts and positive-voxel intensity summaries | Skull stripping, segmentation, registration, MRIQC |
| BIDS fMRI `_bold.nii[.gz]` | nibabel reader; whole-volume global signal and unmasked DVARS | fMRIPrep, motion correction, confounds, functional connectivity |

Source files are limited to 16 per run, 4 GiB each, with decoded-array size checks. The outputs are aggregate-only, contain no subject names, file paths, source images or patient-level signals, and include dataset/tag/commit, validator SHA, input-content-set SHA, method version and result SHA. These are **descriptive research metrics**, not clinical validation or complete image preprocessing.

## Operator procedure

The example is **not a real approval**. Supply a private review record whose fields have been approved for the actual data. Retain it outside the repository and publicly served directories.

```json
{
  "schema": "cerebro-openneuro-review-v1",
  "repository": "openneuro",
  "accession": "ds000001",
  "version": "1.0.0",
  "sourceUrl": "https://openneuro.org/datasets/ds000001/versions/1.0.0",
  "commit": "REPLACE_WITH_40_HEX_PUBLISHED_COMMIT",
  "license": "CC0-1.0",
  "publicSnapshot": true,
  "privacyCleared": true,
  "commercialUseCleared": true,
  "restrictions": "none",
  "purpose": "local-processing",
  "processingCleared": true,
  "permittedModalities": ["eeg"],
  "reviewer": "AUTHORIZED_REVIEWER_ID",
  "reviewedOn": "YYYY-MM-DD",
  "expiresOn": "YYYY-MM-DD"
}
```

After independently installing vetted pinned scientific dependencies (NumPy, MNE-Python, nibabel, cryptography), obtaining the reviewed BIDS snapshot through official instructions and installing an approved compiled BIDS validator:

```bash
python scripts/bids_release_gate.py <LOCAL_DATASET_GIT_ROOT> <PRIVATE_REVIEW.json> \
  --modality eeg --validator <APPROVED_BIDS_VALIDATOR> \
  --validator-sha256 <REVIEWED_EXECUTABLE_SHA256> \
  --max-files 4 --max-bytes 536870912 > <PRIVATE_AGGREGATE_REPORT.json>
```

The report is not automatically published or uploaded anywhere. To append hash-only provenance, place an independent 256-bit HMAC key in an operator secret manager and use a private 0700 registry directory:

```bash
export CEREBRO_DEPLOYMENT_PLANE=commercial
export CEREBRO_REGISTRY_KEY=<SECRET_64_HEX>
python scripts/research_registry.py register <PRIVATE_DIR>/registry.sqlite \
  --report <PRIVATE_AGGREGATE_REPORT.json> --review <PRIVATE_REVIEW.json>
python scripts/research_registry.py verify <PRIVATE_DIR>/registry.sqlite
```

The SQLite audit chain is HMAC-authenticated, but an administrator with the key can forge records and the last entry can be lost without an external checkpoint; an independent append-only audit service remains necessary.

## Backup and restore (offline, not production)

The registry has a separate AES-256-GCM encrypted backup/restore CLI. Keys must be different and sourced from a private secret manager; backups are never overwritten and restore requires a new destination. Restoration checks SQLite integrity and the HMAC chain.

```bash
export CEREBRO_REGISTRY_BACKUP_KEY=<DIFFERENT_SECRET_64_HEX>
python scripts/registry_backup.py backup <PRIVATE_DIR>/registry.sqlite <PRIVATE_DIR>/backup.enc
python scripts/registry_backup.py restore <PRIVATE_DIR>/backup.enc <PRIVATE_DIR>/restored.sqlite
python scripts/research_registry.py verify <PRIVATE_DIR>/restored.sqlite
```

No off-account copying, automated schedule, live AWS restore drill, monitoring or incident response is implemented by this batch. Existing sync-pilot encrypted backups from PR #12 remain separate.

## AWS deployment and pending stages

The Terraform configuration adds two subnets per plane in a VPC **without an internet gateway or NAT**, plus an S3 gateway endpoint and a private KMS interface endpoint. Commercial and research must use **different authorized AWS accounts, state backends and identities**. No AWS resources were applied. KMS interface endpoints have hourly charges if applied; independent budget and security review are mandatory.

DANDI, PhysioNet and BDSP are still discovery-only. Research-plane local processing is deliberately blocked, rather than pretending a noncommercial organization, data-use agreement or production research environment exists. PostgreSQL, GPU workers and controlled-data transfers remain gated.

## Sources

- https://docs.openneuro.org/git.html
- https://docs.openneuro.org/packages/openneuro-cli.html
- https://github.com/bids-standard/bids-validator/blob/main/docs/user_guide/command-line.md
