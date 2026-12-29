# Head-phantom transfer and fault controls, protocol 1

## Question and evidence boundary

Can a five-second startup offset estimate reduce cross-condition residuals without concealing controlled changes? Can a fixed comparison against candidate signal shapes identify a swap, delay, gain change or constant channel on top of real Walking measurements?

Use the existing private replay kit derived from Downey RJ and Ferris DP, [OpenNeuro ds004784 v1.0.4](https://doi.org/10.18112/openneuro.ds004784.v1.0.4), CC0. See [Sensors 2023, 23, 8214](https://doi.org/10.3390/s23198214). The published replay is already known to exceed its raw limits at every Walking sample. Walking is reserved for the new comparisons but is neither blinded nor an independent hardware session. All conditions share a programmed source waveform. This study has no patient, device identity, external reference instrument, firmware record, approved tolerance or safety endpoint.

## Fixed data and calibration

Verify these SHA-256 values before decoding the arrays. Read data only, without executing archive scripts or allowing pickle. Require synchronized 30-second segments at 512 Hz, four measured outputs A1–A4 in µV, finite values and the same 21-column source matrix. Retain the previous study unchanged.

| Input | SHA-256 |
|---|---|
| Cerebro-Phantom-Replay.zip | `45f28b897fafb1c7e6733b582eafa2ee35f5793eca251ee555786a60d1c55dbe` |
| Brain.npz | `528dc8970907967d7f423f5f9c220deb9d98224040f574fd07e03a1412205c56` |
| Eyes.npz | `fb6dca008e33625ddc39409443aa6bb9000992762527c8e7b4ddc416d79aec74` |
| Walking.npz | `b46971b01a220b3a539a8a07cb77275a06031aea85e6bf6efda38b0c9d0e7b1a` |
| report.json | `3425062a00945d05bf3a70e1e8fbc3365e8adfd7cc5f5c87cc0297abdd37f9d0` |

1. Fit ordinary least squares on Brain only with intercept and source columns 1–10. Require full rank. Independently reproduce the published weights, Eyes per-channel 99th-percentile absolute residual limits and Walking peaks within 0.000001 µV or coefficient units, and the exact exceedance counts. Use linear quantiles and strict excess throughout.
2. For each condition compare raw residuals (measured minus predicted) with residuals after subtracting the mean residual in [0,5) seconds separately for each channel. This assumes an aligned, usable startup segment in each recording. No later information updates the correction. Compare both methods over [5,30) with matched per-channel 99th-percentile limits learned on Eyes over that same span. Report offsets, RMSE, exceedance counts and five non-overlapping five-second windows. Never adjust any limit using Walking.

## Controlled stress tests

Use independent copies of Walking. For each fault alter [10,25) seconds only. Inject all six channel-pair swaps of fluctuations about each channel’s own startup mean. For each of the four channels separately inject a 16-sample delay (31.25 ms, earlier samples, no wrap), a 1.5× gain about its startup mean, a flat line at its startup mean, and a +100 µV step. These are 22 digital scenarios at fixed illustrative magnitudes. Keep unmodified Walking and a zero-change sham. Also add +100 µV throughout all 30 seconds to each channel in turn as a control for an offset already present at startup. Require the sham to agree and the constant offset to cancel after correction within numerical precision. Never count these replays as new physical measurements.

Classify each five-second window after startup independently, excluding its first 16 samples for common lag support. The scorer receives no fault labels or injection times.

- For each channel center measured and predicted signals on that window for shape comparison. Compare the identity prediction with the 18 corresponding dynamic templates applied to predictions, centering each candidate after transformation. The score is the sum, over affected channels, of identity mean squared error minus candidate mean squared error, divided by the number of affected channels. Use the largest score, breaking ties by swap pairs in ascending order, then delay, gain and flat channels in ascending order. Require strict improvement above the greater of zero and the largest best score over the five Eyes windows. Otherwise return no shape flag.
- Independently flag the absolute window mean of each startup-corrected residual above its own maximum across the five Eyes windows. Keep this DC test separate from shape. For a step, exact localization requires only the injected channel to exceed its limit. For dynamic changes, require the correct class and exact channel set for a shape hit. Report wrong classes, missed changes and concurrent DC and shape flags.

## Reporting

Report each fault family over its three altered windows per scenario, unmodified Walking separately over five windows, and checks on pre-change and recovery windows. Show correct localizations and false flags even when unfavorable. Verify selected calculations by independent scalar operations and generated edge cases. Publish only verified aggregate counts, errors, thresholds and provenance. Report blockers if original replay or controls fail. Windows, channels and copied scenarios are dependent, so use descriptive results without binomial intervals or claims about future devices. Persistent shifts may be removed by the calibration itself. Shape matches cannot establish the physical cause of a discrepancy.
