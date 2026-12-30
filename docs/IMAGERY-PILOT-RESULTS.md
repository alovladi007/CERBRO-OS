# Reproducing the eight-person motor imagery pilot

A [subsequent provenance check](EEG-CACHE-RECOVERY.md) matched all 24 archive recordings to the publisher’s checksum list. The original replay below used only the archive.

The original post-cue EEG score reproduced exactly at **58.89% pooled balanced accuracy**. The model predicted a right cue in 82 of 90 held-out trials. It classified all 45 right instructions correctly but only 8 of the 45 left instructions. On these same trials, pre-cue EEG scored **62.22%** and prior instructions plus trial order scored **72.22%**. Neither comparison supports a specific advantage for post-cue EEG in this pilot.

## What was held out

The [replay plan](https://github.com/alovladi007/CERBRO-OS/blob/9407208aa2efa8077680a45d73517c0bdf534f66/docs/IMAGERY-PILOT-PLAN.md) records the known archived result and fixes the new controls before scoring. The only input was a saved pilot archive containing 24 EDF+ recordings. Each of eight people contributed runs 04, 08 and 12. All three runs from each person stayed together. Six people supplied the 270 training trials. The other two people supplied the 90 test trials. All 360 post-cue trials had eligible preceding rest, so matching did not remove any trial or person.

Each cell below counts trials. T1 is a left fist instruction and T2 is a right fist instruction for these three runs. Balanced accuracy averages the two recalls after pooling the held-out trials. Both sides had 45 trials here, so the value also equals the overall fraction correct.

| Input | Left → left | Left → right | Right → left | Right → right | Left recall | Right recall | Balanced accuracy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| EEG from +0.5 to +3 seconds | 8 | 37 | 0 | 45 | 17.78% | 100.00% | 58.89% |
| EEG from −3 to −0.5 seconds | 21 | 24 | 10 | 35 | 46.67% | 77.78% | 62.22% |
| Previous instruction and trial position | 31 | 14 | 11 | 34 | 68.89% | 75.56% | 72.22% |

Switching from pre-cue to post-cue EEG corrected 12 errors and lost 15 correct decisions, a change of **−3.33 percentage points**. Switching from the sequence control to post-cue EEG corrected 13 and lost 25, a change of **−13.33 points**. The sequence control used the prior instructed side and the current cue's ordinal within the run. The prior side resets at the start of each run. The model has access to earlier instructions that may be unavailable in another setting.

## What this comparison establishes

The historical code was inspected as text and never executed. An [independent operator](../scripts/imagery_pilot.py) recreated its six log-power features and training procedure. Each 400-sample window uses C3, Cz and C4, without a new spatial filter or amplitude exclusion. Four overlapping 160-sample segments supply the average power density. The six features are the natural logs of the summed densities for 8–12 Hz and 13–29 Hz, with 10⁻¹² added before taking logs. Each comparison standardizes its own training data and fits an L2 logistic model. No test samples enter scaling or fitting.

The [327-file study](MOTOR-IMAGERY-RESULTS.md) includes these recordings in its source inventory. It screens participants and trials, uses local spatial contrasts and different windows, fits ridge models and averages balanced accuracy across 43 held-out people. Its scores, uncertainty intervals and design remain separate. The pilot contributes no additional participants to the broader research program.

The archive is evidence of a historical run. Reproducing it does not validate a new cohort. Just two people contributed test data, with repeated trials per person. No population interval or significance test was calculated. The labels describe visual instructions. These recordings cannot isolate intended movement from earlier cues, visual responses, eye movements or muscle activity. The pre-cue comparison is retrospective and the sequence model illustrates a possible confound. Neither establishes prospective forecasting or clinical performance.

## Integrity and independent numerical checks

- The [archive reader](../scripts/imagery_pilot_source.py) verified the 34,289,026-byte ZIP against the [frozen plan](IMAGERY-PILOT-PLAN.md). It checked all 29 member names and types, the five supporting files, the internal checksum manifest and 24 distinct recording digests totaling 61,706,304 uncompressed EDF bytes. This binds the replay to the saved archive. There was no independent download or comparison with a publisher-hosted checksum list.
- The direct reader verified continuous EDF+ clocks, 64 distinct EEG channel labels, the presence of C3, Cz and C4, sampling at 160 Hz and calibration. MNE independently read the same channels. The two readers agreed on **1,425,600 selected channel samples** within 10⁻⁹ microvolts and **720 annotations** within 10⁻⁹ seconds with matching labels. Rest and task labels both count toward the annotation total.
- SciPy Welch estimates and a separate direct sine and cosine projection agreed within 10⁻¹⁰ on **4,320 feature values** from 720 pre- and post-cue windows. All held-out spectral decisions matched between implementations. The classifiers use the same scikit-learn solver in both paths.
- Two fresh processes produced the same [3,277-byte aggregate](IMAGERY-PILOT-RESULTS.json), SHA-256 `81addc10d6d9568f5819df5845bc78b984b871262d323f0dfa9218be175f9039` including its final newline. The report contains no traces, trial rows, individual summaries, fitted parameters or identifiers.

## Offline reproduction

The reference environment used Linux CPython 3.12.16 and the [transfer dependency pins](../scripts/requirements-transfer.txt). The [nine tests](../tests/test_imagery_pilot.py) use generated controls and the public report. They cover malformed archives and recording data, clocks, frequency boundaries, paired trial selection, participant separation, prediction agreement and the archived reference check.

```sh
python -I -B tests/test_imagery_pilot.py
```

An authorized operator with the exact ZIP can repeat the following in the pinned environment. Set `PRIVATE` to a canonical absolute path to an owned, writable mode-0700 directory outside the checkout. Store the ZIP there as an owned regular file with a single link and mode 0600. Keep output and working files there. The reader creates one temporary recording at a time beside the ZIP and removes it after the independent read. Check that private directory for leftover files after any interruption. Keep all inputs and diagnostics out of Git and web assets.

```sh
set -euC
umask 077
: "${PRIVATE:?set the private pilot directory}"
work=$(mktemp -d "$PRIVATE/replay.XXXXXXXX")
for run in 1 2
do
  HOME="$work" TMPDIR="$work" python -I -B scripts/imagery_pilot.py \
    "$PRIVATE/Cerebro-Motor-Imagery.zip" > "$work/report-$run.json" 2> "$work/log-$run.txt"
done
cmp "$work/report-1.json" "$work/report-2.json"
cmp "$work/report-1.json" docs/IMAGERY-PILOT-RESULTS.json
```

Uses information from [Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet](https://doi.org/10.13026/C28G6P) under the [Open Data Commons Attribution License 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/). The data were collected with [BCI2000, Schalk et al. (2004)](https://pubmed.ncbi.nlm.nih.gov/15188875/) and distributed by [PhysioNet, Goldberger et al. (2000)](https://doi.org/10.1161/01.CIR.101.23.e215). No endorsement is implied.
