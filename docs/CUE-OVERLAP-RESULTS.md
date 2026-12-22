# How much do the paired replays tell us?

The [plan](CUE-OVERLAP-PLAN.md) at `5adf84d` links the existing
[imagery](IMAGERY-OVERLAP.md) and [transfer](TRANSFER-PAIRS.md) counts
to [cue sensitivity](EEG-SENSITIVITY.md). The cohorts share the original
PhysioNet training set. The test cohorts are separate. Use the cited
studies for the recording sources, attributions and original protocols.

Of ten unordered comparisons per test cohort, five have direct paired
counts for PhysioNet and four for Graz. The timing comparison agrees
across both PhysioNet replays. Measured pairs stay fixed when the user
changes the hypothetical cue mixture. Reversing the model order exchanges
corrections and losses. The app excludes individual days, personal fits
and Cho from the linkage.

## Unmeasured pairs

The table shows the reduction in the width of the possible correction
count interval, in trials. Loss ranges narrow by the same amount. A zero
means the separate confusion matrices already give the same endpoints.
There are no newly observed predictions in this analysis.

| Pair | PhysioNet | Graz |
| --- | ---: | ---: |
| Before-cue local and after-cue spatial | 263 | 196 |
| After-cue local and before-cue spatial | 247 | 160 |
| Before-cue local and history | 16 | 0 |
| After-cue local and history | Measured | 56 |
| Before-cue local and before-cue spatial | 7 | 0 |
| Before-cue spatial and history | 0 | 0 |

Conditioning on one common classifier tightened six comparisons.
The planned check found that 39 of 40 hand-specific ranges achieved
both integer endpoints. The exception was the right-hand PhysioNet
comparison between the two before-cue models.

**Follow-up after seeing that exception.** Each difference in correctness
between the endpoints of a path requires at least one difference along
the path. For the 947 right cues, move from before-cue local to after-cue
local to after-cue spatial to before-cue spatial. The three measured
disagreement counts sum to 295 + 257 + 376 = 928. The endpoints had 477
and 465 correct. Their intersection must contain at least
(477 + 465 − 928) / 2 = 7 trials. This replaces a lower bound of zero.
The implementation applies this path check when no measured common
classifier is available. It also checks the reverse triangle inequality.

All 40 hand-specific ranges after this refinement attained both endpoints
in a separate integer optimization, including the singleton ranges for
direct observations. It used 32 possible correctness patterns for five
models, with integer counts constrained by each observed hand margin and
pair. This is a result for these released tables. It does not establish
general optimality, identify the remaining pairs or estimate uncertainty.
Each endpoint is feasible separately. Simultaneous attainment across
different pairs is not assumed.

## Reproduction

Use the transfer study's SciPy environment and Node. The verifier reads
only checked-in aggregate modules and checks all 80 optimization results
against the browser implementation. It verifies integer feasibility again
after rounding. No recordings or network access are needed.

```sh
node --test tests/cue-overlap.test.mjs tests/eeg-sensitivity.test.mjs
python scripts/verify_cue_overlap.py
```

Expected totals are 9 measured, 7 tightened, 4 unchanged and 40 exact
hand ranges. Generated checks enumerate all 4,096 binary configurations
of three methods on four trials. The browser route test covers transitions
among both cohorts and Cho at desktop and mobile widths.
