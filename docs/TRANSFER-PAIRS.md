# What changed when spatial EEG replaced local power?

The [comparison plan](TRANSFER-PAIRS-PLAN.md) was recorded in
`44af13be0f4fe8ad91a6808a43c3244b7ad635c7` before the new paired tallies.
Two solvers agreed on 21,320 predictions from five models across 1,918
source test trials and 2,346 external trials. The first solver used a
generalized symmetric eigenproblem and ridge normal equations. The second
used Cholesky whitening and an SVD ridge solve. They shared screened input
features. They agreed on every prediction. The five original confusion
matrices and participant summaries reproduced in both cohorts.

| Test cohort | First → second | Both right | Corrected | Lost | Both wrong | Net |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| PhysioNet | Local → spatial | 840 | 294 | 261 | 523 | +33 |
| PhysioNet | Early spatial → spatial | 696 | 438 | 339 | 445 | +99 |
| PhysioNet | History → spatial | 852 | 282 | 573 | 211 | −291 |
| PhysioNet | Early local → local | 779 | 322 | 260 | 557 | +62 |
| Graz | Local → spatial | 1,134 | 394 | 270 | 548 | +124 |
| Graz | Early spatial → spatial | 741 | 787 | 423 | 395 | +364 |
| Graz | History → spatial | 779 | 749 | 464 | 354 | +285 |
| Graz | Early local → local | 794 | 610 | 382 | 560 | +228 |

Early uses the before-cue window. Both local and spatial use the
after-cue window unless identified as early. History uses no EEG.
The same frozen models learned from 60 people in the source study.
The 43 source test participants and nine external participants were absent
from training. Both days of each external participant stayed together.

In Graz the spatial model changed 28.30% of local decisions, including
52 more correct left and 72 more correct right. It gained 5.29 pooled
accuracy points and 5.23 participant-balanced points. The latter 95%
interval was +1.70 to +8.53 points for fixed models. The original
[training-refit interval](EEG-TRANSFER-RESULTS.md) was −0.63 to +9.31.
It includes zero. In the source holdout, spatial EEG gained 42 left cues
and lost nine right cues on balance. A pooled improvement does not establish
an improvement for each hand.

Cue history beat the spatial model by 291 on the source holdout. In Graz
the spatial model gained 285 overall against history, with 221 fewer left
and 506 more right cues correct. The study tasks, cue schedules and
recording systems differ. This reversal cannot isolate a mechanism.
Neither task distinguishes a visual response from an intended movement.

## Reproduction

Follow the [source acquisition guide](EEG-TRANSFER-RESULTS.md). Use all
327 original EDFs and the 18 original MAT files with their archived
checksums. Graz digests are observed file checks as
recorded in this project, without a publisher signature. Use the locked
software versions, a private directory and one CPU math thread.

```sh
umask 077
OPENBLAS_NUM_THREADS=1 python scripts/transfer_pairs.py "$P/phys" --graz "$P/graz" > "$P/transfer-pairs.json"
python -m unittest discover -s tests -p 'test_transfer_pairs.py'
```

Omitting `--graz` gives a source-only report. A failed external verification
stops the complete run. Both solvers use the original pinned preparation
and classifiers. Joint cells are tallied by encoded indices and direct
Boolean masks. Participant-weighted sums are compared with direct indexing
on each draw. The local timing cells also match the [separate JavaScript
replay](IMAGERY-OVERLAP.md). Transfer intervals use seed 742, preserving
the earlier transfer calculation. The primary timing result used seed 412.
Their small endpoint differences are examined [separately](IMAGERY-RESAMPLING-PLAN.md).

See [attribution and study limits](TRANSFER-PAIRS-PLAN.md). The aggregate
contains no waveforms, modified recordings, person rows or trained weights.
