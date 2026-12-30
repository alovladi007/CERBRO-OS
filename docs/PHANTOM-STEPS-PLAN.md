# Can a local change in voltage distinguish a step from persistent offset?

December 30, 2026 · Exploratory engineering test on previously inspected recordings

The [earlier offset study](PHANTOM-SHIFT-RESULTS.md) flagged every unaltered Walking window and localized none of the 12 altered step windows. This follow-up asks a different question. Can adjacent-window differences locate the two edges of a temporary change without knowing its time, size, sign or channel? Freeze the design before calculating the new outcomes. Retain the earlier failure.

## Measured input and reference

Use only the original verified replay kit for Downey RJ and Ferris DP, [OpenNeuro ds004784 v1.0.4](https://doi.org/10.18112/openneuro.ds004784.v1.0.4), CC0. See [Sensors 2023, 23, 8214](https://doi.org/10.3390/s23198214). Keep all data files outside Git. Use the existing reader, source alignment checks and Brain-only least-squares prediction in [phantom_shift.py](../scripts/phantom_shift.py), SHA-256 `30e0c9c578090534976a9956f464da377d83286036360a89ed8ce423e740d9f3`. Require a byte-exact repeat of the [earlier report](PHANTOM-SHIFT-RESULTS.json) with Python 3.12.16, NumPy 2.3.5 and single-threaded arithmetic. Keep calibration on Eyes and assessment on Walking. Do not optimize parameters on Walking.

## Frozen rule

Subtract the synchronized prediction from the measured voltage. For each channel and every integer boundary t from 128 through 15,232 inclusive, compute mean residual over [t,t+128) minus mean over [t−128,t). Both spans last 250 ms at 512 Hz. Set one absolute threshold per channel to the largest absolute difference on Eyes. Require strict excess. Within channel, choose the largest absolute score first, breaking exact ties by earlier sample, then suppress all boundaries up to 128 samples away. Continue until no excess remains. Keep the sign of the chosen score. No event labels enter this rule.

Verify the complete unmodified score series and all injected series by a separate computation using direct convolution or rolling sums to 1e−7 µV absolute tolerance. Require agreement of accepted boundaries on Walking across the two implementations at a common threshold. A constant +100 µV change throughout Walking on each single channel, and a no-change sham, must preserve all detections. Count baseline detections by channel and compare with the original rule's five unmodified window flags, retaining the different units.

## Controls and endpoints

Use fresh copies of the same 30-second Walking excerpt for every intervention. Add a signed rectangular step separately to each of the four measured channels. Use ±10, ±25, ±50 and ±100 µV, for [10,25), [11.125,19.375) and [14.5,22.75) seconds. This yields 96 scenarios and 192 known edges. The primary comparison is the original +100 µV step during [10,25) on each channel. Retain the other conditions as sensitivity checks.

An edge is correct only on the injected channel with the expected sign within 64 samples (125 ms) of the true transition. Match the nearest eligible detection once, breaking ties toward earlier times. Count missing edges, extra detections, scenarios with both edges, scenarios with both and no extras, and the maximum absolute timing error of matched edges in samples. Break out results by amplitude magnitude and preserve primary results separately. Report the 18 earlier dynamic perturbations including swaps, delay, gain and flat channels as specificity controls, counting any step detections on those signals. Do not interpret detections as proof of hardware faults.

Verify counts independently by exhaustive matching on the two nonoverlapping target windows and require two identical full runs. Withhold numerical output on disagreement. These are digitally imposed perturbations of a single measured segment, not independent devices, participants or an estimate of field performance. No change beginning before the recording, or persisting without an observable transition, can be identified by this rule.
