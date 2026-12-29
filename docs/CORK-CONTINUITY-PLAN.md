# Do relatively quiet seconds cluster in graded neonatal EEG?

## Question and limits

Compare the temporal clustering of low-amplitude EEG in one-hour recordings assigned consensus background grades 2–3 versus grade 1. Hold the number of relatively quiet seconds fixed within every minute. Grade 4 is a separate descriptive group because a nearly inactive signal could have little temporal contrast.

This is a retrospective signal measurement study at one neonatal intensive care unit. Two experts independently assessed background and resolved differences. The release supplies a consensus grade per hour combining several features, including continuity, amplitude, sleep–wake cycling, symmetry and abnormal waveforms. These grades supply no second-level reference, separate reader judgments or proof of suppression. No subject-level interpretation, clinical cutoff, diagnostic accuracy, prognosis, treatment or transfer claim. The hours were selected to reduce artifacts. They are not a continuous admission. Differences could reflect recording conditions and other grade components.

## Source and scope

John M. O’Toole, Sean R. Mathieson, Fabio Magarelli, William P. Marnane, Gordon Lightbody and Geraldine B. Boylan. *Neonatal EEG Graded for Severity of Background Abnormalities*, [Zenodo 2.0, DOI 10.5281/zenodo.7477575](https://zenodo.org/records/7477575), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Scientific Data descriptor](https://doi.org/10.1038/s41597-023-02002-8). Derive aggregate comparisons from the public release. Freeze after source and license review, HTTP header checks and CSV header and digest checks. No grade values or waveform measurements inspected in planning.

Use only the three files below from Zenodo record 7477575 via official HTTPS file or API links.

| File | Bytes | Published MD5 |
| --- | ---: | --- |
| EDF_format.zip | 1645625204 | 9fd511aae0b425a7100ee1e13f5a0aea |
| eeg_grades.csv | 3584 | 7806e87338413c33ac3b78b487e2442d |
| metadata.csv | 14417 | ca857b9cef1d560201c102068b833bc4 |

Local SHA-256 commitments for the two tables in that order are `6d6517c2239492428fc619a80b07779797a593c71b1a52b23359cfc65246a9fc` and `02ae0defdc60bac356b4865b71330d5e584b428dcbe877add8825bb8a8695e55`. Record the full archive SHA-256. Require exact sizes, published MD5s, matching ZIP member lengths and CRCs, and a complete archive index. Process one member at a time, discard raw signals and retain only private intermediate summaries outside the repository. Only publish aggregate checks and endpoints. Never expose participant or file keys, individual grades, time series, free text or case examples. Do not use seizure or clinical comment fields.

A partial transfer, invalid digest, unresolved row or signal conflict or incomplete frame prevents reporting any endpoints. Retry from the same official release, either restarting or using contiguous verified HTTP ranges with exact byte positions and total size. Never substitute another version, unverified subset or guessed measurements.

## Linkage and signals

- Require 169 distinct one-hour records from 53 people. Both tables and EDF names must agree by person and epoch ordinal. Check file keys, agreement of the two grade fields (integers 1–4), one to five unique ordinal epochs per person, and the acquisition settings within each person. Ignore archive system metadata. Do not infer elapsed time between files.
- Verify complete EDF duration, channel dimensions, sample counts, calibration, physical voltage units and fixed timing. Require continuous files. Reject interrupted timing and cross-check explicit EDF+ timekeeping when present. Use exactly 3,600 adjacent, nonoverlapping one-second windows per hour from the signal start. Require the metadata sampling rate of 200 or 256 Hz and a common reported reference (mean of C3 and C4 at 200 Hz or FCz at 256 Hz), with no conflicting electrode labels. Preserve the two acquisition groups separately for sensitivity checks.
- Calibrate to microvolts. Form six bipolar differences on the same clock, F3–C3, C3–O1, C3–T3 and the right-side counterparts F4–C4, C4–O2, C4–T4. Subtraction removes a shared reference algebraically. Require all eight named inputs. Verify the conversion on test signals and invariance to an added common reference. No interpolation or channel replacement.
- Reject a second for any required input at or outside its stated digital extrema or a constant required input or bipolar trace. Report the counts of these checks and their union. These checks cannot exclude all artifacts. A rejected second can represent genuine low activity. Do not classify it as quiet. Require a complete, valid, nonoverlapping clock minute for temporal comparisons. Never join across a gap or minute boundary.

## Frozen calculation

1. Within each second and bipolar channel take the root mean square amplitude from the unwindowed one-second discrete Fourier coefficients at 1 through 30 Hz inclusive, with power twice the sum of squared coefficient magnitudes divided by the squared sample count. Use the median across the six channels. This is a relative broadband amplitude measure with finite-window leakage. No filtering crosses seconds. Test against direct time-domain reconstruction.
2. In each valid minute designate the 12 lowest seconds as relatively quiet. Drop and count minutes with a tie at the 12th–13th boundary. This fixed fifth controls the occupancy of quiet seconds and ignores absolute changes in gain. It cannot measure an absolute low-voltage burden. Require at least 45 usable minutes per hour.
3. Count adjacent quiet–quiet pairs among 59 neighboring seconds. A run of length L contributes L−1 pairs. Under uniform random order the expected count is 59 × (12/60) × (11/59) = 2.2. Subtract 2.2 and average over usable minutes. Independently verify every count by run lengths. A positive score indicates more adjacent quiet pairs than the random-order expectation.
4. As a timing diagnostic, repeat after one deterministic random permutation of seconds within each retained minute, preserving the same 12 designations. Use NumPy default_rng with seed sequence [71053, numeric person key, epoch ordinal, zero-based minute]. Also report the observed minus shuffled difference on identical support. The shuffle is a diagnostic rather than a significance test. As a separate level comparison report the median one-second RMS in microvolts over the same usable minutes per hour.

## Estimation and release gates

- Primary effect is the mean adjacency excess in grades 2–3 minus the mean in grade 1, in additional pairs per minute. Average eligible hours within person and group, then give each person in that group equal weight. Report each mean and the difference. Keep a person's hours together across groups, including people with both grades. Report group support, union and overlap counts, eligible hours, minutes, signal exclusions and derivation counts. Never count repeat hours as independent people.
- Use the same groups and estimators for shuffled, observed minus shuffled and level comparisons. Show grade 4 separately for adjacency excess only. Sensitivities for the primary effect use (a) only people contributing to both groups with paired differences, (b) the smallest original epoch ordinal per person with no substitution, (c) only hours with all 60 usable minutes and (d) each sampling-rate/reference group separately. No model fitting, feature search or threshold optimization.
- Require at least 10 distinct people per main group for the primary and its controls. Require five per group for secondary summaries and five paired people for the within-person comparison. Withhold unsupported means, contrasts and intervals, retaining eligibility counts. Without main support report coverage only. No inference about unobserved periods.
- Draw 10,000 bootstrap samples of 53 whole people in ascending numeric key order with replacement using NumPy default_rng seed 53169. Reuse draws for all estimates and preserve all hours and group memberships together. Skip and count draws lacking contributors for a required mean. Give 95% linear percentile intervals when at least 9,500 draws remain. Verify direct indexing against multiplicity weighting. Interpret all intervals descriptively with no multiplicity correction or population guarantee.
