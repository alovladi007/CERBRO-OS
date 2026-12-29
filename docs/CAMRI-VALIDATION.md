# Replaying a complete nonhuman BIDS release

**Both official validation runs checked all 66 BIDS files and reported
zero errors and 644 warning instances each.** All 32 compressed images
also passed separate gzip, NIfTI-1 header and exact body-length checks.
The validator rejected a generated image with an unreadable header.
This result covers the file structure under a newer schema than the one
declared by the dataset. It does not clear the images for processing.

This is a file-validation exercise on Hsu et al., [CAMRI Mouse Brain MRI
Data 1.0.1](https://doi.org/10.18112/openneuro.ds002868.v1.0.1) (CC0).
The [prospective protocol](CAMRI-VALIDATION-PLAN.md) was published at
`ab87fc1fb2d192ccfebb678123458e0b8651a586` before acquisition. It records
the [source terms](https://camri.org/dissemination/mri-data/), Git
commit, exact counts, archive checks, validator version and decision
rules. No grant of permission for downstream research is implied.

## Observed on December 29, 2026

The two processes examined the same 23,343,133 bytes. Their summaries
agreed on 16 mouse codes, two session labels and anatomical MRI. All
32 compressed files matched the published MD5E lengths and checksums.
The public download completed with 32 new images, none unavailable
and none skipped. The separate structure reader found 32 readable
NIfTI-1 images, no NIfTI-2 images and no mismatched payload lengths.

| Warning code | Instances in each full validation |
| --- | ---: |
| `SIDECAR_KEY_RECOMMENDED` | 640 |
| `JSON_KEY_RECOMMENDED` | 3 |
| `README_FILE_MISSING` | 1 |

The [OpenNeuro listing](https://openneuro.org/datasets/ds002868/versions/1.0.1)
shows two warnings. The public listing does not establish an identical
rule set, validator version or counting convention. Our figures count
individual issue objects per run, with three distinct codes. They do
not represent 644 affected files. We preserved the disagreements and
made no changes to the published sidecars or image headers.

| Process in the first complete exercise | Exit | Elapsed seconds | Peak KiB |
| --- | ---: | ---: | ---: |
| Generated unreadable-header control | 16 | 2.300 | 128,876 |
| Full release, first pass | 0 | 4.662 | 134,160 |
| Full release, second pass | 0 | 2.427 | 138,632 |

Timing includes each individual CLI launch and exit. It excludes
download, metadata and structural checks, version probes and the
supervisor. Peak resident memory uses Linux `wait4` for each process.
This is a same-host repeat under shared load. The processes share the
local release and runtime. Their agreement cannot establish independent
validation by another implementation or institution.

The initial control-only preflight stopped before opening any images
because the supervisor expected the bare version number. The pinned
executable printed `bids-validator 3.1.1`. The exact string check was
corrected before repeating the control. The repeated control and the
control inside the first complete exercise each detected the generated
unreadable header. No complete execution failed or required a retry.

### Retained evidence

The [versioned aggregate](CAMRI-VALIDATION.json) preserves the first
full output, SHA-256
`8f6f9e77e9f4264e43d8df854c41b8f0460f4e7848ef15b12642ddfd1fba613e`.
The validation scripts at local commit
`27b0d7b99bc9e0fc561d45af7639ed9668a11b29` produced this result.
The path-bound SHA-256 over all 66 materialized BIDS files is
`956f20104e14fe856d6f690f23bdd1735c03e0a40ebfd420ae731fa994b11921`.
It uses the plan's sorted path, NUL and binary SHA-256 convention.
Byte checks agreed before and after validation. This is a new local
commitment. The original MD5E pointers supply no independent publisher
SHA-256. File validation cannot waive the
[processing limits](OPENNEURO-REALDATA.md) for modality, file count,
hashes or authorization. Both human EEG candidates remain on hold.

## Scope of the tools

* The [inventory reader](../scripts/camri_inventory.py) inspects exact Git
  objects with remote protocols disabled. It matches all 69 paths and
  byte commitments. It checks the three hidden Git and DataLad files
  separately. Their absence from the 66-file BIDS denominator agrees with
  the [upstream dotfile rule](https://github.com/bids-standard/bids-validator/blob/cee84e101e6d1433530d329756a80ae933a58c2e/src/files/ignore.ts).
* The [separate acquisition tool](../scripts/camri_source.py) requests
  only the 32 fixed paths in the official OpenNeuro public S3 bucket.
  It uses serial HTTPS requests, rejects redirects and reads at most the
  declared bytes plus one for each response. It checks length and legacy
  MD5 before exclusive file creation. A repeated command rechecks
  already present files. Three unavailable files halt a pass. A failed
  content comparison stops acquisition. No real data are acquired by CI.
* The [offline check](../scripts/camri_validation.py) stages an exact
  tree of 66 private regular files. It checks gzip termination and CRC,
  single-file NIfTI-1 or NIfTI-2 magic, dimensions, storage type, bit
  depth, aligned voxel offset and exact body length, with a 32 MiB
  expanded bound per image. These are limited structural checks. They
  cannot validate anatomical quality, acquisition history, every optional
  extension or voxel values.
* The [upstream validator](https://github.com/bids-standard/bids-validator/tree/cee84e101e6d1433530d329756a80ae933a58c2e)
  uses its own header reader. It checks a prefix of each image, so the
  separate full-stream length and integrity checks matter. The official
  wheel bundles schema **2.0.1**, implementing BIDS **1.11.2**. This
  differs from the dataset's BIDS **1.0.1** declaration. No schema
  override, Git-ref mode, suppression flag or custom issue configuration
  is used. The earlier BrainVision diagnostic used a different development
  bundle on metadata only.
* The runner invokes the exact upstream JavaScript bytes, SHA-256
  `2f372d9e4ef9d99537323ed5315c71e8eea2ed99d3a492f6a6c8f5f6f31bdedb`,
  from a verified wheel. The package wrapper would permit network access,
  filesystem writes and a Git subprocess. The direct invocation omits
  those grants, limits reads to its temporary working directory, starts
  with a small clean environment and uses the bundled dependencies only.
  A generated unreadable NIfTI header with a valid BIDS name must first
  be rejected with exit 16 and an image-header error.

## Operator procedure

Use a trusted Linux x86-64 glibc host, CPython 3.12, a selected logical
CPU, Git and the Deno 2.5.6 executable whose SHA-256 is in the plan.
Keep data and the runtime outside the checkout. Use canonical absolute
paths. Set `CEREBRO_CAMRI_DIR` to a new private directory and
`CEREBRO_CAMRI_DENO` to the executable itself. Allow room for the
download, a separate temporary release and the extracted JavaScript.
Review the current rights and source restrictions before acquiring
anything.

```sh
umask 077
mkdir -m 700 "$CEREBRO_CAMRI_DIR"
GIT_LFS_SKIP_SMUDGE=1 git clone --no-checkout --depth 1 --single-branch --branch 1.0.1 \
  https://github.com/OpenNeuroDatasets/ds002868.git "$CEREBRO_CAMRI_DIR/metadata"
python3 -I -B -m pip --isolated --disable-pip-version-check download --no-deps \
  --no-cache-dir --only-binary=:all: --index-url https://pypi.org/simple \
  --dest "$CEREBRO_CAMRI_DIR" bids-validator-deno==3.1.1
taskset -c "$CPU" "$PY" -I -B scripts/camri_validation.py \
  "$CEREBRO_CAMRI_DIR" "$CEREBRO_CAMRI_DENO" --control
```

The control verifies the Git release metadata and exact approved
wheel and Deno binary first. It opens no source image. If it succeeds
and the release is approved for local validation, acquire the images.
[OpenNeuro](https://registry.opendata.aws/openneuro/) was accessed
December 29, 2026.

```sh
taskset -c "$CPU" "$PY" -I -B scripts/camri_source.py \
  --fetch-public-ds002868 "$CEREBRO_CAMRI_DIR"
```

Disconnect external networking for the remaining checks. Preserve
successful and unsuccessful aggregate outputs separately. Supply a
private path outside the checkout for `REPORT`.

```sh
taskset -c "$CPU" "$PY" -I -B scripts/camri_validation.py \
  "$CEREBRO_CAMRI_DIR" "$CEREBRO_CAMRI_DENO" > "$REPORT"
```

The offline runner also repeats the negative control. Exit 0 means
complete checks without errors or a successful control-only command.
Exit 2 on a completed full report means validator errors or an
independent structural problem. Exit 1 means an unverified run.
Any command error or missing result leaves validation unconfirmed.
Resolve acquisition, runtime and integrity problems independently.
Never modify the source data or discard a failed run to obtain a pass.

The [fixture tests](../tests/test_camri_validation.py) run with
`python3 -B -m unittest discover -s tests -p test_camri_validation.py`.
By default they do not execute Deno, read real images or contact the
network.

For the [explicit private comparison](PRIVATE-QUALIFICATION.md), set
both environment variables to the canonical paths used above. Review
the selection before supplying the release interpreter and expected
digest. The test compares the entire published report excluding only
the new elapsed times and memory peaks.

```sh
python3 -I -B scripts/private_qualification.py --preview --suite test_camri_validation \
  --input CEREBRO_CAMRI_DIR --input CEREBRO_CAMRI_DENO
python3 -I -B scripts/private_qualification.py --regression-python "$PY" \
  --suite test_camri_validation --input CEREBRO_CAMRI_DIR --input CEREBRO_CAMRI_DENO \
  --expect-selection "$REVIEWED_SELECTION"
```
