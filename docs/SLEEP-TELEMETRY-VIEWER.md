# Reading Sleep Cassette and Sleep Telemetry locally

Open **Research laboratories → Sleep validation → Inspect a night of sleep**. Select the original public PSG and Hypnogram together, then choose **Verify and open**. The local worker checks both SHA-256 digests against the same night. It ignores filenames. This viewer recognizes 153 Cassette and 44 Telemetry pairs. Sleep Telemetry uses groups of three ten-second EDF records. Cassette records span 30 or 60 seconds. A partial final Telemetry group is counted separately.

Use the timeline or arrow keys on the slider to move by 30 seconds. **Home** and **End** go to the first and last complete epoch. The plot preserves unscored and movement intervals and displays the original stages 3 and 4 separately. The study combines them when evaluating five stages. A rating change includes moves into or out of an unscored interval. To step between windows excluded for amplitude, choose **Signal outside limits**. Both EEG channels and the horizontal eye channel must pass the signal screen. Inspect all three spans even when plotting just one channel. A flat trace has zero measured power. Its displayed log power uses the same lower floor as the analysis.

**Clear recording** stops the dedicated worker and clears the selected files, timeline, signal, summaries and measurements. Closing the view stops the worker. These files are excluded from workspace history, saved projects and team sync. The browser and operating system manage their own temporary memory. The viewer does not predict stages. The [checkpoint exercise](SLEEP-CHECKPOINT-RESULTS.md) and the full [evaluation](SLEEP-TELEMETRY-PLAN.md) have different purposes.

## Whole-recording check

Both passes matched every night in the [frozen comparison](SLEEP-TELEMETRY-VIEWER-PLAN.md), published at `24dec9189cd0156117bb7358f44ec7169cfdcc66`. The browser module addressed ten-second records directly under Node. The existing Python procedure rebuilt 30-second records first. Each implementation hashed calibrated little-endian float64 values in epoch, channel, sample order. A second per-night comparison bound pooled reference labels, retention and all three signal spans. The sets of 44 private sample digests and 44 private epoch-metadata digests agreed exactly.

| Check | Result per pass |
| --- | ---: |
| Nights and study participants | 44 and 22 |
| Complete 30-second windows | 45,446 |
| Unused trailing seconds across all nights | 430 |
| Calibrated EEG values from two channels | 272,676,000 |
| Horizontal EOG values | 136,338,000 |
| Unscored windows | 2,672 |
| Movement windows | 83 |
| Remaining windows outside signal limits | 2,856 |
| Windows retained | 39,835 |
| Retained Wake, Stage 1, Stage 2, Stages 3 + 4, REM | 3,173 / 3,387 / 19,597 / 6,376 / 7,302 |
| Spectral values within tolerance | 4,752 of 4,752 |
| Largest absolute spectral difference | 4.62 × 10⁻¹⁴ |

The spectral comparison uses the first, middle and last retained epochs of each night. The waveform comparison uses every complete epoch, including exclusions. Repeated passes use the same data and host. Do not double these sample counts, add eye movements to an EEG-only total, or count these recordings as a new cohort. The result tests software agreement and says nothing about the validity of the original technician ratings.

The [two identical aggregate outputs](SLEEP-TELEMETRY-VIEWER.json) had SHA-256 `e63e3738ed4d612fa7b1e5258c9fe2ed833e9b77d7dee9a811c719abdbfb65a5`. The two launches took 61.959 and 72.834 seconds with 53.542 and 56.713 CPU seconds. Peak reported resident memory was 210,324 and 210,280 KiB using Linux wait4. The measure is not the sum of simultaneous process memory. The full-reader runs and the separate interactive test use different execution paths.

## Reproduce on an approved local cache

Use the private input layout in [the checkpoint plan](SLEEP-CHECKPOINT-PLAN.md), the pinned encoder environment with NumPy 2.3.5 and SciPy 1.17.0, and Node 24. The Cassette directory supplies only the published checksum index. Use absolute canonical private paths outside the checkout and separate private directories. Use a trusted local machine with no external network access. The two Python commands use one Node process per night. Keep intermediate files private.

```sh
set -euC
umask 077
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
python -I -B scripts/verify_telemetry_viewer.py "$CASSETTE" "$TELEMETRY" > "$PRIVATE/reader-1.json"
python -I -B scripts/verify_telemetry_viewer.py "$CASSETTE" "$TELEMETRY" > "$PRIVATE/reader-2.json"
cmp "$PRIVATE/reader-1.json" "$PRIVATE/reader-2.json"
cmp "$PRIVATE/reader-1.json" docs/SLEEP-TELEMETRY-VIEWER.json
```

Exact report bytes include interpreter versions. The opt-in Playwright command below also needs a Chromium installation. It closes its loopback server and switches the browser offline before file selection. It checks one pair at two viewport sizes and rejection of an incorrectly paired hypnogram. No recording is bundled with the site.

```sh
python -I -B scripts/check-telemetry-browser.py "$CASSETTE" "$TELEMETRY"
```

Uses information from Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/).
