# CAMRI mouse MRI release validation protocol

**Question.** Can the complete BIDS file set of one openly distributed,
nonhuman MRI release pass the official, pinned BIDS Validator with
NIfTI header checks enabled? Record warnings, errors and any incomplete
coverage even when the result is unfavorable.

This is a prospective test of local release validation only. The source
metadata, pointer declarations and the repository's historical summary
were available at planning time. No image files or local validator
findings for this release were examined before this plan. Freeze the
plan before retrieving images. Use only the immutable release below.
Do not switch versions, edit metadata, change schemas or drop failing
files to obtain a pass.

## Public source and scope

Li-Ming Hsu et al. (2021), [CAMRI Mouse Brain MRI Data, OpenNeuro
ds002868 1.0.1](https://doi.org/10.18112/openneuro.ds002868.v1.0.1).
The [contributing center](https://camri.org/dissemination/mri-data/)
explicitly offers the mouse release for public download. Both the
[OpenNeuro snapshot](https://openneuro.org/datasets/ds002868/versions/1.0.1)
and its
[versioned description](https://github.com/OpenNeuroDatasets/ds002868/blob/19ea7dca900d73a1920998a0d8aa59ac5751a669/dataset_description.json)
declare CC0. The description identifies this release by name and DOI
and declares BIDS 1.0.1. The source listing reports 66 files, 22.26 MB,
16 subjects, two sessions and an existing valid status with two warnings.
That status lacks the pinned executable and run details used here.
Record differences without assuming identical rule sets or counting
units.

The public release has no human participant table, auxiliary linked
cohort, behavioral records, scripts, restricted subdirectories, custom
validator configuration or ignored data files. Its 32 sidecars have
two unique contents, identifying the RARE and EPI acquisitions, a
manufacturer and an institution. The two sessions use different
acquisitions. Never infer paired biological change or treat the
directory codes as human participants. Do not export header text,
individual paths, images or validator messages. Stop on any new
restriction, private input, authentication requirement or change to
the public release.

## Immutable inventory

[OpenNeuro Git snapshots](https://docs.openneuro.org/git.html) use
tags. The [published tree](https://github.com/OpenNeuroDatasets/ds002868/tree/19ea7dca900d73a1920998a0d8aa59ac5751a669)
for tag `1.0.1` resolved to
`19ea7dca900d73a1920998a0d8aa59ac5751a669`. Inspect all 69 committed
paths as Git blobs without following links. The initial public review
verified each blob's Git identity and found only 10,807 bytes including
pointer text. Reject additional, missing or altered names, modes,
contents or pointer targets.

| SHA-256 commitment | Value |
| --- | --- |
| Raw recursive zero-delimited Git tree listing | `8422ff692959b08e5087993429e9c92c6907b619f8a6c47d650ffdb4be4b733d` |
| Dataset description | `1341c68695243ad81074e3eefeb7c54f908551e4b6a04ee4e46fbd0e1d16e16c` |
| All 69 blobs | `d11dc79c2ed7a0ce95b6426db361d45bef474936dd2f3607ce372414ec34359a` |
| 37 ordinary files | `e3aa7dd3a5cb69016700ec9e06039dafac4407364be4b88e0cd24ab05d630f57` |
| 32 pointer texts | `5f03575b878f368b413de2b66a269a61dd39d4cf74ca1c52d237a9ed7836b19c` |

For each blob set, hash the concatenation in sorted ASCII path order
of path, NUL and the binary SHA-256 of the blob. The first row uses
`git ls-tree -rz --full-tree` output. These commitments cover metadata
and pointers only.

| Component | Count | Declared bytes |
| --- | ---: | ---: |
| Description, CHANGES and 32 image sidecars | 34 | 5,791 |
| Compressed T2w NIfTI files | 32 | 23,337,342 |
| **BIDS release** | **66** | **23,343,133** |
| Hidden Git and DataLad controls | 3 | 472 |

Require exactly one RARE T2w image in session 1 and one EPI T2w image
in session 2 for each of 16 mouse codes, each with its own sidecar.
All 32 distinct annex keys are MD5E. Payload sizes range from 283,540
to 1,197,108 bytes. The total with administrative files is 23,343,605
bytes. Check all three hidden controls against their Git blobs and
keep them outside the 66-file BIDS validation denominator.

## Acquisition and integrity

1. Use the reviewed Git tag for public metadata and only the documented
   [OpenNeuro public bucket](https://registry.opendata.aws/openneuro/)
   or its official public annex remote for the exact 32 payload paths.
   Anonymous HTTPS only, no credentials, no third-party copy and no
   checkout of the default branch. Keep this separate from the offline
   validator. The bucket's plain paths can change with later releases.
2. Work in a fresh private directory outside application and public
   roots. Accept only the pinned set. Bound downloads by the exact
   expected sizes. Verify size and MD5 for every compressed image
   against its individual Git-annex key **before** using it. Expose no
   image to validation when the inventory is incomplete or mismatched.
   Failed transfers can be retried for the same keys. Record unresolved
   absence or disagreement as a hold.
3. Compute independent local SHA-256 values over every materialized
   file. Record the aggregate path-bound hash using the same convention
   as for the blob sets, now over all 66 regular BIDS files. Recheck
   after validation. Keep individual hashes private. A matching MD5
   is a legacy consistency check. The new SHA-256 values support later
   byte comparisons, with no independent publisher SHA-256 or origin
   authentication implied. Do not treat an S3 ETag as independent proof.
4. Read the compressed streams with bounded decompression, verify the
   gzip end checks and check NIfTI structure separately from official
   validation. Count header and body-length checks over all 32 files.
   Do not interpret voxel intensities. Report any discrepancy separately
   and withhold overall qualification if either check fails.

## Official validator pin

Use the released [BIDS Validator 3.1.1](https://github.com/bids-standard/bids-validator/releases/tag/3.1.1).
[PyPI](https://pypi.org/project/bids-validator-deno/3.1.1/#files) reports
a verified publisher from the upstream
[release workflow](https://github.com/bids-standard/bids-validator/blob/cee84e101e6d1433530d329756a80ae933a58c2e/.github/workflows/wheels.yml)
at `cee84e101e6d1433530d329756a80ae933a58c2e`. This is the publication
record, not an independently rebuilt wheel or a claim of local
signature verification. Verify exact SHA-256 values before execution.

| Item | SHA-256 |
| --- | --- |
| `bids_validator_deno-3.1.1-py3-none-any.whl` | `45e37e791f4fec10fd421055b7252171284a36dbdd368848b211f9b4f22fc415` |
| Release `deno.lock` | `70eedc6a5450393a3bc34a8b72a9e4ee13067ac81ddf207eeff5ddf768637b1a` |
| Deno 2.5.6, Linux x86-64 glibc executable from `@deno/linux-x64-glibc@2.5.6` | `af311da844fc9898be927f0ebc271057bebce4b4ea53287b45fd44b795bc37e5` |

The upstream [packaging source](https://github.com/bids-standard/bids-validator/blob/cee84e101e6d1433530d329756a80ae933a58c2e/pdm_build.py)
bundles the CLI with frozen dependencies. The release lock pins
`@bids/schema` 2.0.1. Use the unmodified JavaScript member
`bids_validator_deno/bids-validator.js` directly from the verified
wheel. Record its SHA-256. Require the validator to report 3.1.1.
Confirm the bundled schema version from the actual result and flag
disagreement. No online schema selection, dev build, legacy npm
validator or default broad-permission wrapper.

## Decision and controls

Use a fresh, bounded, one-CPU process and a clean environment. Supply
a local tree of regular files, never a Git reference, unresolved link
or filename list. Restrict Deno to the required local reads and a
minimal environment. Deny network, subprocess and script write access.
Use the [standard CLI](https://bids-validator.readthedocs.io/en/stable/user_guide/command-line.html)
with JSON output and all TSV rows enabled. No warning suppression,
config, pruning option, alternative schema or ignored NIfTI headers.

* Check the preflight with generated fixtures, including missing and
  altered files, unsafe paths, invalid gzip or headers and contradictory
  validator summaries. Run a separate invalid generated NIfTI control
  with correct naming through the official executable. Require an
  image-header error. No controls change the published release.
* Run two independent validator processes over the fixed materialized
  release. Require identical aggregate summaries and issue counts by
  severity and code. Check 66 files, 23,343,133 bytes, 16 subject codes,
  two session labels and anatomical MRI only. Record elapsed times and
  peak memory where available. Do not infer file-by-file access from
  the summary alone.
* Record a complete no-error result only with both exit codes zero,
  no errors, stable inputs, all controls and all scope checks passing.
  Report every warning category. An exit of 16 with error findings is
  a validation failure. Unexpected exits, missing coverage, inconsistent
  results, failed controls or altered inputs mean unverified. Do not
  suppress a failed first run or relabel an operational failure as a
  BIDS violation.
* This evaluates the bundled rules against a release declaring BIDS
  1.0.1. It does not reconstruct the historical validator or establish
  MRI quality, completeness of provenance, image anonymization,
  authorization for downstream use or biological validity.

The [existing intake gate](OPENNEURO-REALDATA.md) remains unchanged.
It does not accept these T2w images as T1w, this count exceeds its
16-file processing ceiling and MD5E is outside its SHA-256 policy.
Do not issue any review, benchmark, subject split or analysis clearance.
This exercise cannot alter the [BrainVision hold](BRAINVISION.md) or
the [second candidate review](OPENNEURO-CANDIDATE.md).
