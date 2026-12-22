# Adding eye movements to a linear sleep classifier

The [analysis plan](SLEEP-LINEAR-PLAN.md) at `6e7c2a5` fixed a separate
ridge classifier before any linear fits. This analysis reuses the same
78 participants and five folds as the original study. The results below
come from newly fitted linear models. They cannot identify the overlap
of the earlier forest errors or validate a different population.

## Same-epoch comparison

Across 153 nights and 408,916 retained 30-second epochs, adding EOG to
EEG corrected 17,752 mistakes and lost 9,177 previously correct ratings.
The net gain was 8,575 correct ratings. The equal-person accuracy
difference was +2.04 percentage points (95% interval +1.49 to +2.59).

| Scope | Epochs | Corrections | Losses | Pooled change in percentage points | Equal-person change in percentage points |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full recordings | 408,916 | 17,752 | 9,177 | +2.10 [1.53, 2.66] | +2.04 [1.49, 2.59] |
| Sleep context | 194,374 | 14,702 | 7,588 | +3.66 [2.78, 4.57] | +3.45 [2.58, 4.36] |
| Wake outside context | 214,542 | 3,050 | 1,589 | +0.68 [0.13, 1.31] | +0.74 [0.16, 1.38] |

The context uses reference sleep with 30-minute margins. All three scopes
have 78 people. The two disjoint parts add to the full counts. Do not
treat their estimated rates as independent. Intervals use the same
10,000 whole-person draws for both methods within each contrast, keeping
nights together, seed 818. They exclude uncertainty from retraining.

The largest net increase came from stage 2 (+4,637 correct). Stages 3
and 4 together lost 46. Wake gained 1,461 outside context and lost 149
inside. All stages contributed to the full-recording result.

| Full recording model | Mean recall | Macro F1 |
| --- | ---: | ---: |
| EEG | 69.41% | 0.598 |
| EOG | 59.90% | 0.536 |
| EEG plus EOG | 73.01% | 0.640 |
| Recording progress | 26.81% | 0.046 |

## Reproduction and checks

```sh
python scripts/sleep_linear.py "$PRIVATE_SLEEP"
python -m unittest discover -s tests -p 'test_sleep_linear.py'
```

Use the verified private feature directory from the
[Sleep Cassette study](SLEEP-CASSETTE-PROTOCOL.md). Each pass verifies
the ordered feature hash. No training rows from a held participant enter
the fit. One solver accumulates weighted class moments and solves the
standardized normal equations. The other compresses each class by QR
and solves the augmented raw-feature problem by least squares. Every
score agreed within 1e-8 and all 1,635,664 predicted stage decisions
agreed. Directly counting two methods and marginalizing four-method
patterns agreed on all cells. Direct resampling and multiplicity-weighted
resampling reproduced each reported interval within 1e-12. A second
complete run produced identical aggregate JSON.

Uses information from Kemp (2013), [Sleep-EDF Expanded 1.0.0](https://doi.org/10.13026/C2X676),
PhysioNet. ODC Attribution 1.0. These aggregate research results cannot
support individual diagnosis or clinical use.
