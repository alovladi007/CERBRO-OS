# Sensitivity of the timing lower endpoint

The original 10,000-draw participant-balanced timing interval ran from
−0.041 to +6.688 percentage points. The transfer study reused those people
and obtained +0.041 to +6.738 with another seed. Both had the same point
estimate, +3.268 points. The replay reproduces both and preserves the
original primary study.

After recording [the plan](IMAGERY-RESAMPLING-PLAN.md) in
`8ad4bdbae56ef6593053d4badbbac3aac237013c`, we resampled the same
43 people a million times. Each row uses the same draws. Values below are
percentage points. The last column describes 100 consecutive blocks of
10,000 draws each.

| Accuracy change | Estimate | 95% interval | Range of block lower endpoints | Blocks including zero |
| --- | ---: | ---: | ---: | ---: |
| Equal person, balanced within person | +3.268 | +0.006 to +6.669 | −0.106 to +0.106 | 43 / 100 |
| Pooled trials | +3.233 | −0.052 to +6.653 | −0.156 to +0.052 | 95 / 100 |

The sign of a lower endpoint near zero depends on the simulation draw
and the definition of accuracy. The million-draw result reduces simulation
noise. It adds no participants, changes no models and does not settle the
interpretation of this exploratory contrast. The counts of blocks including
zero are simulation diagnostics, with no interpretation as hypothesis
probabilities. The primary result concerned post-cue accuracy itself.

Every draw was calculated by both participant indexing and weighted totals.
A second percentile calculation checked each block and both full intervals.
The procedure first checks the original data, same-trial outcomes and prior
bootstrap summaries. See [source terms and attribution](IMAGERY-OVERLAP.md).

```sh
umask 077
OPENBLAS_NUM_THREADS=1 python scripts/imagery_resampling.py "$P/phys" > "$P/stability.json"
python -m unittest discover -s tests -p 'test_imagery_resampling.py'
```
