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
