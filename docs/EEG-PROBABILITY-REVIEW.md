# Review two local EEG probability reports

Open **Research laboratories → Study inventory → Probability checks**. This checkpoint includes the analysis code and reviewer. No measured Brier scores or reliability curves are bundled. The [held-out classification study](EEG-COHORT-REPLAY.md) measures a different outcome.

Use only the pooled JSON reports produced by the [release procedure](EEG-PROBABILITY-RELEASE-PLAN.md). Never open raw predictions, private reliability bins or recordings in this panel. A single-trial bin could reveal a person's prediction and label.

## Generate two reports offline

A custodian with authorized local inputs can follow the [frozen study](EEG-PROBABILITY-PLAN.md). Finish the [two development checks](EEG-DEVELOPMENT-REBUILD.md) and [both source evaluations](EEG-COHORT-REPLAY.md) first. Use the same isolated Linux environment and the same variables. Set `DEST` to a new absolute directory outside the repository, web server and any synchronized storage. Preserve both independent executions, including their logs. These Bash commands stop on any disagreement and refuse to replace existing output.

```bash
set -euo pipefail
set -C
umask 077
mkdir -m 700 "$DEST"
inputs=("$DEV" "$WORK" "$PRIOR" "$COPY" "$PRIVATE/join-first.json"
        "$PRIVATE/join-second.json" "$PHYS" "$RUN/source-first.json" "$RUN/source-checked.json")
runner=(taskset -c "$CPU" python -I -B)
method=c2ec0c03701e8cb22f1e015700ced0a10d4cc6594882e7c18692801b60f76bb0
release=5f72cc88341d69bbd82ba8ccfa57dc00535aa1bfc8b85245c72537bdb07cd5c0
test "$("${runner[@]}" scripts/eeg_probability_replay.py lock)" = "$method"
test "$("${runner[@]}" scripts/eeg_probability_public.py lock)" = "$release"
for i in 1 2
do
  "${runner[@]}" scripts/eeg_probability_replay.py "${inputs[@]}" --code-sha256 "$method" \
    >"$DEST/private-$i.json" 2>"$DEST/private-$i.log"
done
cmp "$DEST/private-1.json" "$DEST/private-2.json"
for i in 1 2
do
  "${runner[@]}" scripts/eeg_probability_public.py "${inputs[@]}" \
    "$DEST/private-1.json" "$DEST/private-2.json" --release-sha256 "$release" \
    >"$DEST/pooled-$i.json" 2>"$DEST/pooled-$i.log"
done
cmp "$DEST/pooled-1.json" "$DEST/pooled-2.json"
sha256sum "$DEST/pooled-1.json" "$DEST/pooled-2.json"
```

## Read the comparison

After confirming successful independent runs, select `pooled-1.json` and `pooled-2.json`. The browser checks exact byte equality, the source and development digests, analysis version, participant counts, pooled support and consistency of the released numbers. Each nonempty range must include at least five distinct contributors. A person may appear in several ranges. Matching files alone cannot establish how many times the operator ran or verify the underlying private predictions. Retain the original logs for review.

The Brier score is the mean squared error of the predicted probability of a right cue. Lower is better. The panel compares the after-cue score with a band-power classifier, the before-cue encoder and a constant probability of 0.5. A positive difference favors the after-cue encoder. The intervals account for resampling participants while holding the trained models fixed. The ensemble table averages across all prespecified start combinations of each size.

The browser keeps the reports in memory. Clear the selection to discard the comparison. An exported copy contains the local pooled bytes and requires the same handling as the originals. The contributing data are from Gerwin Schalk (2009), [EEG Motor Movement/Imagery Dataset v1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, [ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/). See the [data attribution](EEG-RELIABILITY.md).
