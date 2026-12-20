# Which motor imagery predictions changed?

This exploratory analysis follows the [original study](MOTOR-IMAGERY-PROTOCOL.md)
and [transition analysis](MOTOR-IMAGERY-CONTROLS.md). It uses the same
participants and instructions. It leaves the original primary outcome and
its inference unchanged.

## What the published transitions identify

A simple rule predicts the opposite of the preceding instruction. It is
correct on switches and wrong on repeats by definition. This rule has no fitted
parameters. The fitted cue-history decoder also uses the ordinal position of
the current cue and can make a prediction at the start of a run.

Of 1,918 retained test cues, 1,791 had a preceding instruction. Of those,
1,366 were switches and 425 were repeats. The other 127 cues have no preceding
instruction and are excluded here. A rejected signal window does not erase
the previous instruction. The published counts of correct EEG predictions
by transition therefore identify the following joint outcomes exactly.

| Rule compared with | Both right | EEG only right | Rule only right | Both wrong | Pooled EEG accuracy |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pre-cue EEG | 773 | 187 | 593 | 238 | 53.60% |
| Post-cue EEG | 786 | 235 | 580 | 190 | 57.01% |

The rule correctly classifies 76.27% of these 1,791 cues. Post-cue EEG
corrects 235 mistakes on repeats but loses 580 correct classifications on
switches. The corresponding net change is −345. This is a descriptive check
of the cue schedule. It cannot establish voluntary control. The comparison
pools trials, so it uses different weights from the original participant-mean
balanced accuracy. No independent-trial significance test is appropriate.

## What needs a replay

Take the first method as baseline. A correction means the first method was
wrong and the second right. A loss means the reverse. The marginal confusion
tables by instructed side alone allow the following ranges.

| Baseline → comparison | Trials | Corrections | Losses | Net correct |
| --- | ---: | ---: | ---: | ---: |
| Pre-cue → post-cue EEG | 1,918 | 69–879 | 7–817 | +62 |
| Fitted cue history → post-cue EEG | 1,918 | 0–493 | 324–817 | −324 |
| General → personal EEG on run 12 | 641 | 36–281 | 15–260 | +21 |

These are [bounds from side-specific counts](EEG-SENSITIVITY.md). Other
information can narrow them. For example the repeat, switch and initial cue
strata separately require at least 0, 193 and 32 trials where both EEG
windows are correct. Together these imply at least 225 such trials, three
more than the minimum from hand-specific counts alone. The local worker
checks both constraints.

## Local replication

In **Research laboratories → Left or right fist?**, choose the 327 recordings
for runs 04, 08 and 12 and the pinned release index. The worker
verifies the digests, screens the data and compares predictions on each
individual trial in memory. Both original and personal models predict the
same run 12 rows. The personal fit uses only runs 04 and 08. Before returning
counts the worker requires all five original confusion matrices, participant
summaries, spectral results, screening and transition counts to match.
It returns aggregate counts by model pair and instructed hand only. These
checks detect drift. Matching margins alone cannot authenticate joint counts.

For a second calculation use the local analysis dependencies in
[requirements-transfer.txt](../scripts/requirements-transfer.txt) with a
private directory outside the source tree. Keep the browser export there.
The Python reader supports the original EDFs and the verified lossless
[packed recording format](EVIDENCE-AUDIT.md).

```sh
umask 077
OPENBLAS_NUM_THREADS=1 python scripts/imagery_overlap.py "$P/phys" \
  --compare "$P/CERBRO-Imagery-Pairs.json" > "$P/checked-pairs.json"
```

Omit `--compare` to produce an independent aggregate without a browser export.
The script uses the frozen Python feature extractor and solves ridge with
augmented least squares. It counts correctness combinations by vectorized
histograms. It requires agreement with the published model summaries and,
when supplied, the entire browser pair export. Neither implementation emits
participant rows, individual predictions, filenames, weights or waveforms.

The cross-language tests compare independently computed results on three
generated cohorts with 20, 23 and 43 test groups. The source EDFs were
unavailable for this implementation check. The table for the fixed switch
rule is derived directly from the released counts. No measured overlaps
for the three fitted comparisons are asserted here.

```sh
node --test tests/motor-imagery.test.mjs tests/imagery-overlap.test.mjs
python -m unittest discover -s tests -p 'test_imagery_overlap.py'
```

Uses information from Schalk G (2009), [EEG Motor Movement/Imagery Dataset
1.0.0, PhysioNet](https://doi.org/10.13026/C28G6P), under
[ODC Attribution 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/).


## Release folder selection

The folder picker is optional on supporting browsers. Selecting a directory
enumerates names on the device and passes only the required filenames to the
study worker. Select a single release with its original SHA256SUMS.txt. The
resting study selects 218 EDFs for runs 01 and 02. The imagery study selects
327 recordings for runs 04, 08 and 12. Unrelated runs are ignored in folder
mode. Repeated relevant filenames and partial sets are rejected. The
individual file chooser remains available for prepared flat directories.

For imagery only, a local .edf.z recording in the format described in the
[offline audit](EVIDENCE-AUDIT.md) can substitute for a missing original.
A browser with DecompressionStream expands the zlib-compressed differences
in memory. Both compressed and restored sizes are limited to 5,000,000 bytes
per file, and the reconstructed EDF must match the original file digest.
An original always takes priority over a packed alternative. An invalid
original stops the analysis. No unpacked files are written. Clearing the
selection invalidates the current result and releases the selected files.

Tests exercise a Python-produced wraparound example, 75,000 generated
words, truncated data, expansion limits, duplicate names and clearing the
selection. Run `node --test tests/eeg-release-files.test.mjs`.
