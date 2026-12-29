# BrainVision study planner and local EEG benchmark

Open **Research laboratories → Plan a BrainVision study** at `/app/#research-labs/brainvision`. The planner compares any two of five conditions. Export records the exact protocol. Plan storage is optional on a sync-enabled Node host. Static hosting supports export and local aggregate inspection.

## What was actually checked

Source: Wang et al., [OpenNeuro ds004148 1.0.0](https://doi.org/10.18112/openneuro.ds004148.v1.0.0), [study paper](https://doi.org/10.1038/s41597-022-01607-9). The snapshot declares CC0. This proposed classification analysis is distinct from the published study and from EMN-2 meditation timing.

At commit `0c740d838a2c33feeec0b6e514aea323d0e65ca4` the audit read Git objects for JSON descriptions, channel tables and annex pointers. No participant waveforms, marker contents or header contents were used for these counts.

| Metadata check | Observed |
| --- | ---: |
| Participants × sessions × tasks | 60 × 3 × 5 |
| Recording sets | 900 |
| Descriptions declaring 60 / 61 / 64 EEG channels | 200 / 699 / 1 |
| Tables listing 61 channels at 500 Hz | 900 |
| Signal sizes incompatible with 61 channels of even byte width | 4 |
| Eyes closed vs open records flagged for channel count | 81 of 360 |
| People passing all six metadata checks for this comparison | 33 of 60 |
| Candidate header, marker and signal files | 594 |
| Candidate bytes, excluding other dataset files | 7,247,116,008 |

A flag does not prove corruption. Exclusions could introduce selection bias. Check the original reference, calibration, channel order and timing before making any scientific claim. Resolve inconsistencies with the data provider through a new versioned review. No silent repairs. This release has no measured human performance for this dataset.

## Reproduce the inventory and preflight

Use Python 3.12 with the pinned dependencies in `.github/workflows/approved-bids-pilot.yml`. A local Git repository containing the exact tag and metadata is sufficient. Run from the CERBRO-OS root. Keep the exported plan and all private files outside both repositories. Use one high-entropy 64-character lowercase hexadecimal split key under access control for the entire snapshot. Freeze it before any results are seen.

```sh
python scripts/bids_brainvision_inventory.py "$DATASET" > "$PRIVATE/inventory.json"
node --input-type=module -e '
  import {inventory} from "./web/lib/brainvision-inventory.mjs";
  import {readFileSync} from "node:fs";
  import assert from "node:assert/strict";
  assert.deepEqual(inventory,JSON.parse(readFileSync(process.argv[1])));
' "$PRIVATE/inventory.json"
python scripts/bids_brainvision.py --preflight --root "$DATASET" \
  --protocol "$PRIVATE/plan.json" --split-key-file "$PRIVATE/key"
```

The preflight returns only counts, footprint, protocol SHA-256 and a keyed assignment digest. It reads Git metadata even if no working tree is present. The full cohort is ranked once before exclusions. A small partition is grounds for reporting limited precision or stopping, never for trying keys until the split looks favorable.

## Requirements for analysis

Use the existing [OpenNeuro local review](OPENNEURO-REALDATA.md) in a separately authorized offline environment. The server never initiates a download or a training job. A human attestation cannot authenticate itself. Protect the review, independent integrity manifest, key, validator and read-only checkout with external access controls. This pilot only accepts an explicitly cleared public snapshot. Restricted, research-only and BDSP data are outside its scope.

1. Obtain the exact clean, locked annex checkout and authorized files independently. The validator must be cleared for the entire checkout. The description spells its BIDS version `1.2`. Only the pinned commit and exact description digest receive this parser exception. Any nonzero validator result still stops analysis. Compatibility of the original recordings with this strict reader and validator is unconfirmed.
2. Prepare a private JSON object mapping each selected logical Git path to its independently verified lowercase SHA-256. The original MD5E keys alone are insufficient. To determine the exact private path set, import `cohort` from `scripts/bids_brainvision.py` with `scripts` on the Python path. Use `cohort(root, git_entries(root), plan, split_key)[3]` inside the authorized environment. Keep paths and individual hashes private.
3. In addition to the current named EEG review, require `benchmarkCleared` and `modelTrainingCleared` true, `trainingTask` equal to `brainvision-state-v1`, `assignmentHmacSha256` from preflight and `protocolSha256`, `manifestSha256` and `validatorSha256` bound to the exact reviewed bytes. Approve a single primary comparison before running. Changing tasks, participant rules, split, or inputs requires another review.
4. Run in a private directory with a restrictive umask. Retain the source revision, environment lock, authenticated review and run report there. Open the aggregate JSON in the planner with the same comparison selected. The viewer validates consistency only. It cannot authenticate a report.

```sh
umask 077
python scripts/bids_brainvision.py --root "$DATASET" \
  --protocol "$PRIVATE/plan.json" --split-key-file "$PRIVATE/key" \
  --manifest "$PRIVATE/sha256.json" --review "$PRIVATE/review.json" \
  --validator "$VALIDATOR" --validator-sha256 "$VALIDATOR_SHA256" \
  > "$PRIVATE/aggregate.json"
```

## Scientific protocol

* The reader supports 300 seconds of continuous little-endian, multiplexed float32, 61 channels at 500 Hz, positive microvolt calibration, matching basenames and one initial segment. Other variants stop the run. Repeated posterior signals, malformed markers, broken links, failed hashes or insufficient clean windows stop the entire run.
* Use O1, Oz, O2 and Pz as recorded. Retain nonoverlapping two-second windows with 1–200 µV peak-to-peak on all four channels. At least 80% must remain per recording. This amplitude screen cannot remove all ocular or muscle artifacts.
* Sum Hann periodogram densities times 0.5 Hz in [4,8), [8,13), [13,30) Hz. Take per-channel medians over windows then log10 after flooring at 1e-12 µV². Each recording yields one 12-element vector. Windows never become independent participants.
* Train on visit 1 of training participants with training-only scaling and balanced ±1 ridge targets. Choose the first best penalty among 0.1, 1, 10 and 100 on validation participants at visit 2. Evaluate once on disjoint test participants at visit 3. Visits 1 and 2 for those same people are descriptive sensitivity checks.
* Report confusion matrices in plan order, equal-class accuracy, a 10,000-resample participant percentile interval and an exact two-sided within-person label-swap test. The test assumes exchangeability under the null. Tied pairs add no information. With four informative pairs the smallest possible two-sided p-value is 0.125. Bootstrap intervals can be misleading with few participants or identical outcomes. P-values are unadjusted. Running multiple plans requires a prespecified multiplicity strategy.
* Task order, eye movements, visit effects and selection remain possible confounds. This is a within-dataset research benchmark. Independent-laboratory replication, independent review of the waveforms and clinical validation remain open.

## Storage and tests

`GET/POST /api/sync/brainvision` and owner-only `DELETE /api/sync/brainvision/{id}` share session, origin, CSRF and encrypted snapshot protections. The server rebuilds canonical plans from the pinned commit and one of ten task pairs, deduplicates retries, includes plans in account export and removes them on account deletion. Existing encrypted backups follow their ordinary retention period. No free-text notes, reports, participant IDs, private keys or raw EEG are accepted as plan fields.

`tests/test_bids_brainvision.py` compares a generated waveform with MNE-Python and known power, exercises integrity failures, and checks held-out isolation. `tests/brainvision-browser.py` drives the real encrypted server in Chromium. CI uses generated fixtures only.

## Visit-level selection audit · December 23, 2026

The pinned Git inventory reproduced all 900 records. For eyes closed
versus eyes open, 46, 47 and 46 people had both records free of the
two metadata flags at visits one, two and three respectively. The
intersection fell from 46 to 46 to 33. Thus 27 of 60 people (45%)
would be excluded by the all-visits screen. This attrition can affect
generalizability. It does not establish corruption or biased outcomes.

Run the following with the pinned Git checkout. The script reads only
committed metadata and annex pointers, requires exact inventory agreement
and cross-checks set intersections against direct per-person screening
for all ten comparisons.

```sh
python scripts/brainvision_selection.py "$DATASET" > "$PRIVATE/visits.json"
```

**Intake decision — hold.** No recording is cleared by this calculation.
Resolve the channel declaration and signal size discrepancies with an
authorized review, check header calibration, marker timing and channel
order, and validate the complete approved snapshot before analysis.
The planner keeps the same protocol and cannot issue clearance.

## Channel classifications and exact sizes · December 28, 2026

The [pinned CC0 metadata](https://github.com/OpenNeuroDatasets/ds004148/tree/0c740d838a2c33feeec0b6e514aea323d0e65ca4)
give a more specific explanation for the exclusions. All 900 channel tables
list the same 61 names in the same order and classify them all as EEG. Every
JSON sidecar names FCz as the reference. The JSON classification varies.

| JSON channel counts | Recording sets | Wrong size for the proposed reader | Eyes closed or open |
| --- | ---: | ---: | ---: |
| 61 EEG, 0 miscellaneous | 699 | 3 | 279 |
| 60 EEG, 1 miscellaneous | 200 | 1 | 80 |
| 64 EEG, 0 miscellaneous | 1 | 0 | 1 |

The 200 sidecars in the second row agree on the total number of channels
but disagree with the tables on their types. The metadata alone cannot
identify which electrode the authors considered miscellaneous. The 64-channel
declaration also disagrees on the total. Its annex pointer gives the
61-channel byte count. A matching size cannot establish the actual encoding.

The frozen reader expects 300 seconds × 500 samples/s × 61 channels × 4 bytes,
or 36,600,000 bytes per signal. Exactly 896 published signal pointers
match. The other four belong to arithmetic (visits 2 and 3), memory
(visit 3) and music (visit 3). Across the dataset, one recording has both
flags, giving 204 distinct flagged records (201 + 4 − 1). Two people have
both kinds of flags across their records. These counts answer different
questions.

For the eyes comparison, **all 360 pointers have the expected size**.
The 81 channel conflicts account for all 27 excluded people. The original
33 candidates and the intake hold remain unchanged. Before revising the
screen, establish which channel was classified differently, verify headers
and channel order, and resolve the four size discrepancies with the data
provider. No headers, markers or waveforms were read for this audit. A
complete authorized checkout and official BIDS validation remain necessary.

### Repeat the check

Use a local clone with the pinned tag. This command needs only Git objects.
It compares to the original inventory, checks all ten task comparisons and
stops if the exact-size check disagrees with the original byte flag.

```sh
python scripts/brainvision_audit.py "$DATASET" --module | cmp - web/lib/brainvision-audit.mjs
DS004148_METADATA="$DATASET" python -m unittest discover -s tests -p 'test_brainvision_audit.py'
```

In the planner, choose a task pair and expand **Review channel and file-size
discrepancies**. The export includes the pinned commit, description digest,
aggregate counts and affected task/visit sizes. It includes no paths or
participant identifiers. It is separate from the study plan, authorization
and private payload manifest.

## BIDS metadata diagnostic · December 28, 2026

**Hold** for [Wang et al., ds004148 1.0.0](https://doi.org/10.18112/openneuro.ds004148.v1.0.0),
declared CC0. The [official Deno build](https://github.com/bids-standard/bids-validator/tree/9b8167c61171e41dedf92b213a11bf49eedb1013)
(version 3.1.1-19-g6abe40b6, bundled schema 2.1.0-dev) examined the pinned
Git tree in offline mode. The run returned exit 16 across 5,585 entries.
The [aggregate](../web/lib/brainvision-validator.mjs) records 541 error
occurrences and 45,492 warning occurrences. A finding can repeat across
files belonging to one recording. They are not participant counts.

| Error | Occurrences | Review needed |
|---|---:|---|
| REQUIRED_COORDSYSTEM | 180 | Check electrode coordinates against the corresponding coordinate-system file. |
| TSV_ADDITIONAL_COLUMNS_MUST_DEFINE | 360 | Supply source-supported definitions for size and manufacturer in the associated metadata. |
| TSV_VALUE_INCORRECT_TYPE | 1 | Review the offending value and intended column type with the source curator. |

The validator did not recognize BIDS version 1.2 as written. Its 603 EEG and
600 miscellaneous channel mismatch warnings are consistent with three
findings per affected recording set. Preserve the original release. Request
any corrections as a new reviewed revision. Recheck the full checkout with
a vetted release validator and approved schema before processing. No raw
waveform, header calibration, or marker timing was qualified by this run.

### Reproduce the negative result

Use a private, metadata-only Git clone of the [pinned tag](https://github.com/OpenNeuroDatasets/ds004148/tree/1.0.0)
and a separate local checkout of the validator build at the commit above.
Pass the native Deno 2.5.6 executable. The command checks the release tag,
six JavaScript file digests and the runtime version, reads all metadata
rows and denies network access to the validator. It retains only allowlisted
issue counts. Never publish raw validator JSON, which contains participant
metadata and paths.

```sh
status=0
python scripts/brainvision_validator.py "$METADATA" "$BUNDLE" "$DENO" > "$PRIVATE/counts.mjs" || status=$?
test "$status" = 2 && cmp "$PRIVATE/counts.mjs" web/lib/brainvision-validator.mjs
```

Exit 2 means the diagnostic reproduced a validation failure. Exit 1 means
the diagnostic itself could not be verified. Neither outcome grants clearance.

## Task order and selection · December 29, 2026

**Keep intake on hold.** Even if the channel and BIDS discrepancies are
resolved, the proposed eyes comparison cannot separate eye state from
recording position. In the [pinned participant table](https://github.com/OpenNeuroDatasets/ds004148/tree/0c740d838a2c33feeec0b6e514aea323d0e65ca4),
eyes open came first and eyes closed second in all 180 sessions. The same
pattern holds in all 99 sessions of the 33 people retained by the screen.
Testing on different people preserves that pattern.

The [study paper, pp. 3–6](https://doi.org/10.1038/s41597-022-01607-9)
describes **three sessions in two lab visits**. Older planner fields labelled
“visit” refer to sessions. The authors also describe eye movement removal
with ICA and ICLabel for the eyes-open recordings. A replication should vary
position within sessions and document common preprocessing across conditions.
Without this, interpret even a high score as a result for the recorded
protocol. A label-swap calculation alone cannot resolve the confounding.

### What the order fields show

All 60 rows matched one and only one participant in the recording inventory.
Each of the 180 session rows defined a permutation of positions 1 through 5.
The three cognitive tasks occupy positions 3–5 nearly equally when sessions
are pooled. Within a given session the most frequent position accounts for
57 or 58 of the 60 recordings of each task.

| Task | Most common position in session 1 | Session 2 | Session 3 |
|---|---:|---:|---:|
| Eyes open | 1 (60) | 1 (60) | 1 (60) |
| Eyes closed | 2 (60) | 2 (60) | 2 (60) |
| Arithmetic | 5 (58) | 4 (57) | 3 (58) |
| Memory | 4 (58) | 3 (57) | 5 (58) |
| Music | 3 (58) | 5 (57) | 4 (58) |

The planner now shows the full position tables and two **metadata-only**
controls for each of the ten comparisons. For each retained participant, use
all *other* retained participants in one source session to count each task
at each position. For both session 3 records of the omitted person, predict
the task with more votes for its position. A tie or unseen position receives
half credit, the expected score under a fair coin flip. Average over the two
labels per person, with equal weight per person. Each participant appears once
as the target. This control uses no EEG or private split assignment.

| Comparison | People | Session 1 votes → session 3 | Session 3 votes → session 3 |
|---|---:|---:|---:|
| Eyes closed vs eyes open | 33 | 66 / 66 | 66 / 66 |
| Eyes closed vs each cognitive task | 33 | 65.5 / 66 | 65.5 / 66 |
| Eyes open vs each cognitive task | 34 | 67.5 / 68 | 67.5 / 68 |
| Each pair of cognitive tasks | 34 | 33.5 / 68 | 66.5 / 68 |

The last three rows each describe three comparisons with identical totals.
Each comparison in those rows had one tied vote. The session 3 to session 3
control diagnoses the design within a session, without claiming prospective
performance. Cross-session scores show how a change in order can affect the
same rule. These controls do not estimate the accuracy of an EEG model.

For eyes closed versus eyes open, those retained had mean age 19.85 years
and 15 of 33 (45.5%) were recorded as female. Those excluded had mean age
20.22 years and 17 of 27 (63.0%) were recorded as female. The 17.5 percentage
point difference describes this screen. It cannot establish an effect on
prediction accuracy. The report contains no participant identifiers, linked
records or questionnaire values.

### Reproduce both version and design checks

The [1.0.1 tag](https://github.com/OpenNeuroDatasets/ds004148/tree/f3ce98fa8e907b2498ebd359a1ea12f911a0964c)
changed only the release notes and dataset description. All recording
pointers and participant metadata are identical to 1.0.0. No reviewed
protocol was migrated. Use a private metadata-only clone containing both
tags. The following commands read committed Git objects offline, reject an
unexpected release, and compare the generated aggregate byte for byte.

```sh
python scripts/brainvision_order.py "$METADATA" --module | cmp - web/lib/brainvision-order.mjs
DS004148_ORDER_METADATA="$METADATA" python -m unittest discover -s tests -p 'test_brainvision_order.py'
node --test tests/brainvision-order.test.mjs
```

In **Check recording order and participant selection**, export the selected
comparison separately from the saved study specification. Source digests
refer to the public participant table and dictionary. The metadata review
cannot authorize a waveform read or substitute for full BIDS validation.

## Full checkout size and presence gate · December 29, 2026

The 7.25 GB candidate subset is insufficient for full-snapshot validation.
The pinned tree contains 6,497 tracked paths. Its 3,609 locked annex pointers
refer to 100,119,400,044 bytes. These are expected logical sizes from the
Git objects. This audit did not fetch or validate any annex content.

| Group | Files | Logical bytes |
|---|---:|---:|
| Git metadata | 2,888 | 2,122,494 |
| EEG signals | 900 | 32,933,230,453 |
| Headers | 900 | 1,005,840 |
| Markers | 900 | 454,735 |
| Published derivatives and supporting files | 909 | 67,184,709,016 |
| Total | 6,497 | 100,121,522,538 |

The Git count includes the derivative tree and support files. The validator
reported 5,585 entries in its own scope. The two counts serve different
purposes. Disk planning must also account for Git storage, directory entries
and any separate analysis outputs.

```sh
python scripts/brainvision_snapshot.py "$METADATA"
DS004148_METADATA="$METADATA" python -m unittest discover -s tests -p 'test_brainvision_snapshot.py'
```

The offline benchmark now checks that every tracked metadata file matches
its Git blob and that every locked annex link resolves to the expected
regular object of the declared size. It repeats those checks after the
validator and after feature extraction. The presence check reads no annex
payload bytes and cannot detect same-size corruption. The independent SHA-256
manifest and content verification for every selected file are still required.
Keep the approved checkout read-only. Complete presence alone never grants
authorization or BIDS clearance.

### Local report consistency

For a selected comparison, the viewer now checks the number of held-out
people against the pre-exclusion test capacity of 12. It also recomputes
the two-sided paired probability. For $n$ people, let $a,b$ be the two
diagonal confusion counts and $i$ the reported number with both answers
correct or both wrong. Then $(i+a+b-n)/2$ people must have both answers
correct. The remainder of the $i$ people must have both wrong. The viewer
rejects impossible integer allocations, incompatible accuracy, intervals
outside the possible participant scores and inconsistent binomial tails.
Consistency cannot authenticate a local result or establish exchangeability.
