# Exploratory preprocessing amendment

The [original protocol](PHYSIONET-PROTOCOL.md) stopped at quality screening. It retained 17/64 training and 8/45 test participants. No primary score was computed. All 218 files passed publisher verification, duration and montage checks. The first analysis failed the minimum sample rule before fitting. No weights, test predictions or accuracy scores informed this amendment.

A pooled, post hoc review of input quality found large slow components. In 115/218 records the largest non-DC bin in the mean two-second posterior periodogram was 0.5 Hz. In 21 it was 60 Hz. Using the same peak-to-peak and window rules gave the following paired coverage in exploratory checks.

| Signal presented to screen | Pairs passing both runs |
| --- | ---: |
| As recorded | 25 |
| 40 Hz Hann FIR low-pass, 161 taps | 28 |
| 1–40 Hz Hann FIR band-pass, 481 taps | 38 |
| All-channel common average followed by the same band-pass | 55 |

All filter checks used centered convolution and reflection at both boundaries. This inspection used the full cohort including test recordings. Any subsequent scores are exploratory even though model fitting remains participant-separated. Preprocessing can change the measured signal. Higher retention does not establish artifact removal or better prediction.

## One follow-up model comparison

Use all 64 calibrated EEG channels to compute an instantaneous common average. Subtract it from each of O1, Oz, O2 and Pz. Use the first 9,600 samples, reflect 240 samples at each end without repeating the endpoint and perform centered valid convolution with `scipy.signal.firwin(481, [1,40], fs=160, pass_zero=False, window="hann")`. Screen and compute band powers on those outputs. Keep the original split, window and participant requirements, three models, penalty, labels and inference procedure unchanged. No fitting for the first three rows of the table. If sample minimums still fail, stop. Include the original screen counts with the follow-up. A new study needs a fresh, prespecified evaluation before claiming generalization.
