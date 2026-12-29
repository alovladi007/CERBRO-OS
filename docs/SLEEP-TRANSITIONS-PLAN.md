# Sleep-stage transitions in the external cohort

## Question and analysis freeze

Do errors cluster at a change in the technician's stage rating, and does adding the horizontal eye channel help equally at changes and during stable stages? This is a secondary, descriptive analysis of the [Sleep Telemetry transfer study](SLEEP-TELEMETRY-PLAN.md). The overall scores and paired stage counts are already known. No additional training choices or target tuning are permitted.

Use all 153 Sleep Cassette nights for the same fixed linear fits and all 44 Sleep Telemetry nights for evaluation. Require the same source index, features, signal calibration, exclusions, stage pooling, both numerical solvers, and the exact previously published pooled confusion matrices for each of the four models. Require exact paired correctness counts by stage. Stop on drift. Keep the two nights of each target participant together. The 22 people are the only resampling units. No participant or recording identifiers, raw signals, weights, dates or row-level decisions belong in public outputs.

## Definitions

- The unit is a retained 30-second target epoch in the full recording. Use the immediately preceding **original** 30-second epoch in the same night only when both were retained. Obtain integer positions from the audited epoch progress and original length. Never bridge an exclusion or a night boundary.
- Classify the epoch as a change if its technician stage differs from that predecessor, stable if the stage is the same, and unpaired if the predecessor is unavailable. Treat deep stages 3 and 4 as a single class throughout. Count unpaired epochs separately. Verify that all three groups reproduce the original target totals.
- Preserve all 25 ordered technician-stage pairs, including self-transitions. Count both correct, corrected by adding EOG, lost by adding EOG and both wrong for every cell. Also report the two confusion matrices by group. There is no attempt to predict transitions prospectively.
- Primary descriptive contrast is the participant mean of (combined accuracy minus EEG accuracy at changes) minus (combined accuracy minus EEG accuracy at stable epochs). Report both constituent effects and paired 95% percentile intervals from 10,000 whole-person draws at seed 819. Require both groups in every person. Check direct indexing against frequency weights. Pooled counts describe epochs and must stay separate from person means.
- Report the pooled EEG and combined error rates at changes and during stable epochs. The stage composition differs across groups. The comparison cannot establish a causal effect, a treatment effect, scoring quality or a clinical use. Intervals condition on these trained models, recordings and ratings. Do not interpret the most extreme transition cells as independent discoveries.

## Attribution

Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, DOI 10.13026/C2X676, ODC Attribution 1.0. The follow-up uses the same participants as the external study. It adds no new people.

## Reproduction

Use the frozen [transfer environment](../scripts/requirements-transfer.txt) with two private directories outside the repository. The preparation commands verify the pinned index and recording digests. Repeating one of these commands checks existing files and requests missing ones. Omit `--nights` for an offline inventory. A partial cache is never sufficient for scoring.

```sh
umask 077
mkdir -p "$P/cassette" "$P/telemetry"
python scripts/sleep_acquire.py cassette "$P/cassette" --nights 153
python scripts/sleep_acquire.py telemetry "$P/telemetry" --nights 44
python scripts/sleep_transitions.py "$P/cassette" "$P/telemetry" > "$P/transitions.json"
```

The first cache contains features extracted by the unchanged Cassette pipeline. The feature digest covers every row in the original order. The second contains the original hospital files named by checksum. The final step requires a separate MNE check on the calibrated signals and annotations and a matching replay of the pooled results for all four models. It only exports group counts, estimates and methodological context. Keep both caches private.

## Review published results in the workspace

Open **Overview → Review sleep results** or use `/app/#research-labs/sleep-review`. Choose one of the two studies, the recording window, the model and a reference stage. The chart shows how the model distributed its predictions for that reference stage. The two tables expose every count and denominator. Accuracy weights epochs equally. Macro F1 weights the five stages equally. At no point does the review infer a participant-level confidence interval from the pooled matrix.

**Queue for review** adds a local run to the active project. **Export review** writes a reproducible file with the selection, matrix, recomputed scores, exclusions, attribution and release identifiers. The file omits project fields, recording identifiers and waveforms. To check it on another computer, load the same release and open the review file there. The reader recreates the result from the installed evidence and checks all fields, including the SHA-256 digest. Editing a value and hashing the edited file again will fail that comparison.

An imported result can receive an assessment in its receiving project. The latest recorded assessment for a file determines the local open count. Review files carry no authenticated reviewer identity, and recording a decision in a second browser does not change the first browser's project. Local decisions do not establish an independent scientific replication.
