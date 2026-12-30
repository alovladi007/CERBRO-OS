# Run and review two passes of a frozen EEG cohort

Use the [session operator](../scripts/eeg_cohort_session.py) after the [two development checks](EEG-DEVELOPMENT-REBUILD.md). It starts two separate processes using the existing [single-cohort scorer](../scripts/eeg_cohort_score.py) and records the outcome of each. A reviewer can later check both outputs, timing logs and the development link without opening recordings. The operator does not train a model, download data, upload results or change the [study plan](EEG-COHORT-REPLAY-PLAN.md).

## Prepare private inputs

Use an approved offline Linux host, the pinned CPU-only CPython 3.12.16 environment, the repository's Python file utilities with `cryptography` installed and Node 20 or later. Keep this exact source revision for review. Use only trusted, authorized local files. All input paths must be absolute and canonical. Keep the directories operator-owned with mode 0700 and the files at 0600 outside Git, shared storage, web roots and synchronization folders. Stop other writers first.

Retain the two independently produced development receipts as separate files. Record their matching SHA-256 in `JOIN_SHA` independently, including the final newline in the hash. Use the digest of your own verified reports. An earlier publication can have a different archive or timing history. The digest detects changes and cannot authenticate who ran the study.

Use the variables from [cohort scoring](EEG-COHORT-REPLAY.md#inputs). Set `CPU` to one available logical processor, `PY` to the pinned interpreter, `PRIVATE` to the private receipt directory and `RUN` to a separate private directory for new journals. Each destination inside `RUN` must be unused. The scripts create their own session directories. Keep shell redirects outside those directories.

## Run one cohort at a time

These Bash commands preserve the first report and verification separately. Each worker has a one-hour default timeout. Set `--timeout` between 1 and 86,400 seconds per worker if the approved host needs a different limit.

```bash
set -euo pipefail
set -C
umask 077
joins=("$PRIVATE/join-first.json" "$PRIVATE/join-second.json")
inputs=("$DEV" "$WORK" "$PRIOR" "$COPY" "${joins[@]}" "$PHYS")
session=(taskset -c "$CPU" "$PY" -I -B scripts/eeg_cohort_session.py)
"${session[@]}" run source "${inputs[@]}" "$RUN/source-01" --join-sha256 "$JOIN_SHA" \
  > "$RUN/source-01-review.json"
```

Run either external command only when the complete corresponding private archive is available. Every cohort needs the source cache for the spatial comparator. Graz requires all 18 original MAT files and Cho requires the 52 verified reductions. External cohorts need not coexist on disk. A missing cohort remains listed as missing.

```bash
"${session[@]}" run graz "${inputs[@]}" "$RUN/graz-01" --external "$GRAZ" --join-sha256 "$JOIN_SHA" \
  > "$RUN/graz-01-review.json"
"${session[@]}" run cho "${inputs[@]}" "$RUN/cho-01" --external "$CHO" --join-sha256 "$JOIN_SHA" \
  > "$RUN/cho-01-review.json"
```

The controller checks the reviewed join digest, exact environment, selected cohort, source fingerprints, private ownership and separation of workspaces. Each child repeats the original development join and validation gates before scoring. The second child uses the original scorer's `--verify` mode. Both must exit successfully, provide unambiguous timing records and reproduce exactly the same JSON bytes. The [workspace inspector](../web/lib/encoder-cohort.mjs) checks the bounded aggregate files locally through Node. Raw recordings, checkpoints and participant data stay outside that process.

## Recover after interruption

A new session writes `plan.json`, then records a launch, log, exit and report for each pass. A stopped process may leave only some files. Only a complete match receives `pair.json`. An error or interrupted command yields no usable summary. Preserve the entire journal, investigate the private diagnostic logs and keep every failed attempt in the operator record. After resolving the cause, use a **new** destination such as `source-02` and a new output filename. The operator never replaces a file or accepts one successful pass from a previous attempt. It cannot exclude uncooperative writers on a shared filesystem.

## Review retained pairs

The following example selects two sessions. Add the Cho directory only when it belongs to the same development run and its checks succeeded. The review command uses the retained receipts. It needs neither the training archive nor any recording. Preserve a separate record of all attempts and reasons for missing inputs.

```bash
"$PY" -I -B scripts/eeg_cohort_session.py review "${joins[@]}" \
  "$RUN/source-01" "$RUN/graz-01" --join-sha256 "$JOIN_SHA" > "$RUN/paired-review.json"
```

The review rejects incomplete sessions, duplicate cohorts, altered logs, ambiguous worker records, unexpected files, links and different development reports. It rechecks the files after reading the results. The `pairs` section records both measured CPU times and their sum, the individual elapsed times and the largest reported single-process memory use. The `studies` section retains each cohort separately. The `missing` list always reflects the selected material. This procedure cannot establish independent operation, authenticate logs, recover historical predictions or demonstrate generalization to a new site.

For the browser, select one original development JSON and each qualifying session's `first.json` in **Research laboratories → Study inventory → Link training to its evaluation**. For the separate [source probability analysis](EEG-PROBABILITY-REVIEW.md), supply the completed source session's `first.json` and `verify.json` as the two source reports. Keep worker logs and session summaries private. Follow the source attribution and release conditions in the [original comparison](EEG-ENCODER-RESULTS.md).

Run `python -I -B tests/test_eeg_cohort_session.py` for generated process controls, interrupted attempts and aggregate parsing. The [released-count audit](EEG-COHORT-AUDIT.md) uses real published summaries. Neither check reruns the private experiment.
