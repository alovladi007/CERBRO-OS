# Can a reloaded Sleep Cassette classifier reproduce every Telemetry decision?

## Question and prior knowledge

The [published transfer](SLEEP-TELEMETRY-PLAN.md) and [review studies](SLEEP-REVIEW-BUDGET-RESULTS.md) already compared normal equations and an augmented QR solution using the same NumPy prediction path. They did not test writing the classifier, loading it from bytes and evaluating it with separate inference code. A transposed matrix, omitted intercept or altered class order can break that handoff even when two solvers agree.

Freeze this engineering test before any new fit or private input access. The **primary requirement is identical stage decisions on all 39,835 retained Telemetry epochs** from both original solutions and their independently decoded and scored copies. One discrepancy fails the test. The original 30,185 agreements and 9,650 disagreements with historical ratings are known. Agreement between implementations is distinct from agreement with a rating.

Use only the fixed combined EEG and horizontal EOG classifier. No tuning, new model comparison, encoder, pretrained checkpoint, treatment analysis or new performance claim. This is a deterministic full comparison on the earlier evaluation set. There is no sampling interval or significance test for equality on these rows.

## Frozen method and data

Use existing authorized offline caches of Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, [DOI 10.13026/C2X676](https://doi.org/10.13026/C2X676), [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/). The change tests preservation of a derived classifier. Keep the [Cassette processing rules](SLEEP-CASSETTE-PROTOCOL.md), [linear method](SLEEP-LINEAR-PLAN.md) and original transfer split. No downloads, external service calls or access to any other cohort.

Verify the following 20 tracked files before and after each run. For each repository-relative path in ascending ASCII order concatenate the lowercase SHA-256 of the file bytes, two ASCII spaces, the path and one LF. SHA-256 of those concatenated ASCII lines must be `ab7df72e9f72afa846b17bed1630c4163b5e7d9771de5449e9bae460a7a9b5a1`. The EEG helpers enter through imports in the frozen reader. Do not call their acquisition, training or recovery routines.

```text
docs/SLEEP-CASSETTE-PROTOCOL.md
docs/SLEEP-LINEAR-PLAN.md
docs/SLEEP-TELEMETRY-PLAN.md
scripts/eeg_continue.py
scripts/eeg_fit_audit.py
scripts/eeg_fold_audit.py
scripts/eeg_recovery.py
scripts/eeg_training_cache.py
scripts/packed_imagery.py
scripts/physionet_fetch.py
scripts/requirements-transfer.txt
scripts/sleep-epochs.sha256
scripts/sleep_cassette.py
scripts/sleep_linear.py
scripts/sleep_overlap.py
scripts/sleep_replay.py
scripts/sleep_telemetry.py
scripts/verify_sleep_overlap.py
web/lib/sleep-evidence.mjs
web/lib/sleep-telemetry-evidence.mjs
```

1. Require distinct private directories outside the repository with no nesting or linked inputs. Parse the original index with both frozen inventory functions. Index SHA-256 must be `1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf`. Check one PSG and one hypnogram per night, unique night slots within each study and person, 153 Cassette nights from 78 people and two Telemetry nights for each of 22 people. Independently count 197 unique indexed PSG digests, 197 unique annotation digests and 394 distinct digests across both kinds and both studies. Stop on any duplicate.
2. Treat the first five characters of the matched night key as a **study-specific** participant code and the sixth as night number. Keep the Cassette and Telemetry namespaces separate. Never join by digits, pool their participant counts as distinct people or infer identity from the files. Distinct digests rule out identical indexed bytes only. Re-encoded or overlapping signals, returning participants and training exposure of other models remain unresolved. No identity matching or membership inference.
3. Use the original non-pickle feature loader and ordered digest over features, labels, progress, context and audit arrays. Require `1b8753f01a3f2a8a808a0e6d43ecc3f36f1f1e64cbd209ff4f2f268d2d51ba7a`, all 408,916 epochs, the five published fold sizes and class support in every fold. The development check relies on the index and previously verified feature cache. It does not reread the Cassette waveforms. Read and verify all 88 local target files against the index during evaluation. Rely on the earlier independent EDF calibration and annotation audit.

## Fit and checkpoint

Before opening target recordings, use `sleep_linear.train_statistics` over `sleep_linear.nights` once and `fit(gram, triangular, -1, slice(0,36))` once. All five Cassette folds contribute. Retain both original float64 solutions with equal class weights, training standardization, ridge penalty 0.01 and unpenalized intercept. Both are expressed directly on the 36 input features. Do not standardize again, use progress as a predictor, refit to target data or use either context mask to select training rows.

Use exactly 3,000 bytes for one deterministic, non-executable checkpoint.

| Byte offsets, inclusive | Meaning |
| --- | --- |
| 0–7 | ASCII `SLPCP001` |
| 8–39 | Raw 32-byte SHA-256 of this frozen plan, binding the method, input commitments and layout |
| 40–1519 | Normal-equation coefficients |
| 1520–2999 | Augmented QR coefficients |

Each coefficient block has 37 rows by five columns, in row-major order as finite little-endian IEEE 754 binary64. The first 36 rows follow Fpz-Cz, Pz-Oz and horizontal EOG, with six log10 band powers then six relative powers per channel in the frozen band order. Row 37 holds the intercept. Columns follow `W, 1, 2, 3+4, R`. No timestamps, paths, records, labels of individual epochs, headers or identifiers enter the file.

Commit the expected SHA-256 in memory before writing. Write once to an anonymous private temporary file outside the repository and both inputs, mode 0600, link count zero. Flush and synchronize, retain a duplicate descriptor, close the writer and reread from offset zero. Check file type, permissions, exact length, full digest, format marker, plan hash and coefficient finiteness. Use a separate standard-library decoder with explicit little-endian unpacking. Verify coefficient bits against both original blocks, including signed zeros. Never accept a checkpoint path or deserialize executable objects. Close every descriptor on success and on error. The operating system releases the anonymous file even after interruption.

## Independent scoring and count checks

Process one Telemetry recording at a time in sorted release order with the unchanged hash, 10-second reblocking, calibration, clock, 30-second epoch, amplitude, annotation, feature and exclusion rules. Require 45,446 complete epochs and 430 trailing seconds, 2,672 unknown, 83 movement and 2,856 amplitude exclusions. Reconcile each night before pooling. Check increasing original grid positions. No padding, interpolation or merging nights. The original eligibility mask depends on annotations, so this cannot simulate prospective use without labels.

- Call the original predictor with both fitted solutions. Also multiply the same intercept-augmented design by each original matrix and its reloaded copy using identical contiguous binary64 layout. Require bit-identical scores before and after reload on this common path for each solver.
- Independently give a scalar scorer only the 36 features and decoded coefficients. For each output use Python `math.fsum` over the 36 scalar products in row order followed by the intercept. Choose the first largest score by a strict greater-than scan. No NumPy matrix operations, shared prediction helper, in-memory fitted arrays, labels, masks, positions, previous predictions or person fields enter this scorer.
- Check all five scores for finiteness and require the largest minus smallest across both solvers and both implementations to be at most 1e−8 for each output, the original absolute score tolerance. Require **exact** class agreement with the original predictor regardless of margins or ties. Count each epoch once, including when both models make the same error. The five scores per epoch give 199,175 score positions.
- Only after scoring, reconcile counts against the [published Telemetry evidence](../web/lib/sleep-telemetry-evidence.mjs). Independently tally direct and reloaded predictions by reference row and predicted column. Match all 25 combined-model cells for each of the full and original reference-defined sleep-context scopes. Require 39,835 and 39,741 epochs respectively and 30,185 and 30,094 diagonal hits. For each reference stage check correct and incorrect totals against both-correct plus corrected and both-wrong plus lost in the original paired table. No refit of EEG-only or other controls. These checks recover the combined margins only.

## Controls and release

Before any real run, use generated non-sensitive cases to check one-hot feature order, unequal stage scores, signed zeros, intercept-only decisions, exact ties, changed hidden labels and masks, a decision flip below the score tolerance, incorrect class or solver order, truncation, extra bytes, altered plan and coefficients, nonfinite values, duplicate digests, incomplete night slots, mismatched counts and temporary-file cleanup on failure.

Use Linux CPython 3.12, NumPy 2.3.5 and SciPy 1.17.0, one numerical thread and peak RSS **below 256 MiB per process**. Require a stable plan and implementation digest. Run two fresh serial processes. Stop on any failed check, interruption, resource overrun or difference in the two aggregate receipts, including checkpoint SHA-256. Preserve failure history without partial results. Never select a subset, relax tolerances or change the split after inspection.

Release only method and source commitments, the single whole-checkpoint fingerprint, group counts, agreement and numerical checks, and explicit limitations. Report the count of identical decisions, total decision and score denominators, same-path bit equality and maximum cross-path score spread over all score positions. Do not include the location or stage of the maximum. Keep checkpoint bytes, fitted weights, individual file digests, recording headers, identifiers, per-row scores, decisions, dates and per-person or night summaries private. The fingerprint checks repeatability under the locked runtime. It cannot authenticate authorship, resolve person-level overlap, demonstrate training exposure of an external model or validate clinical use.
