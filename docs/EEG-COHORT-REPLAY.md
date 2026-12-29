# Offline replay of one complete EEG cohort

Follow the [published analysis amendment](https://github.com/alovladi007/CERBRO-OS/blob/199775aeb1a9c746ccc233c68c9819dbe658871c/docs/EEG-COHORT-REPLAY-PLAN.md) and [development instructions](EEG-DEVELOPMENT-REBUILD.md). Retain two separately produced, byte-identical development reports and the original private fold directories. Keep the joined archive and the earlier rehearsal available. The operator checks these inputs again on every execution. A development report alone cannot authorize scoring.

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
