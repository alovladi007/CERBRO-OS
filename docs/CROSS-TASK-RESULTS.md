# Movement and imagery in the same people

Open **Research laboratories → Compare motor tasks** at
`/app/#research-labs/cross-task`. Change the instruction pair and the
test mode. The first panel compares two training groups made up of the
same people performing different tasks. The second panel tests how much
the instruction sequence influences accuracy. The last comparison shows
exactly which answers change on the same trials.

## Full rerun on the merged code, December 24, 2026

The whole study was repeated in a new environment from raw data. All 1,526 recordings were downloaded
again from the public PhysioNet mirror, checked against the pinned checksums and reduced from
scratch, using commit `ff1de84` with empty source and report folders. Every report in the `motor`,
`position`, `position-refits` and `refits` groups matched the published aggregate within 1e-12,
including the training refits.

This shows the published numbers do not depend on the original machine or its files. It uses the same
code and the same people, so it is not [independent validation](INDEPENDENT-VALIDATION.md). It ran on
Python 3.13, not the reference 3.12, with the pinned scientific packages.

## Findings

For left versus right fist imagery, a spatial EEG model trained on movement
scored 58.37% versus 59.00% when trained on imagery. For both fists versus
both feet imagery, the corresponding scores were 58.34% and 62.88%. In all
four comparisons, allowing the training sample to vary gave an interval
that included zero. These data do not establish equivalence between modes.

| Test instructions | Test people | Trials | Same mode | Other mode | Change in points | 95% test only | 95% with refits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Left / right movement | 43 | 1,920 | 61.22% | 59.36% | −1.86 | −3.77 to +0.12 | −5.01 to +1.41 |
| Left / right imagery | 43 | 1,918 | 59.00% | 58.37% | −0.63 | −3.24 to +1.92 | −3.07 to +3.25 |
| Fists / feet movement | 41 | 1,823 | 64.13% | 62.24% | −1.89 | −5.17 to +1.40 | −5.74 to +2.67 |
| Fists / feet imagery | 41 | 1,833 | 62.88% | 58.34% | −4.54 | −7.13 to −1.95 | −6.95 to +0.88 |

Each entry averages the two class recalls within each person before
averaging people. Differences use unrounded values. Both modes use
60 training people for each task pair. Participant sets overlap across rows.
The conditional interval uses 10,000 participant draws. The last column
uses 1,000 paired training draws per task, fitting both modes again for
each draw and independently resampling the test participants. The
[refit plan](CROSS-TASK-STABILITY.md) followed the initial unilateral results.
These are exploratory comparisons without multiple-testing adjustment.

### Why cue history matters

On 1,791 non-first unilateral imagery trials, the history model trained
on movement predicted the next cue correctly 76.27% of the time. It
correctly predicted switches and missed repeats. Equally weighting repeat
and switch recalls and both instruction classes lowered its score to 50%.
Post-cue spatial EEG went from 58.46% to 58.48% under the same reweighting.
For bilateral imagery, the corresponding history scores were 75.22% and
50%, and spatial EEG scored 58.09% and 57.67%.

These are pooled rates on non-first cues. They use a different denominator
from the table. The interactive slider changes the weights of observed
conditional recalls. It does not simulate a person's behavior under a
new sequence. Target location, visual processing, muscle and eye activity
can all influence the results. Cue decoding does not verify intention,
task compliance or voluntary device control.

## Coverage and checks

The [original plan](CROSS-TASK-PROTOCOL.md) preceded scoring. Every
recording matched the pinned release checksum. The 1,526 EDFs contain
3,613,708,800 bytes and 1,780,056,064 EEG channel samples, excluding
annotation channels. Of those recordings, 218 are inventory-only baselines
and 1,308 are task recordings. The 981 additional motor recordings complement
the existing 327 unilateral imagery runs. No new people are implied.

| Task | Invalid runs | Cues in valid runs | Timing | Amplitude | Ineligible trials | Unpaired trials | Train | Test |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Left / right movement | 9 | 4,777 | 5 | 88 | 0 | 78 | 2,686 | 1,920 |
| Left / right imagery | 9 | 4,768 | 3 | 99 | 56 | 0 | 2,692 | 1,918 |
| Fists / feet movement | 9 | 4,759 | 3 | 110 | 69 | 76 | 2,678 | 1,823 |
| Fists / feet imagery | 9 | 4,770 | 3 | 91 | 62 | 89 | 2,692 | 1,833 |

The primary replay matched the five original unilateral imagery confusion
matrices and person-mean scores. Across 7,494 held-out trials, two training
modes and five models, a second numerical implementation using Cholesky
whitening and augmented SVD least squares matched 74,940 decisions.
Both solvers use the same inputs. This is a numerical cross-check within
one study. It is separate from the neural encoder training audit.

## Reproduction

Use Python 3.12 and [the pinned scientific stack](../scripts/requirements-transfer.txt).
Choose private storage outside the checkout. The first command streams
the public release and retains only private numeric reductions. To work
offline from a complete flat release directory, append `--local "$EDF"`.
Use a new cache for a fresh independent run. Only process trusted local
reductions. Their internal hashes detect accidental changes and cannot
authenticate an untrusted file.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
P="$HOME/cerebro-motor-study"
mkdir -p "$P"
python3 scripts/motor_release.py "$P/cache"
python3 scripts/cross_task.py "$P/cache" > "$P/study.json"
python3 scripts/cross_task_stability.py "$P/cache" unilateral > "$P/unilateral.json"
python3 scripts/cross_task_stability.py "$P/cache" bilateral > "$P/bilateral.json"
python3 tests/test_cross_task.py
node --test tests/cross-task.test.mjs
python3 tests/cross-task-browser.py
```

The browser test uses Playwright with Chromium. Set `CHROMIUM_BIN` to
an installed binary if needed. The read-only server endpoint
`/api/v1/eeg/cross-task` serves the same combined report with an
X-Content-SHA256 header. Under **Methods and reproducibility**,
compare any of the three JSON outputs with the reviewed aggregate, or
export the combined study for offline review. The comparison is local
and checks numeric fields to an absolute tolerance of 1e−12. Keep the
cache private. It contains individual feature values and cue labels.

Uses information from [Schalk G (2009), PhysioNet EEG Motor
Movement/Imagery Dataset v1.0.0](https://doi.org/10.13026/C28G6P),
RRID SCR_007345, [ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/).
Credit Schalk et al. (2004), BCI2000, and Pollard et al. (2026), PhysioNet.

## Post hoc instruction mix analysis

The bilateral imagery shift hides changes in opposite directions. For
both fists, switching the training mode to movement corrected 68 decisions
and lost 206, a change of −138/921 or −14.98 points in pooled recall.
For both feet, the corresponding counts were 127 and 74, a change of
+53/912 or +5.81 points. The pooled difference changes sign at a 27.95%
share of fist cues if both conditional recalls stay fixed.

The instruction slider computes the weighted mean of the two observed
recall changes. It uses all retained trials, including first cues. This
post hoc sensitivity analysis cannot predict how changing the experiment
would affect individual behavior. Its estimand differs from both the
person-balanced primary analysis and the non-first transition analysis.

## Recovery after interrupted acquisition

The optional resume command accepts a partial flat directory of original EDFs.
For a missing recording only, it tries the exact public PhysioNet S3 object
and falls back to the pinned publisher path. A local file that disagrees with
the release is never replaced. Each completed numeric reduction is installed
only after verification, using an atomic hard link on the same filesystem.
A failed request leaves a gap that can be filled by the next run. The
command does not change source recordings, publish data or fit a model.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python3 scripts/motor_resume.py "$P/cache" --originals "$EDF" --workers 4
python3 scripts/motor_resume.py "$P/cache" --offline
python3 tests/test_motor_resume.py
```

Omit `--originals` to start from public files alone. The second command
rechecks all cached reductions with network access disabled by the script.
It does not re-fetch or independently authenticate raw recordings. Use
a separate fresh cache for that purpose. Keep the cache outside the
repository in a private local directory. The resume command uses POSIX
directory locking. Run only one writer and do not mix it with the original
staging command on the same cache.

### Work in bounded batches

Run `python scripts/motor_resume.py "$P/cache" --status` to verify installed
reductions without starting downloads. A partial cache returns valid JSON
with `complete: false`. Use `--limit 20 --workers 2` to process at most 20
gaps, then repeat. The release index also installs atomically. Both the
standard and packed unilateral imagery inputs are accepted from the same
private folder. For a local imagery-only pass use the command below.

```sh
python scripts/motor_resume.py "$P/cache" --originals "$EDF" --offline --imagery-only --workers 1
```

The imagery gap count is separate from the full release count. A complete
imagery subset does not establish full coverage. A damaged local file
fails verification, even if a second copy or a network source is available.

## History-balanced training

In **Compare motor tasks**, select **Left versus right fist** and **Imagery**.
In the training comparison, change the test run to see fits trained on
the other two runs. Use the cue history selector to inspect the two
instruction recalls, corrections and losses. The training comparison
has its own JSON export. The original study export and API stay unchanged.

The [frozen extension](HISTORY-BALANCE-PROTOCOL.md) asked whether balancing
transition frequencies during training helps a model that only sees EEG at
prediction time. The 327 original imagery files were reconstructed and
verified against the release checksums. The original five models matched
their published scores and confusion counts before the new fits.

| Imagery test runs | Training runs | Test trials | Ordinary | Balanced | Change in points | Paired 95% interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| All | 4, 8, 12 | 1,918 | 59.00% | 58.47% | −0.53 | −1.96 to +0.99 |
| 4 | 8, 12 | 637 | 56.60% | 55.80% | −0.80 | −3.44 to +1.61 |
| 8 | 4, 12 | 640 | 60.03% | 58.50% | −1.53 | −5.18 to +2.19 |
| 12 | 4, 8 | 641 | 58.76% | 59.93% | +1.18 | −1.60 to +3.91 |

Training used 60 people. Of the 43 test participants, 14 scored higher,
24 lower and 5 tied in the all-run comparison. Balanced fitting corrected
96 decisions and lost 107. Averaging pooled recall equally across the four
non-first transition and instruction cells gave 57.53% for ordinary fitting
and 57.20% for balanced fitting. This is a separate measure from the table.
The training set contained 180 first cues, 631 repeats and 1,881 switches.
The dispersion of the new weights reduced effective trial count from
2,692 to about 2,059. It does not measure independent sample size.

The direction varied by run and every interval included zero. This study
provides no clear evidence that balancing improved left/right imagery
decoding. Intervals resample the same held-out people in pairs, conditional
on fixed training. Run estimates reuse participants and the smaller fits
also use fewer trials. The holdout had been examined in earlier work.


### Four-task replay

After all 1,526 reductions passed the pinned checks, the main report
matched the reviewed aggregate at 10⁻¹² absolute tolerance. The extended
training comparison then ran the same analysis for both task pairs and
both modes. It includes 16 comparisons, four with all runs and twelve
with a run omitted from training and used alone for testing.

| Test task | Held-out trials | Ordinary | Balanced | Paired 95% interval for change, points |
| --- | ---: | ---: | ---: | ---: |
| Left or right movement | 1,920 | 61.22% | 61.11% | −1.36 to +1.10 |
| Left or right imagery | 1,918 | 59.00% | 58.47% | −1.96 to +0.99 |
| Fists or feet movement | 1,823 | 64.13% | 64.24% | −1.44 to +1.64 |
| Fists or feet imagery | 1,833 | 62.88% | 62.21% | −1.89 to +0.52 |

All 16 intervals included zero. Rebalancing the history of training cues
gave no consistent improvement on these 7,494 held-out trials. The single-run
checks reuse those trials. The balanced model uses EEG only at prediction
time. This is distinct from reweighting observed test recalls in the slider.

Use `python scripts/history_balance.py "$P/cache" --full` to reproduce
the complete published training comparison. The imagery-only version
returns just one arm. Use the [restart command](EEG-RESTART.md) to verify
the entire aggregate and continue from saved work.

### Offline reproduction

Use the same environment and private storage as above. The imagery-only
command accepts the public EDFs or the existing private packed copies.
Run with a fresh directory to repeat the reduction from source.

```sh
python3 scripts/motor_resume.py "$P/imagery" --originals "$EDF" --offline --imagery-only --workers 1
python3 scripts/history_balance.py "$P/imagery" > "$P/history.json"
python3 tests/test_history_balance.py
node --test tests/history-balance.test.mjs
```

The solver compares unit weights to the original unweighted classifier
and checks each weighted decision by Cholesky whitening and augmented
least squares. Use **Methods and reproducibility** to compare aggregate
JSON locally. Only the public EEGMMIDB release credited above was used.

## Combine work from interrupted sessions

When several **trusted** private folders each contain a subset of the same
release, collect them into a separate private destination. Each source
needs its pinned release index. Stop writers on those folders first.

```sh
umask 077
python scripts/motor_collect.py "$P/recovered" "$P/first" "$P/second"
python scripts/motor_resume.py "$P/recovered" --status --imagery-only
python scripts/motor_resume.py "$P/recovered" --workers 4 --limit 100
```

The first two commands stay offline. Collection verifies the release,
source hashes, method identity and contents of each reduction. Overlapping
copies must agree after decompression. The collector does not overwrite
a destination record. Each new record is independently copied, rechecked
and atomically installed. Repeat collection after an interruption. Existing
destination entries count toward the total, and repeatedCopies counts
extra instances including those already present at the destination.
A conflict stops collection and leaves earlier verified progress intact.

The last command requests at most 100 missing recordings. Repeat until
the full release status reports complete before starting the paired
analysis. A private folder on temporary storage may vanish during a
workspace restart. Keep recovered inputs and caches off the public Git
branch, on persistent storage. The reviewed aggregate report is already
available in the app even if a new private replay is incomplete.

The [matched PCA comparison](COVARIANCE-PCA-RESULTS.md) uses the same unilateral imagery holdout and 12 features in both classifiers.

The [paired history transfer analysis](HISTORY-TRANSFER-RESULTS.md) compares
both training strategies across movement and imagery. It also estimates how
the conclusions change when the models are refitted on resampled people.

The [run-position grid](RUN-TRANSFER-RESULTS.md) tests all nine combinations
of omitted training run and opposite-mode test run for each direction.
Both strategies use two training runs per person throughout.
