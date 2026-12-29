# Does the Cork result depend on the choice of hour?

**All eligible single-hour choices kept the group difference positive in the same 16 infants.** Even when each infant supplied the pair of complete hours with the smallest difference, grades 2–3 averaged **0.799 more adjacent quiet pairs per minute** than grade 1. The 95% whole-infant bootstrap interval for this lower bound was **0.381 to 1.240**. The direction applies to the group mean. It does not establish the direction in every infant.

This [prespecified follow-up](https://github.com/alovladi007/CERBRO-OS/blob/25d09d7945c6e953eeee9411edddb7432c905e71/docs/CORK-HOUR-CHOICE-PLAN.md) used the same measurements as the [original Cork comparison](CORK-CONTINUITY-RESULTS.md). The earlier results were known before the question was frozen. This is a sensitivity analysis on a subset of those recordings.

## Which hours count?

The original study processed 169 one-hour excerpts from 53 infants, retaining 10,075 minutes. Within each usable minute, the 12 seconds with the lowest amplitude were marked quiet. Each pair of consecutive marked seconds counted once. The expected 2.2 pairs per minute in random order cancel when subtracting grade 1 from grades 2–3.

The earlier paired analysis averaged all hours with at least 45 usable minutes on each side for each infant. Its 16 paired infants contributed 37 grade 1 hours and 28 grade 2–3 hours, giving a difference of +1.029 pairs per minute. The separate complete-hour comparison included people on just one side as well as those on both sides.

Here we kept the same 16 paired infants and required **all 60 minutes usable** in every chosen hour. No rejected seconds or ties at the quiet cutoff were allowed. Every selection takes one grade 1 hour and one grade 2–3 hour per infant, totaling 32 hours or 1,920 minutes. Grade 4 stays outside this comparison. We subtract within infant and weight the 16 differences equally. Some infants have more choices, which never gives them more weight.

## How much can choosing the hour change the result?

| Measurement | Smallest to largest group mean | Mean under uniform choice | Central 95% of choices | Chance of a nonpositive mean |
| --- | ---: | ---: | ---: | ---: |
| Recorded timing | +0.7990 to +1.4344 | +1.0944 | +0.9177 to +1.2896 | 0% |
| Within-minute shuffle | −0.1104 to +0.1521 | +0.0239 | −0.0375 to +0.0854 | 23.4% |

All differences are in adjacent pairs per minute. The range covers **every** allowed choice in these infants. For the other columns, each eligible hour has equal probability within its grade group and infant, independently across sides and infants. This weighting is an explicit reference model. We do not know how likely any selection would be in practice. The 0% is exact and follows from the positive minimum. The shuffled percentage is rounded to a tenth of a percentage point. Neither percentage is a significance test.

The calculation adds integer differences from each infant, retaining the multiplicity of distinct pairs with the same value. A second calculation in reverse order verified every multiplicity. Dividing each possible sum by 960 converts it to a mean difference per minute. The extreme sums agreed with sums of the separate minima and maxima. The exact expectation agreed with the difference between each infant’s two complete-hour averages, averaged over infants.

## How uncertain are the estimates across infants?

| Selection rule | Recorded estimate and 95% infant interval | Shuffled estimate and 95% infant interval |
| --- | ---: | ---: |
| Smallest difference for each infant | +0.7990 (+0.3812 to +1.2396) | −0.1104 (−0.1875 to −0.0354) |
| Uniform-choice mean | +1.0944 (+0.6884 to +1.4983) | +0.0239 (−0.0418 to +0.0890) |
| Largest difference for each infant | +1.4344 (+0.9791 to +1.8875) | +0.1521 (+0.0740 to +0.2281) |

These intervals resample **infants**, carrying each infant’s entire set of choices together. We used 10,000 draws of 16 infants with replacement at seed 53170, reusing the same draws for all six estimates. All draws were defined. Direct indexing and integer multiplicities agreed. Linear 2.5th and 97.5th percentiles describe uncertainty conditional on this paired group. The lower endpoint for the observed minimum stayed above zero under the prespecified rule. The intervals have no multiplicity adjustment.

Selecting small or large differences also moves the shuffled estimates away from zero. The prespecified control is the **uniform-choice mean** after one fixed shuffle within each minute on identical hours. Its interval included zero. This check preserves the number of quiet seconds but changes their ordering. It cannot establish a physiological mechanism. The two extrema can involve different hours, so subtracting them would not give a matched control.

## Limits and reproducibility

The recorded excerpts came from one neonatal unit. The source investigators selected relatively artifact-free hours. Unrecorded periods, residual artifacts, the elapsed time between excerpts and grading disagreement remain unresolved. The consensus grades include amplitude, sleep–wake cycling and other features. These results cannot identify suppression, classify a recording, establish clinical utility or support individual decisions.

The [offline operator](https://github.com/alovladi007/CERBRO-OS/blob/1f4a7b33324d1e2ad452b7fb941be5cc3093e12e/scripts/cork_hour_choice.py) checked the original reader, source commitments and approved hourly summary digest. It reproduced the complete earlier aggregate before computing the new estimates. Both measurements passed the minimum support and variation requirements. Two fresh, serial processes exited successfully with identical [group-only JSON](CORK-HOUR-CHOICE-RESULTS.json), SHA-256 `f4c7749abc5e792bea32353ba4ee92090540354b29caa9bacdb20d9b1a1d562a`. No waveform was read again. The public receipt omits identifiers, individual grades and values, combination counts and distributions. Its arithmetic can be checked from the released values, but deriving the bounds and bootstrap intervals from scratch requires the approved hourly summaries.

For authorized reproduction, use the two-process procedure in the [local operator](../scripts/cork_hour_choice.py) with the original private `hours.json`, Linux CPython 3.12 and NumPy 2.3.5. Compare the two files with each other and with the published receipt. The [generated controls](../tests/test_cork_hour_choice.py) need no private data.

Derived from John M. O’Toole, Sean R. Mathieson, Fabio Magarelli, William P. Marnane, Gordon Lightbody and Geraldine B. Boylan, *Neonatal EEG Graded for Severity of Background Abnormalities*, [Zenodo version 2.0](https://doi.org/10.5281/zenodo.7477575), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [Scientific Data descriptor](https://doi.org/10.1038/s41597-023-02002-8). The follow-up derives group bounds, selection probabilities and resampling intervals from the original hourly measurements.
