# Signed voltage changes in a head phantom

**The rule found each of the eight primary transitions at the right sample and produced 816 extra detections.** On the unmodified 30-second Walking recording, it produced 206 detections across four channels. No injected step scenario had both correct edges without extras. These observations rule out treating this detector alone as a reliable way to identify a hardware fault.

## What changed

The [earlier experiment](PHANTOM-SHIFT-RESULTS.md) compared five-second means with a startup reference. That rule flagged all five unchanged windows and failed to isolate the injected channel in 12 altered windows. The [December 30 plan](https://github.com/alovladi007/CERBRO-OS/blob/b8687a0b433cc18da0df96bf6e89822f8980d874/docs/PHANTOM-STEPS-PLAN.md) instead compares adjacent 250 ms means at every eligible boundary. A detection is a time, sign and channel. The five earlier flags count windows, so a direct ratio to the new detection counts would be misleading.

The measured inputs were the same three 30-second head-phantom excerpts at 512 Hz. Brain supplied the linear fit. The maximum absolute voltage change in Eyes set each threshold. Every digital intervention used a fresh copy of Walking. A match required the correct channel and sign within 64 samples (125 ms), with no reuse. The primary test added 100 µV from 10 to 25 seconds on each channel in turn.

## All 96 step scenarios

Each magnitude used both signs, four channels and three distinct timing patterns. The primary four copies are already in the 100 µV row.

| Magnitude | Edges matched | Missed | Largest matched error in samples | Copies with both edges | Extra detections |
| --- | ---: | ---: | ---: | ---: | ---: |
| 10 µV | 39 of 48 | 9 | 64 | 16 of 24 | 4,913 |
| 25 µV | 47 of 48 | 1 | 63 | 23 of 24 | 4,909 |
| 50 µV | 48 of 48 | 0 | 25 | 24 of 24 | 4,908 |
| 100 µV | 48 of 48 | 0 | 0 | 24 of 24 | 4,908 |
| Total | 182 of 192 | 10 | 64 | 87 of 96 | 19,638 |

Many apparent matches are possible when detections are this frequent. A hit count alone does not measure specificity. The unmodified counts for A1 through A4 were 13, 61, 72 and 60. Each primary change affected only one channel, so untouched channels accounted for 618 of 816 extra detections (3 × 206). All 18 digital swap, delay, flatline and gain comparisons left at least two channels untouched. That alone guarantees detections in every copy. These totals cannot isolate a response to the added change. A constant shift from the first sample left the detections unchanged. The comparison has no independent hardware exposures and cannot estimate a false alarm rate for a deployed device.

## Reproduce the result

The [Python operator](../scripts/phantom_steps.py) verifies the original kit and the full preceding report before running the follow-up. It checks the changes by cumulative sums and direct convolution, and verifies matches by a separate scan of eligible pairs. Two isolated Linux runs using CPython 3.12.16 and NumPy 2.3.5 produced the same [aggregate](PHANTOM-STEPS-RESULTS.json), SHA-256 `f28b6cc66c893b9a592aa7705edc78a39215812f74a05c33efc1e41136cd05ed`. Both also reproduced the original shift report byte for byte.

Set `PHANTOM_SHIFT_KIT` to the original replay ZIP and `PHANTOM_NPZ` to its Walking member. Keep both in private storage outside Git. The [independent browser implementation](../web/lib/phantom-steps.mjs) uses rolling differences and the published calibration limits. It rechecks the original Walking hash and computes the step results locally, without refitting Brain or loading Eyes.

```bash
set -euo pipefail
python -I -B scripts/phantom_steps.py "$PHANTOM_SHIFT_KIT" | cmp - docs/PHANTOM-STEPS-RESULTS.json
python -I -B tests/test_phantom_steps.py
PHANTOM_NPZ="$PHANTOM_NPZ" node --test tests/phantom-steps.test.mjs
PHANTOM_NPZ="$PHANTOM_NPZ" python -B tests/phantom-shift-browser.py
```

In the workspace open **Engineering → Phantom transfer** at `#phantom-shift`. Change the magnitude, inspect the controls, export the report, or select the original Walking file for local verification. On December 30, the independent JavaScript replay matched the observed, primary, amplitude and specificity summaries. Chromium reproduced the step check at widths of 1,440 and 390 pixels.

Source credit goes to Downey RJ and Ferris DP, [OpenNeuro ds004784 v1.0.4](https://doi.org/10.18112/openneuro.ds004784.v1.0.4), CC0, and [Sensors 2023, 23, 8214](https://doi.org/10.3390/s23198214). This is an exploratory engineering study. The program changes recorded signals digitally. No physical faults were introduced.
