# Cue position generalizes between Dreyer study groups

The [follow-up plan](DREYER-TRANSFER-PLAN.md) at `774ab2b` was fixed
after the [initial schedule check](DREYER-CUE-RESULTS.md). We fit each
schedule on one group and tested it on the other. No EEG samples were
used. Both groups share a task protocol and the same conversion pipeline.

| Train → test | Held identifiers | Cues | Run only | Position only | Run and position | Paired change in percentage points |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A → B | 21 | 5,040 | 50.00% | 67.86% | 67.84% | −0.02 [−0.18, +0.14] |
| B → A | 60 | 14,272 | 50.00% | 67.94% | 66.66% | −1.28 [−1.59, −0.96] |

Entries are pooled balanced accuracies. Adding run number to position
corrected 10 predictions and lost 11 for held group B. In held group A
it corrected 177 and lost 360. Position alone carried substantial
information in both directions. A predictor may exploit this structure
without reading brain activity. This does not establish that a particular
EEG model used it. Keep event order, feedback and before-cue checks
when testing any encoder on the same trials.

The intervals use 10,000 draws of test identifiers, preserving runs and
pairing the two predictions within each draw. Training votes are fixed.
The two transfer directions use overlapping data, so they are presented
separately. The study groups do not represent independent research sites.

Run `python scripts/dreyer_transfer.py --fetch` to verify the pinned
metadata collection in memory, or use `--bids "$PRIVATE_BIDS"`. The
independent dictionary vote implementation reproduced the signed vote
calculations and all 57,936 decisions and confusion counts. A fresh
download gave the same aggregate report.

Derived from [Dreyer et al. (2023)](https://doi.org/10.1038/s41597-023-02445-z),
[NEMAR nm000250](https://doi.org/10.82901/nemar.nm000250), MOABB.
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
