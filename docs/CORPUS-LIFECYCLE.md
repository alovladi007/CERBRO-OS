# Private corpus custody and withdrawal checks

The [offline verifier](../scripts/corpus_lifecycle.py) answers a narrow
question. Does each registered artifact still have current custody records,
unchanged local bytes and an unblocked chain of declared inputs?

A hold on a source blocks dependent features, figures, models, aggregates
and backups, including objects with several parents. A withdrawal covers
the entire OpenNeuro accession across versions in this journal. The checker
resolves holds **before opening affected derivative files**. It returns
counts and a process exit code. It never moves, releases, deletes, serves,
trains on or decodes an opaque artifact.

This is an additional local check for the
[OpenNeuro public pilot](OPENNEURO-REALDATA.md). It leaves the separate
[processing registry](../scripts/research_registry.py) intact. That registry
records processing provenance at registration time. This verifier checks
continuing custody against a separate, externally signed journal. It reads
no registry key, private signing key, API token or private database.
Restricted sources, research-plane operations, benchmark permission and
cross-institution transfers remain outside this tool.

## Run in a private operator environment

Use a POSIX host with Python 3.12 and the project's vetted `cryptography`
dependency. Run offline with a trusted clock, a quiescent local directory
and an independently operated signing process. The operator must obtain
two current SHA-256 values through a trusted channel outside the directory.

- `POLICY_SHA256` pins the exact bytes of the institution's policy file.
- `HEAD_SHA256` pins the current final signed event, including its signature.
  The journal's own last entry is insufficient as a checkpoint.

```sh
python scripts/corpus_lifecycle.py "$PRIVATE_DIRECTORY" \
  --policy-sha256 "$POLICY_SHA256" --head-sha256 "$HEAD_SHA256"

python scripts/corpus_lifecycle.py "$PRIVATE_DIRECTORY" \
  --policy-sha256 "$POLICY_SHA256" --head-sha256 "$HEAD_SHA256" \
  --target "$OBJECT_SHA256"
```

| Exit | Meaning | Operator response |
| --- | --- | --- |
| 0 | All registered objects are consistent, or the specified target and its ancestry are consistent | Continue the separate authorization and release process. Never treat this result as permission to access data. |
| 1 | Untrusted control files, storage boundary violation, unknown object, bad signature, broken chain or stale checkpoint | Block the whole directory pending independent review. |
| 2 | At least one held object, or the specified target is held | Block affected use. Route the reported reason to the responsible reviewer. |

Treat **any** nonzero exit, missing output, unexpected schema or interrupted
check as a refusal. With `--target`, a separate unrelated hold still appears
in the global counts even when the target is consistent. Omit that flag
for a whole-directory release check. Output schema is
`cerebro-custody-audit-v1`. Reasons can overlap. Counts include source
manifests as well as registered derivatives. Output includes policy and
journal fingerprints, but omits actors, paths, accession codes, object IDs
and scientific values. Keep the report private.

## Storage contract

Use a dedicated, operator-owned 0700 directory outside the repository.
Files must be operator-owned 0600 regular files with one hard link. The
checker rejects symbolic links on reads, uses a directory descriptor and
compares file identity, size and change times across each read. Unknown
directory entries invalidate the inventory. The only expected entries are
`policy.json`, `journal.json` and files named by their exact lowercase,
64-character SHA-256 digest, without an extension. Keep original recordings
and the separate SQLite registry outside this directory.

The limits are 32 KiB for policy, source manifests, human review records
and aggregate BIDS reports, 4 MiB and 4,096 signed events for the journal,
and 512 MiB total for the registered derivative objects. Opaque artifacts
are streamed in chunks of at most 1 MiB. No archive, model or feature
parser runs. For held objects, checks stop before the file read.
Unregistered files and unknown top-level fields are refused.

## Independent signing contract

An institution maintains its own roster, private keys, consent evidence
and authorized decision process. This verifier only accepts **public**
[Ed25519 keys](https://cryptography.io/en/stable/hazmat/primitives/asymmetric/ed25519/).
There is no signing or clearance command here.

The policy object has exactly the following fields.

| Field | Requirement |
| --- | --- |
| `schema` | `cerebro-custody-policy-v1` |
| `institution` | Operator-assigned code, 2–80 ASCII letters, digits, dots, dashes or underscores, beginning with a letter or digit |
| `plane`, `purpose` | `commercial`, `local-processing`. The existing deployment plane check must also agree. |
| `validFrom`, `expiresOn` | Inclusive ISO calendar dates, evaluated against the operator host's local date |
| `reviewers`, `custodians` | Two disjoint maps of actor codes to raw Ed25519 public keys in lowercase hexadecimal. Use 1–64 people per role. Keys and actor codes cannot be reused between entries. |
| `validatorSha256` | The independently reviewed validator binary's digest for report comparison |

The journal is an ordered JSON array of objects with exactly `body` and
`signature`. Each signature is the 64-byte Ed25519 signature in lowercase
hexadecimal over the canonical body. Canonical encoding throughout the
chain is the existing registry's `canonical(value).encode("ascii")`, using
Python sorted keys, compact separators, ASCII escaping and finite numbers.
Compute each event ID by hashing the canonical **complete envelope**
including its signature. Pin the latest event ID externally after any
authorized change. Duplicate JSON keys are invalid.

Every body contains `schema` equal to `cerebro-custody-event-v1`,
`policySha256`, `seq` counting from 1, `previous` equal to the prior event
ID or 64 zeroes for the first entry, `on` as an ISO date, `actor` from the
pinned policy and `action`. The policy digest binds the institution, scope,
validator and roles. Dates must be nondecreasing, within the policy period
and no later than today. Additional fields depend on the action.

| Action and signer | Additional fields | Effect |
| --- | --- | --- |
| `source` · reviewer | `accession`, `version`, `commit`, `modality`, `manifestSha256`, `reviewSha256`, `retainThrough` | Bind the exact intake inventory and original operator review. The source ID is its manifest digest. |
| `store` · custodian | `objectSha256`, `bytes`, `media`, `parents`, `retainThrough` | Register a local artifact and 1–32 distinct, earlier object IDs. Its ID is the content digest. |
| `review` · reviewer | `target`, `expiresOn` | Record one independent, expiring custody review for a stored artifact. Unreviewed artifacts stay held. |
| `hold` · reviewer | `target` | Block that source or artifact and every descendant. |
| `withdraw` · reviewer | `target` | Given a source ID, block every source under its accession and their descendants, including later journal entries. |

Media must be `bids-report`, `features`, `model`, `aggregate`, `figure` or
`backup`. Objects and source identities may be registered only once.
A version tag cannot point to two different commits in one policy.
Requiring previously registered parents prevents cycles and dangling
links. No action silently clears an earlier hold. Expired policy, source
review, custody review or retention date independently blocks reuse.
Retention is inclusive. Expiry never initiates automatic deletion.

### Reconcile the existing intake records

Source files are the exact bytes of a
[`cerbro-intake-manifest-v1` inventory](../scripts/bids_intake_manifest.py)
and its `cerebro-openneuro-review-v1` record. The reviewer signing the
source event must match the named reviewer. The original review must pass
the [release gate](../scripts/bids_release_gate.py) on the event date and
remain current today. The manifest must match the accession, version,
commit and modality. A local inventory makes no BIDS validation claim.

A `bids-report` must have exactly one source parent. The verifier compares
an unpartitioned v2 processing report to its manifest's file count and
input-content digest, the approved validator digest and the existing
registry's aggregate report checks. It also checks metric names, finite
means and denominator counts. This cannot reconstruct omitted file-level
measurements. Other media receive content and dependency checks only.

## Limits and verification

The verifier supplies **logical holds**. No existing process is intercepted.
Operators must integrate the exit check with a protected read path, isolate
held material, account for external copies and manage retention or disposal
under their own policy. An older journal with an older external checkpoint
can hide later withdrawals. A compromised signing process or omitted
dependency can misstate custody. Offline signatures attest possession of
the corresponding key under the pinned roster. They cannot establish the
signer's employment, authority, consent or correctness. The host clock and
the external checkpoint must be trusted independently. A file can change
after a check. This tool provides no rollback-resistant external storage,
physical quarantine, deletion proof, account isolation or compliance
certification.

Run `python -m unittest discover -s tests -p test_corpus_lifecycle.py -v`.
The [suite](../tests/test_corpus_lifecycle.py) creates disposable keys and
fictional records in temporary directories. It exercises signed metadata
binding, changed sources and reports, withdrawal across versions, multiple
parents, expired reviews, retention, policy separation, rollback, tampering,
unregistered files, links and return codes. No actual institutional approval
or controlled dataset is included.
