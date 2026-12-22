# Same-epoch errors in the original Sleep Cassette forests

The [paired plan and recovery instructions](SLEEP-OVERLAP.md) at
`0a72dc5` preceded this reconstruction. The original prediction cache
was unavailable. We verified the ordered feature digest for 153 nights
and recovered all 20 original fits, with 150 trees per fit, in five
person-separated folds. The eight original confusion matrices, fold
sizes, model statistics and intervals reproduced. The new counts compare
out-of-fold predictions on exactly the same 30-second epochs.

## Adding EOG to EEG

| Window | Both right | Corrected | Lost | Both wrong | Net correct | Equal-person change in pp with 95% interval |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Full | 333,774 | 17,524 | 10,265 | 47,353 | +7,259 | +1.757 [1.222, 2.310] |
| Sleep context | 128,363 | 13,518 | 9,027 | 43,466 | +4,491 | +2.257 [1.409, 3.163] |
| Outside context | 205,411 | 4,006 | 1,238 | 3,887 | +2,768 | +1.347 [0.653, 2.170] |

All three rows include 78 people. The last two partition the first.
The full-recording pooled gain was 1.775 percentage points [1.238,
2.334] across 408,916 epochs. Only the combined method was right in
4.285% of epochs, and only EEG was right in 2.510%. Both methods could
be wrong in different ways. These cells compare correctness only.

The disjoint confusion matrices previously allowed 7,992 to 62,669
corrections and 733 to 55,410 losses. The new measured counts fall
within those ranges. Within the context window, reference wake had
2,015 corrections and 2,632 losses. Outside context the positive gain
came entirely from wake. The context window uses annotated sleep
boundaries, which are unavailable in prospective use.

## Verification and interpretation

Run the independent verifier in the linked plan. We ran it twice and
the aggregate JSON matched byte for byte. It checks a four-method
correctness histogram against direct pair counting from a second
feature loader, including all stages across three scopes for each of
three comparisons. The loader and the streamed analysis share prediction
files. The two calculations validate measurement and resampling, without
adding a second population. The release contains only aggregate counts,
source and protocol references, and estimates.

Resampling kept both nights together for each participant. Intervals
use the 2.5th and 97.5th percentiles of 10,000 draws with seed 818 and
exclude variation due to retraining. These results are exploratory.
The [linear study](SLEEP-LINEAR-RESULTS.md) uses its own predictions.
Differences between point estimates from the two studies cannot establish
superiority. The app keeps these reports and exports separate.

Uses information from Kemp (2013), [Sleep-EDF Expanded 1.0.0](https://doi.org/10.13026/C2X676),
PhysioNet. ODC Attribution 1.0.
