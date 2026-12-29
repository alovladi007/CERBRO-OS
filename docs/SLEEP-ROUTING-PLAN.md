# Can another night identify the two EEG leads?

Freeze this engineering test before looking at the cross-night assignments. The same Sleep-EDF Expanded Telemetry recordings have been used for earlier analyses. This is an exploratory reuse of the 22 study codes, with neither a new cohort nor a measured hardware fault. The [synchronized reference](EEG-ROUTING-NATIVE-RESULTS.md) and [mixed-rate replay](EDF-DECODER.md) address different questions.

## Input boundary

Use the pinned PhysioNet Sleep-EDF Expanded 1.0.0 index and all 44 PSG and annotation pairs in the [reader verification](SLEEP-TELEMETRY-VIEWER.md). Verify both files, header clocks, the two expected EEG labels, calibration and original record geometry. Use the labels only to establish the reference order and the expected decision. Withhold target header values, identifiers, file lengths, annotations and other channels from the assignment rule. Codes 1 and 2 indicate file order within a pair. Do not infer chronology or treatment.

Use every complete non-overlapping 30-second window from the first record at 100 Hz. Retain movement, unknown, clipped and high-amplitude windows. Do not select by stage. Require 45,446 complete windows, 430 trailing seconds set aside and 272,676,000 EEG samples from Fpz-Cz and Pz-Oz. Read no EOG features. Run only on approved local files. Emit only aggregate counts, comparisons and software and public source fingerprints.

## Fixed calculation

For each lead in a window of 3,000 digital samples, compute the sum of squared differences between samples separated by 1, 10 and 50 points, strictly within that window. Use integer arithmetic with enough precision. Divide each sum by its pair count, respectively 2,999, 2,990 and 2,950. A nonzero multiplicative gain scales all three means by the same positive factor and an additive offset cancels. Require exact agreement on the three sums between a streaming Python implementation and an independently written JavaScript implementation reading the original file.

Exclude a window from both leads if any of the six sums is zero. Report the number excluded and stop if any night has fewer than 100 remaining windows. Represent each lead by two coordinates, the natural log of the 1-point mean divided by the 10-point mean, and the natural log of the 10-point mean divided by the 50-point mean. Take the median of each coordinate across valid windows, averaging the middle two when necessary.

For a target pair of leads, compute the sum of absolute coordinate differences from their two references under the presented order and under exchange. Choose the order with lower total cost only if the absolute difference between costs exceeds 0.05. Otherwise abstain. Test both the unchanged pairing and an imposed whole-night channel exchange. A recommended exchange on unchanged input is a false alarm. An unchanged decision on exchanged input is a missed swap. Abstentions are counted separately and always score zero. Because presentation is symmetric, the two challenges for a person are dependent by construction. Check that the status counts mirror one another and never report 44 independent tests.

## Comparison and limits

The primary direction takes night code 1 as reference and code 2 as target. Compare a personal reference to a reference formed from the coordinate-wise median of the other 21 first nights, excluding the target person. Every person contributes the mean of the two correctness indicators. The primary contrast is the equal-person difference in percentage points, personal minus other-person template. Tabulate paired successes, failures, false alarms, missed swaps and abstentions. Use 10,000 paired resamples of the 22 people in pinned index order with Python 3.12 random.Random(714522) and randrange(22) for each draw. Use the 250th and 9,750th sorted contrasts, counting from one. Hold fitted templates fixed. The interval describes variation in the observed paired decisions and omits uncertainty from refitting the shared reference.

Report the same counts and point differences at margins zero and 0.20 and with the two night codes reversed at all three margins. No alternate setting replaces the primary result. A lower primary interval endpoint above zero would favor the personal rule under this check. Otherwise retain the uncertainty, including any evidence favoring the pooled rule. Repeat the complete operator in a new process and require identical JSON. Any drift in pinned code, source bytes, geometry, arithmetic or group counts stops publication of the estimates.

These comparisons cannot identify true wiring errors, diagnose any condition or test a new device. The manifest supplies the expected order. The summary mixes sleep, waking, artifacts and recording conditions. No live lead should be changed on the basis of this check.

Kemp B (2013), [Sleep-EDF Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, Open Data Commons Attribution License 1.0.
