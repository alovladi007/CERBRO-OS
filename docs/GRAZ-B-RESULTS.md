# Calibration across five motor imagery sessions

[Comparison plan](GRAZ-B-PROTOCOL.md) · [Source description](https://www.bbci.de/competition/iv/desc_2b.pdf)
· [Input checksums](../scripts/graz-2b.lock.json)

Open **Research laboratories → Explore calibration** at
`/app/#research-labs/graz-b`. The new study uses BNCI 004-2014 (Graz 2b).
The earlier transfer study uses BNCI 001-2014 (Graz 2a). Do not combine
their participant counts to estimate a unique population.

## Findings

Nine personal models trained on the first two sessions averaged 69.85%
balanced accuracy on sessions 4 and 5. Adding session 3 raised the mean
to 71.89%, a change of +2.04 percentage points. Seven participants improved
and two declined. The paired 95% bootstrap interval runs from −0.08 to
+4.67 points, so the direction remains uncertain. Leaving out one person
at a time gave mean changes from +0.94 to +2.65 points. Those ranges
answer different questions. The bootstrap samples nine people with
replacement while the omission analysis retains eight distinct people.

| Training | Retained trials | Session 4 | Session 5 | Both | Before cue, both |
| --- | ---: | ---: | ---: | ---: | ---: |
| Screening only | 1,844 | 69.13% | 70.73% | 69.85% | 48.58% |
| Add first 20 per person | 2,024 | 70.85% | 71.70% | 71.22% | 48.86% |
| Add first 40 | 2,204 | 71.47% | 70.87% | 71.11% | 49.96% |
| Add first 80 | 2,564 | 71.18% | 72.89% | 71.97% | 49.98% |
| Add all of session 3 | 3,026 | 71.38% | 72.54% | 71.89% | 49.21% |
| Session 3 alone | 1,182 | 71.71% | 71.75% | 71.70% | 49.30% |

Session 3 adds 102 correct left cues and loses 42, while adding 68 correct
right cues and losing 84. These counts pool trials. The headline change
gives each person and each side equal weight. The 80-trial result cannot
establish an optimal training budget. Time, feedback, training size and
equipment settings vary together. Visual cues or movement could account
for part of the signal. Only the instructed side was evaluated.

## Coverage and independent checks

All 18 files (477,981,271 bytes) contained 45 sessions with 70,942,680
EEG channel values across three channels, excluding eye channels. The
actual labels total 6,520, including some sessions with nonstandard
counts. The study excluded 1,253 flagged trials. No additional paired
windows were incomplete or nonfinite. The 5,267 retained trials supplied
15,801,000 EEG values across two 500-sample windows and three channels.
Sessions 4 and 5 contributed 1,125 and 1,116 test trials. Four frequency
settings, two windows, six training plans and nine people yield 432 fits.
All ridge decisions were checked with augmented least squares. A second
pass read all original files again, recomputed 10,534 windows with SciPy
periodograms and checked primary aggregate counts and scores from 4,482
predictions. This is computational verification on the same observations.

## Restart and reproduce

Use Python 3.12 and the [pinned packages](../scripts/requirements-transfer.txt).
The raw data and checkpoints must stay in a trusted private folder outside
the checkout. The downloader accepts only the pinned files from TU Graz.
The checksums record the bytes observed during this analysis. They are
not publisher signatures. Checkpoints contain trial-level data and are
not suitable for public distribution.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
P="$HOME/cerebro-graz-b"
python scripts/graz_b_input.py "$P" --fetch --limit 2
python scripts/graz_b_input.py "$P" --status
# Repeat this command after interruption. Already verified features are reused.
python scripts/graz_b_input.py "$P" --fetch
python scripts/graz_b.py "$P" > "$P/report.json"
python scripts/verify_graz_b.py "$P" "$P/report.json"
node scripts/check-graz-b.mjs "$P/report.json"
python tests/test_graz_b.py
```

The status command checks local feature integrity only. The verification
command requires and rechecks all original files. For an offline run place
all 18 originals in the private folder and omit `--fetch`. A changed
method, corrupted checkpoint or incorrect input stops the corresponding
operation. Use a fresh private folder to rebuild. Keep that folder on
persistent storage to survive machine replacement. No task restarts a chat.

Credit R. Leeb, C. Brunner, G. R. Müller-Putz, A. Schlögl and G. Pfurtscheller,
Graz University of Technology, [BCI Competition IV dataset 2b](https://bnci-horizon-2020.eu/database/data-sets).
The source is listed under [CC BY-ND 4.0](https://creativecommons.org/licenses/by-nd/4.0/).
Only original code and aggregate study findings are published here.

## Published summary

The app and read-only endpoint `/api/v1/eeg/graz-b` carry a compact
summary. The summary includes all six post-cue training plans for each of
six comparisons and the primary paired error counts. Pre-cue controls
cover all plans for the primary comparison and the two principal plans
for each secondary comparison. Blank CSV cells and null JSON entries
indicate omitted controls. The offline analysis returns all 144 combinations,
including separate sessions within individual bands. The comparison
command checks the published subset, including rounding to two decimals
for percentages and five decimals for interval fractions. No participant
records are required for that comparison.
