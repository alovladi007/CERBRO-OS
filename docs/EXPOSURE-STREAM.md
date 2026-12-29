# Checkpoint-specific screening for research inventories

Use this offline operator before attributing a result to an independent
evaluation set. It compares training and pretraining with evaluation
separately, under the same rules as the [small inventory
checker](PRETRAINING-EXPOSURE.md). It reads the exact checkpoint and
protocol as byte streams. It never imports, deserializes or runs the
model. The only output for the browser is a categorical report.

No checkpoint-specific inventory for the Universal Brain Model has been
supplied. Its exposure status remains unresolved. Generated test cases
exercise the software only.

## Prepare the private review

A trusted custodian must independently verify the checkpoint, upstream
coverage, dataset versions, row exclusions, identifier conventions,
protocol and access terms. Freeze the originals, make the following
private bundle, and supply the operator with the approved SHA-256 of
the exact review file through a separate trusted channel. A newly
computed digest from an unreviewed file cannot establish approval.

Use a dedicated Linux host, absolute paths outside Git, owner-only
directories and regular files, no symlinks or hard links. Keep the
scratch directory separate on appropriately protected local storage.
The temporary database contains research tokens. Do not use public
storage, browser sync or an application download folder.

| File in the bundle | Contents |
| --- | --- |
| `review.json` | UTF-8 review record, maximum 8 KiB |
| `checkpoint.bin` | Exact reviewed model bytes, maximum 128 GiB |
| `protocol` | Frozen task definition, maximum 16 MiB |
| `training.tsv` | Fitting, tuning and model selection recordings |
| `evaluation.tsv` | Scoring recordings only |
| `pretraining.tsv` | Only if a checkpoint-specific upstream inventory is available |

The review record has exactly six fields. Use
`schema = "cerebro-exposure-bundle-v1"`, `checkpointSha256`,
`protocolSha256`, `training`, `evaluation` and `pretraining`.
Each partition is an object with exactly these fields.

| Field | Requirement |
| --- | --- |
| `role` | The corresponding partition name |
| `namespace` | 64 lowercase hexadecimal characters identifying the approved participant linkage convention |
| `coverage` | `complete` or, for pretraining only, `partial` |
| `records` | Integer count of unique source recordings in that partition |
| `sha256` | Lowercase SHA-256 of the exact TSV bytes |

When no upstream inventory is available set `pretraining` to JSON
`null` and omit the file. Do not substitute an empty manifest.
Use distinct nontrivial tokens. Each TSV row has precisely 130 bytes
with no header. Write the lowercase 64-character SHA-256 of the original
recording bytes, one tab, the 64-character opaque participant token and
one LF. Sort in strictly increasing order by recording digest within
each partition. Consecutive visits by a participant share their token.
Use a protected linkage process. Never hash names or short subject IDs
directly. File conversions can hide duplicates. Distinct person
namespaces prevent a direct participant comparison.

## Run and interpret

```sh
umask 077
set -C
python -I -B scripts/exposure_stream.py "$BUNDLE" "$SCRATCH" "$REVIEW_SHA256" > "$PRIVATE/report.json"
```

| Exit | Meaning |
| --- | --- |
| 0 | No listed overlap under complete, comparable supplied inventories |
| 1 | Review required because of detected overlap, missing information or incompatible namespaces |
| 2 | Invalid inputs or an operational failure. No report is available |

The operator builds temporary SQLite indexes of only the evaluation
recordings and participants. It reads the other inventories in order,
checks their full digests even after a match and commits index batches
of 4,096. It estimates capacity using 192 bytes per evaluation recording
plus 8 MiB for the index and a 64 MiB reserve. Performance and available
space depend on the host. The parser limit of 100 million rows per
partition is a design limit. It has not been benchmarked at that volume.
The generated test set crosses the 4,096-row batch boundary and checks
compatibility with the small checker. Review interrupted runs for
private scratch files and discard incomplete outputs.

Under **Research laboratories → Foundation model validation**, choose
the original JSON report in the separate checkpoint panel. Only the
unmodified Python output up to 2 KiB is supported. Keep all source files
and review pins with the operator. Redaction deliberately prevents the
page from identifying a study. Confirm the checkpoint-to-report
association separately. No result authorizes a model or data release,
proves completeness or establishes that a reviewer is independent.
