# Does calibration with feedback carry over to later sessions?

This is a new exploratory analysis of [BNCI 004-2014](https://bnci-horizon-2020.eu/database/data-sets),
BCI Competition IV dataset 2b, separate from the 2a studies. See the
[original description by Leeb et al.](https://www.bbci.de/competition/iv/desc_2b.pdf).
Keep the 18 original MAT files and per-person features outside the repository.
Publish the observed input checksums, analysis code and aggregate counts only.
Before scoring, inspect metadata, file layouts, artifact flags and timing.

## Fixed comparison

For each of nine people, fit a separate model using sessions 1 and 2 (screening)
and another using sessions 1 through 3 (adds feedback). Evaluate both on the same
retained trials from sessions 4 and 5, without adaptation. The primary contrast
is the second score minus the first, in percentage points. Pool the two test
sessions within person, average recalls for left and right equally, then average
people equally. Estimate a paired descriptive percentile interval with 20,000
participant bootstrap draws (seed 42014). Show all nine leave-one-person-out
estimates as an aggregate range. Repeated trials are not independent people.
Report the number improving, declining and tying. Training size, elapsed time,
hardware settings and feedback vary together. This design cannot isolate
a causal effect of feedback.

## Measurements and controls

Use the first three bipolar EEG signals only. Never use eye channels as
predictors. Use the MAT trial indices as one-based samples at 250 Hz. Reject
publisher-flagged trials, incomplete paired windows and nonfinite EEG. The cue
is at 3 seconds. Use [4, 6) seconds from trial start and compare with [0, 2)
seconds as a pre-cue control. Independently demean each window and channel,
apply a periodic Hann taper, then log-transform integrated power in [8, 12),
[12, 18) and [18, 30) Hz. Standardize on training data alone. Fit ridge
regression to −1 and +1 targets with unpenalized intercept and fixed penalty 10.
Predict right for scores at or above zero. Check against augmented least squares.
Do not select settings by evaluation performance.

Secondary views separate sessions 4 and 5, compare session 3 alone with
screening alone, inspect individual frequency bands, and compare nested
prefixes of 20, 40 and 80 retained session 3 trials added to screening
(capped at all available). Always show the actual training counts and keep
the evaluation set fixed. Report both class counts, paired gains and losses.
These diagnostics have no multiplicity adjustment. They measure recognition
of the instructed side in this dataset. Visual feedback, eye movements and
other artifacts could carry information. No inference about clinical use or
independent device control is intended.
