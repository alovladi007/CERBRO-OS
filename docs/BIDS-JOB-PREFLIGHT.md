# Offline BIDS job preflight

The [operator command](../scripts/bids_job_preflight.py) compares a queued job
with **current, independently checkpointed custody** before it opens a local
data checkout. A processing review can still be within its original date
range when a later signed event withdraws a source. That job must stop.

**Obtain separate authorization before reading the checkout for this check.
A match never grants access.** The scan hashes approved files. It neither
runs the BIDS validator nor starts analysis, a worker or a cloud job. A
result is specific to the time and files observed. The existing release
and processing commands do not enforce this preflight automatically.

## Scope

Only the [public OpenNeuro pilot](OPENNEURO-REALDATA.md) is in scope. The
accepted request concerns an unpartitioned local descriptive job for a
single exact CC0 raw snapshot and modality. The commercial plane must be
explicitly selected and agree with the signed policy. The check does not
cover restricted inputs, research-plane use, model training, benchmark
partitions, patient data or transfers. It has no effect on any held
candidate's eligibility.

This command uses the existing [signed custody journal](CORPUS-LIFECYCLE.md)
and [intake inventory](../scripts/bids_intake_manifest.py). It takes no
registry key, identity token or signing secret. The commercial processing
registry records completed reports separately. The synthetic
[AWS Batch definition](NEURO-EXPANSION.md#paired-learning-and-aws-preparation)
cannot accept these jobs.

## Before opening data

1. In the responsible institution's controlled process, verify the individual
   operator, independent reviewer, exact processing scope, current withdrawals,
   approved source and retention dates. Verify that the reviewed software,
   validator dependencies, Git and Python runtime are the ones installed.
2. Obtain the SHA-256 of the policy bytes, **current journal checkpoint**
   and request bytes through an independent trusted channel. Use the existing
   journal's canonical complete signed envelope fingerprint for its head.
   Do not infer the current head from a restored directory. An old signed
   journal paired with an old pin can hide a withdrawal.
3. Verify the independent job inventory, attempt number and any cancellation.
   An external checkpoint for the exact previous attempt receipt is required
   for each retry. Retain independent records of accepted request pins, all
   attempts, cancellations and operator identity. Local files alone cannot
   detect deletion of the latest records.
4. Use an offline, single-purpose POSIX environment with trusted time, a
   system Git on the default search path, Python 3.12 and the existing
   `cryptography` dependency. Run in a sandbox with no credentials or
   network and with OS limits on resources. The CLI clears inherited Git
   settings and ambient credentials before invoking the inventory, and
   disables optional Git index writes. Trusted quiescent local checkouts
   are required. Review repository configuration, filters, filesystem
   monitors and hooks separately. Never run this against untrusted Git
   configuration or a repository requiring remote object retrieval.

Use three separate, non-nested operator-owned 0700 directories outside
the application repository without symlinks in their paths.

- The **vault** follows the existing custody layout. Only the target
  manifest and original review are read in addition to the policy and
  journal. The verifier checks the journal and directory inventory without
  opening unrelated data or derivatives.
- The **queue** contains 0600 owner-only request and receipt files with one
  hard link each. Keep this directory outside web roots, shared datasets
  and version control. Its filesystem must support exclusive creation,
  file synchronization and directory synchronization.
- The **dataset** is an approved, complete local Git checkout with a real
  `.git` directory. Use read-only storage when available. Local Git
  status and tree queries may inspect more of the checkout than the
  selected modality. File budgets cover the selected payloads only.

The **validator** is a separate executable file outside all three
directories. Supply its real path. It must be operator-owned or root-owned,
with one hard link, at most 512 MiB and no group or world write permission.
The check verifies only executable bytes, permissions and stability. A
launcher digest alone cannot establish the runtime, schema, package set
or successful validation. See [toolchain checks](CAMRI-VALIDATION.md).

## Externally reviewed request

Store the exact UTF-8 JSON object under the lowercase SHA-256 of its bytes
in the queue, without an extension. Maximum size is 32 KiB. Duplicate keys
and extra fields are refused. The request pin identifies this job.
Changing any request field creates a different job requiring external
review. There is no self-approval command.

| Required field | Contract |
| --- | --- |
| `schema` | `cerebro-bids-job-v1` |
| `plane`, `purpose`, `partition` | `commercial`, `local-processing`, `all` |
| `method` | `cerbro-bids-descriptive-v2` |
| `custodian` | Assigned code in the policy's custodian roster. This field cannot authenticate the caller. |
| `policySha256`, `journalHeadSha256` | Exact current pins obtained separately. A newer journal requires a fresh request, even if unrelated. |
| `sourceEventSha256`, `manifestSha256` | Signed source event's complete canonical envelope fingerprint and exact intake-manifest byte digest. The signed event binds the original review, modality, snapshot and retention date. |
| `validatorExecutableSha256` | Exact executable digest from the policy |
| `methodSha256` | Canonical source-file map fingerprint below |
| `queuedUTC`, `expiresUTC` | Exact UTC timestamps with whole seconds in `YYYY-MM-DDTHH:MM:SSZ`. Inclusive start and exclusive end, no longer than 24 hours. Custody dates remain inclusive local dates. |
| `maxFiles`, `maxBytes` | Positive integer limits, 1–16 files and 1,024–536,870,912 bytes. Both must cover the exact signed inventory. |
| `maxAttempts` | Integer from 1 to 4, counting the first attempt |

For the method pin use SHA-256 of the registry's canonical ASCII JSON
mapping each basename to its exact lowercase SHA-256. The fixed set under
`scripts/` is `bids_job_preflight.py`, `bids_intake_manifest.py`,
`bids_release_gate.py`, `bids_pipelines.py`, `bids_subject_split.py`,
`corpus_lifecycle.py` and `research_registry.py`. The reference function
is `method_sha256()`. Review the files on a trusted release independently.
A running Python process cannot authenticate its own code.

## Check a single attempt

Use independently obtained pins and operator-private arguments. Do not
paste arguments, receipts or raw diagnostics into tickets or shared logs.

```sh
CEREBRO_DEPLOYMENT_PLANE=commercial python3 -I -B scripts/bids_job_preflight.py \
  "$VAULT" "$QUEUE" "$DATASET" "$VALIDATOR" \
  --policy-sha256 "$POLICY_SHA256" --head-sha256 "$HEAD_SHA256" \
  --request-sha256 "$REQUEST_SHA256" --attempt 1
```

The script checks the signed chain, custodian role, original reviewer,
retention, explicit holds, accession-wide withdrawal across versions,
source and method pins and the validator. It then rebuilds the local
inventory using the existing Git tag, commit, BIDS description, Git blob
or Git-annex checks and repeated content hashes. The scan caps the
selected file count at the signed count and selected bytes at the signed
size with the intake tool's 1 KiB minimum. It compares the entire resulting
manifest and rechecks controls, time, executable and method. A successful
check still leaves `bidsValidated` false.

The command emits one `cerebro-bids-preflight-v1` JSON summary. It omits
paths, identities, digests, participant fields, job contents and subprocess
messages. Retain even aggregate measurements privately. Only exit 0,
`status=matched` and `receiptComplete=true` indicate a completed comparison.
Every other result, missing output or unexpected schema requires a stop.

| Outcome | Response |
| --- | --- |
| `invalid-request`, `attempt-conflict` | Verify private storage, request pin, schema, prior receipts and independent attempt inventory. Rejected submissions can have no attempt receipt. |
| `custody-blocked`, `outside-window`, `controls-changed`, `method-changed` | Stop and obtain current independent evidence. Keep any read data isolated. |
| `validator-mismatch`, `inventory-failed` | Inspect the authorized local copy, software or checkout. Only these two recorded refusals allow an explicit retry after review. |
| `inventory-mismatch` | The returned manifest disagreed. Investigate under custody controls before considering a new request. |
| `cancelled`, `operator-interrupt`, `receipt-failed` or incomplete output | Treat access as possible until reconciled. Keep all files and review externally. Do not resume this job. |

**Immediately before processing**, independently recheck identity,
current policy, latest checkpoint, cancellation, permission, exact source
and software pins. Repeat the relevant custody checks after restoring a
[versioned object](CUSTODY-RESTORE.md) or rolling back a deployment.
Never reuse an old successful receipt as an authorization. Apply the
existing release gate and actual validator separately. This tool cannot
detect transient swaps, unreported changes, later revocations or stale
pins supplied by a compromised operator.

## Receipts, cancellation and measurements

Each admitted attempt creates a new 0600 JSON Lines file exclusively in
the queue. Its lookup name is the custody fingerprint of the canonical
object containing `schema` equal to `cerebro-bids-preflight-attempt-v1`,
`requestSha256` and integer `attempt`. Use `name_for(request_pin, attempt)`
to reproduce the name. The lookup name differs from the content digest.

- `start` binds the job, ordinal and previous receipt SHA-256, initially
  64 zeroes. The operator links this to their separate identity log.
- `checkout` records intent to enter the data directory. Both earlier
  events are synchronized and verified before opening the checkout.
- `finish` records the verdict and measurements. A partial receipt or
  missing terminal event cannot support a retry. Treat an interrupted
  attempt conservatively even if the last line seems complete.

For an approved retry append `--attempt 2 --previous-sha256 "$PREVIOUS_SHA256"`
in place of `--attempt 1`. Use the independently checkpointed SHA-256 of the
entire preceding receipt including line endings. The bounded chain is
checked back to the first attempt. No automatic retry or overwrite occurs.
Protect all receipt bytes independently. Files are append-only during the
run but remain mutable to the account owner afterward.

To cancel, the responsible operator records the cancellation externally
and places a marker named `<request-sha256>.cancel` in the private queue.
Its presence alone blocks the job. The command polls at checkpoints,
including around the inventory. It cannot interrupt an in-progress file
read or recall earlier reads. Use the host's incident procedure for an
immediate stop. Keep the marker and independent record through retention.

`checkoutAccessPossible` indicates entry into the checkout check, without
claiming an exact count of bytes read. `queueWaitMs` is elapsed time from
the reviewed queue timestamp to the first invocation, unknown on a retry.
`wallMs` covers the preflight from function entry to measurement before
terminal receipt writing. It excludes interpreter startup. CPU milliseconds
separate the process and waited-for children. Linux peak RSS values in KiB
are lifetime high-water marks of the process and its largest child,
reported separately and never summed. `actualCost` stays null. No bill,
GPU utilization or job completion can be inferred.

## Generated checks

```sh
python3 -I -B -m unittest discover -s tests -p test_bids_job_preflight.py
```

The [tests](../tests/test_bids_job_preflight.py) use disposable keys,
fictional custody and review metadata and a temporary tagged Git
repository. Its opaque bytes exercise inventory only. They check hidden
same-size edits, early and late cancellation, held or withdrawn sources,
role and budget mismatches, receipt interruption, invalid retries,
concurrent control changes and anonymous output. No network, cloud
account, real approval or private source is involved.
