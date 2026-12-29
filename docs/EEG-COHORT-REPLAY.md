# Offline replay of one complete EEG cohort

Follow the [published analysis amendment](https://github.com/alovladi007/CERBRO-OS/blob/199775aeb1a9c746ccc233c68c9819dbe658871c/docs/EEG-COHORT-REPLAY-PLAN.md) and [development instructions](EEG-DEVELOPMENT-REBUILD.md). Retain two separately produced, byte-identical development reports and the original private fold directories. Keep the joined archive and the earlier rehearsal available. The operator checks these inputs again on every execution. A development report alone cannot authorize scoring.

## PhysioNet results · December 29, 2026

**The rebuilt after-cue encoder achieved 68.91% balanced accuracy.** The two executions produced byte-identical [aggregate reports](EEG-SOURCE-REPLAY.json), SHA-256 `b6f480b7cdb068decef5c45bc14ff04d3f87753813eeb6f3d4ccc7040bcd933c`. Both checked the [verified training archive](EEG-DEVELOPMENT-REBUILD.md) and 327 imagery recordings. The 43 held-out people contributed 1,918 trials. Each person's two class recalls received equal weight, then each person received equal weight.

| Method | Balanced accuracy | 95% interval | Correct left of 971 | Correct right of 947 |
| --- | ---: | ---: | ---: | ---: |
| After-cue encoder | 68.91% | 65.16% to 72.64% | 682 | 639 |
| Before-cue encoder | 51.44% | 48.73% to 54.02% | 526 | 461 |
| Spatial EEG | 59.00% | 55.82% to 62.30% | 597 | 537 |

The after-cue encoder gained 17.46 percentage points over the before-cue encoder (paired 95% interval 13.11 to 21.83). It corrected 650 errors and made 316 new ones. Against the spatial classifier the gain was 9.91 points (5.25 to 14.52), with 514 corrections and 327 new errors. These trial counts describe disagreements. The participant-weighted scores cannot be recovered by simply pooling the counts.

Across ten five-fold starts the after-cue scores ranged from 67.44% to 70.15%. Of 43 people, 40 scored above 50%, one tied and two fell below. The ensemble score matched the December 23 participant mean and exceeded the December 24 mean by 0.147 percentage points. This does not establish identical checkpoints or individual decisions. See [the original runs](EEG-ENCODER-RESULTS.md#reconciliation).

| One-CPU execution | Elapsed seconds | CPU seconds | Peak KiB |
| --- | ---: | ---: | ---: |
| First score | 292.951 | 278.232 | 445,328 |
| Independent verification | 273.802 | 262.785 | 442,888 |

The intervals use 10,000 participant resamples with the fitted models fixed. These are repeated observations of the original cohort. Directional cue responses may contribute. The Graz and Cho archives were unavailable for this rebuild, so neither external result was repeated. The study cannot establish voluntary control, transfer to a new site or clinical performance.

Open **Research laboratories → Rebuilt EEG model** to inspect the results, download both training and evaluation reports and check the link between them. A separate [local probability reviewer](EEG-PROBABILITY-REVIEW.md) handles pooled calibration reports. This checkpoint contains no measured probability study.

Uses information from Gerwin Schalk (2009), [EEG Motor Movement/Imagery Dataset v1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, [ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/). See [source attribution](EEG-RELIABILITY.md).

## Inputs

Run in the pinned Linux CPU environment and the reviewed source checkout. Only a custodian with permission for the data should execute the scoring workflow. Keep temporary reports, paths, raw signals and model files out of source control and browser sync. This operator has no download option. It accepts three cohort names.

| Name | Required local input in addition to the development records |
| --- | --- |
| `source` | Complete verified EEGMMIDB imagery cache, original or losslessly packed |
| `graz` | The same source cache and all 18 verified BNCI files in a separate directory |
| `cho` | The same source cache and the 52 verified, reduced numeric archives from the original Cho intake |

The original evaluator reads the PhysioNet cache for its spatial comparator. Only the named cohort receives encoder scores. The [historical reference replay](EEG-ENCODER-RESULTS.md#reference-file-replay) supplies the expected comparator records directly from the published aggregates. The scorer rejects a change in data composition, decision counts, spatial accuracy or confidence interval. No held-out outcome alters model selection.

## Check both participant orders

The original spatial transfer study lists the PhysioNet holdout in source order. The encoder orders it by the fixed split hash. The same 10,000 sets of integer indices at seed 742 consequently select different people in those two orders. The two published spatial estimates are both 0.5900121548, with identical confusion counts. The transfer report gives a 95% interval of 0.55889399 to 0.62338286. The encoder report gives 0.55820939 to 0.62297172.

This difference was found by inspecting the public aggregate reports before the first test run. For validation, invert the exact participant permutation on the comparator matrices and reproduce the transfer interval in source order. Independently check the comparator in the original encoder order against the published encoder interval. Keep the same tolerance in both checks. Graz and Cho use the same order across these two reports. All new paired estimates use the encoder order, including comparisons with the spatial model.

## Execute twice

Set the same private paths as for the [development verification](EEG-DEVELOPMENT-REBUILD.md). Set `PHYS` to the private source cache and use an empty directory for `RUN`. Use absolute canonical paths. These examples use Bash.

```bash
set -eu
umask 077
scores=("$DEV" "$WORK" "$PRIOR" "$COPY" "$PRIVATE/join-first.json" "$PRIVATE/join-second.json" "$PHYS")
taskset -c "$CPU" python -I -B scripts/eeg_cohort_score.py source "${scores[@]}" "$RUN/source-first.json" 2>"$RUN/source-first.log"
taskset -c "$CPU" python -I -B scripts/eeg_cohort_score.py source "${scores[@]}" "$RUN/source-first.json" --verify >"$RUN/source-checked.json" 2>"$RUN/source-checked.log"
cmp "$RUN/source-first.json" "$RUN/source-checked.json"
```

Use a distinct first receipt and distinct log paths for each cohort. Replace `source` with `graz` or `cho` and add the corresponding `--external` path to both commands for that cohort. No external path is accepted for `source`. The first execution creates an exclusive private aggregate. A second execution with `--verify` must reproduce the entire file before writing the checked result to standard output. Inspect exit codes and keep any discrepancies for review.

The report holds group decisions, paired contrasts, ten five-fold start means and joint error counts. No network weights, recording paths or individual predictions are included. Time and peak memory are written separately on success. The estimates reuse participants from the historical analyses. Read the [interpretation limits](EEG-ENCODER-RESULTS.md) and cite each original source. Do not import a one-cohort receipt into the three-cohort report viewer.

## Inspect linked aggregates without loading any recordings

Open **Research laboratories → Study inventory → Link training to its evaluation**. Select the unmodified development report from the join command. Add up to three verified single-cohort reports from the same rebuild. This viewer checks the published CPython 3.12.16 environment. Other patch releases are outside this viewer’s locked configuration. The first-pass and verified evaluation JSON have identical contents, so keep the separate operator attestations of both runs. Files stay in memory. Clearing either selection discards the previous inspection. The export contains aggregate metrics, the source file fingerprints and the list of cohorts still absent.

The inspector requires the exact development JSON bytes referenced by the evaluator, including the final newline. It checks the recorded training and scoring source digests, package versions, all 100 fits, every fold count, both numerical tolerances, the earlier restart comparison and the common archive digest. It distinguishes measured epochs from gaps after interruption. Summed block time can include overlapping folds. Peak process memory covers blocks with receipts only.

Each selected cohort must match the design, the published spatial comparator, confusion totals and the paired differences. Joint trial counts must be compatible with the before-cue and spatial confusion matrices. The inspection distinguishes improvements and losses on individual trials from accuracy averaged equally over people. The aggregate cannot reconstruct individual predictions, authenticate the operator, establish that training occurred or recreate a participant bootstrap. Those require the protected offline replay. Do not use formatted copies, historical reports, model weights or individual-level tables in these fields.

The structural tests use generated development records and previously published marginal counts. The example joint tables in tests are feasible controls only. No test fixture is presented as an observed cohort.
