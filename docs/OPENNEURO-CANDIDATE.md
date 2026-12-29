# OpenNeuro candidate review · ds007558

**Hold before processing.** The 121 published EDF size declarations are
all smaller than the minimum implied by the accompanying continuous EEG
metadata. Every event position fits the conservative sample capacity.
A reviewer needs to resolve duration, discontinuities and channel mapping
before treating the markers as analyzable intervals. No waveform or EDF
header was obtained. Human review, payload verification, partitioning and
official BIDS validation remain outstanding.

## Source and scope

Mengsha Qi (2026), [EEG Pre/Post Intervention Dataset](https://doi.org/10.18112/openneuro.ds007558.v1.0.0),
[OpenNeuro ds007558 v1.0.0](https://openneuro.org/datasets/ds007558/versions/1.0.0).
The [published metadata](https://github.com/OpenNeuroDatasets/ds007558/tree/4690824536a9af0c777764097c2ea287c631fbda)
declares raw BIDS 1.8.0 and [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
Both the tag and local HEAD resolve to
`4690824536a9af0c777764097c2ea287c631fbda`. This is a separate acquisition
and format from [the ds004148 candidate](BRAINVISION.md).

The small published footprint, repeat sessions, EEG channel tables,
eye-state markers and SHA256E annex pointers make this useful for checking
the existing EDF intake. The public license declaration does not establish
participant consent for a particular downstream use. The participant table
has source linkage columns. The diagnostic uses only the BIDS label for
matching. Keep the clone private and review the linkage risk alongside the
original consent, anonymization and EDF header handling.

## Metadata observations

| Check | Observed |
| --- | --- |
| Tracked tree | 853 paths, including two Git/DataLad control files. OpenNeuro lists 851 files. |
| Ordinary files | 732 metadata files totaling 1,885,244 bytes |
| Locked pointers | 121 distinct SHA256E EDF keys, 717,853,888 declared payload bytes |
| Per EDF | 3,896,320 to 10,295,632 declared bytes |
| Full logical size | 719,739,132 bytes, roughly 686.4 MiB, before storage overhead |
| Participant coverage | 67 distinct BIDS labels, matching the 67 participant table rows and directory codes |
| Visits | 55 pre and 66 post, with 54 pairs, 1 pre only and 12 post only |
| Scan references | All 121 scan tables list all six corresponding EEG files once each |
| Sidecars | All declare continuous recording, a common reference and 200 Hz. Total declared duration is 93,545.735 seconds. |
| Channels | 106 files with 19 EEG channels, 13 with 21 EEG channels, 2 with 19 EEG channels and 1 ECG channel |
| Cross-file agreement | 19 common EEG channel names. Channel lists differ across visits in 14 pairs. Fifteen files have missing x coordinates on some electrodes. |
| Task metadata | Every filename has task label `rest`. Three post sidecars have a different task name. |

Distinct BIDS codes support grouping across visits. They cannot verify
unique biological identities or independence. The visit labels do not
establish elapsed time, allocation, treatment identity or randomization.
Missing visits can bias a paired analysis. No treatment-effect estimate or
eligible cohort has been inferred.

### Event interpretation

All 43,922 event rows are zero-duration markers. Each sample number agrees
with onset in seconds times 200 within 0.000001 samples. Rows are ordered
by sample. Six files have a second row at an already occupied sample.
The pinned files use both English and Spanish descriptions. The diagnostic
accepts the observed eye labels only with their corresponding numeric codes.

| Marker | Rows | Coverage |
| --- | ---: | --- |
| Eyes closed, 65 | 591 | Present in every file |
| Eyes open, 66 | 451 | Present in every file |
| Photic stimulation, 5 | 42,264 | 28 files |
| Discontinuity, 2 | 77 | 44 files |
| Other markers | 539 | No interpretation assigned |

In 21 files, consecutive eye markers within the sequence of eye labels
repeat the same state. A rule that alternates eyes-open and eyes-closed
conditions would misread those labels. Durations, stimulus overlap, gaps
and usable windows require separate review. An annotation row does not
supply an independent participant or a verified physiological state.

### Why the byte counts require review

The [BIDS 1.8.0 EEG specification](https://bids-specification.readthedocs.io/en/v1.8.0/04-modality-specific-files/03-electroencephalography.html)
describes recording duration in seconds and distinguishes continuous from
discontinuous records. The [EDF specification](https://www.edfplus.info/specs/edf.html)
defines 256 fixed header bytes, another 256 per signal and two bytes per
ordinary sample. For this diagnostic, let C be the number of listed signals,
including ECG. Let N equal 200 times the sidecar duration, which is integral
within rounding tolerance for every recording. Assume that all listed
signals were continuously stored at their declared 200 Hz.

- The minimum size is `256 × (1 + C) + 2 × C × N` bytes. Extra channels or
  EDF+ annotation overhead would require additional space.
- Every declared payload falls short by 418 to 60,610 bytes. In 109 files
  the nominal signal bytes alone exceed the entire declared file size.
- Subtracting the minimum header and dividing the remainder by `2 × C`
  yields an upper bound in samples per channel under the same assumptions.
  Each such capacity corresponds to a whole number of seconds and is
  0.055–7.975 seconds shorter than the declared recording. All event sample
  indices lie within these bounds.

The discrepancy does not establish file corruption or identify its cause.
A conversion step, omitted time, differing header rates or stale sidecars
could change the interpretation. Do not truncate, resample, infer missing
intervals or silently change the published metadata. An authorized review
must compare actual header fields, record counts, timing and marker alignment.

## Existing gates

| Gate | Current finding |
| --- | --- |
| Version and license | Git, DOI, BIDS version and CC0 declarations agree at the metadata level. |
| Format and pointers | The [reader](../scripts/bids_pipelines.py) accepts EDF. The annex key format matches the [release gate](../scripts/bids_release_gate.py). No key has been checked against an actual EDF. |
| Human review | Absent. No authorization file was created. Processing and benchmarking each require independent clearance under the [operator procedure](OPENNEURO-REALDATA.md). |
| Checkout and validator | The metadata clone has no working checkout. A complete verified checkout and a vetted, pinned offline BIDS Validator are required. No validator ran here. |
| Processing budget | 121 files exceed the release gate's 16-file maximum. The full payload also exceeds the default 512 MiB total budget in the [intake manifest](../scripts/bids_intake_manifest.py). |
| Held-out design | The published count exceeds the minimum of five codes for the [grouping helper](../scripts/bids_subject_split.py). No secret, ordering, partition, training or benchmark was produced. |

A complete-release study needs a reviewed processing plan that preserves
all visits within each partition and checks all payloads. Never pick the
first 16 files by name, reroll a split to fit the cap or use metadata
eligibility as authorization. The current reader only describes a bounded
initial segment. It cannot evaluate a pre/post intervention or eye-state
contrasts as implemented.

## Reproduce the metadata diagnostic

Use a private, metadata-only, no-checkout Git clone of the exact tag,
outside the source tree. Do not run Git-annex content retrieval. The clone
for this check occupied about 508 KiB on disk. After obtaining it, work
offline. The [diagnostic](../scripts/second_candidate.py) checks the tag,
tree and sizes before reading Git blobs with network protocols disabled.
It rejects changed pins and never resolves annex symlinks. A successful
command means the metadata review ran and returns a **hold**.

```sh
umask 077
export DS007558_METADATA=/absolute/private/path/to/ds007558
GIT_LFS_SKIP_SMUDGE=1 git clone --no-checkout --depth 1 --single-branch \
  --branch 1.0.0 --filter=blob:limit=1m \
  https://github.com/OpenNeuroDatasets/ds007558.git "$DS007558_METADATA"
python3 scripts/second_candidate.py "$DS007558_METADATA" | sha256sum
python3 -m unittest discover -s tests -p test_second_candidate.py -v
```

| SHA-256 input | Digest |
| --- | --- |
| Committed dataset description | `d20a8f057f157d1a3f00fe35bf97b52fde8e208313b29628a618cc61e7f06d28` |
| Recursive zero-delimited Git tree listing | `8a1f7658e77b4383e4161951aab3e38f457cba7d2609cda96608cab50a49a4bc` |
| All metadata and pointer blobs | `1f3383a7ed38a12f5379d75411852b9fe9b33be14b53c2a0248e38eb42c12598` |
| Declared EDF key set | `25fef3c77c34eeae04184eef8713bc39f9e68dca5c5de8bd2939621f40eb7d62` |
| Aggregate diagnostic stdout, UTF-8 with final LF | `75398c11e2178409b97d5b1735e822c2f519f83f50b825d9c06f38ff707e4c27` |

The metadata digest concatenates sorted ASCII paths, a NUL after each path,
and each corresponding binary SHA-256 digest. The key-set digest hashes
the sorted declared EDF hex digests joined by LF without a trailing LF.
It fingerprints the declarations only. The [tests](../tests/test_second_candidate.py)
include a pinned-clone check, plus negative checks for a changed tag,
unsafe pointers, duplicate labels, malformed annotations and missing review.
