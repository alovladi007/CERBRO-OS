# CHB-MIT signal benchmark results

**The fixed detector missed 13 of 17 annotated events and produced 29 false alarms among 33 alarms in the held-out sample.** Its low sensitivity and precision make it unsuitable for clinical use. The sample deliberately includes one positive and one background file per person. These observations cannot estimate prospective performance, seizure forecasting, prevalence or alert burden during routine monitoring.

The [frozen protocol](CHB-SIGNAL-PLAN.md) fixes the participant split, causal rule and scoring before waveform analysis. See the [complete aggregate](CHB-SIGNAL-RESULTS.json) and [reproduction guide](CHB-SIGNAL-RUN.md). No files were substituted or dropped after selection. No threshold was retuned after seeing events.

## Held-out evaluation

Fifteen people contributed 30 whole files, totaling 154,675 observed seconds (42.97 hours). Development people contributed no evaluation time. The case of a returning participant was combined with the earlier case before partitioning.

| Endpoint | Estimate | Exploratory 95% interval |
|---|---:|---:|
| Sensitivity across all events | 4 of 17 (23.53%) | 5.56% to 46.67% |
| Mean of the 15 participant sensitivities | 26.67% | 6.67% to 53.33% |
| Precision among alarms | 4 of 33 (12.12%) | Unspecified in protocol |
| False alarms per recorded hour | 29 alarms, 0.675/hour | 0.233 to 1.476/hour |
| Background files only | 15 alarms in 79,237 seconds, 0.681/hour | Unspecified in protocol |

The four matching alarms began 8 to 15 seconds after reference onset, with a median delay of 11 seconds. None began early. Delays describe matches only. The 13 misses have no finite observed detection time. Every recording second remains in the rate denominator, including warm-up, low-quality signal and any time the detector could not produce a score.

Intervals use 10,000 percentile bootstrap draws of 15 people with replacement, carrying both files from a person together. These estimates condition on the selected files and frozen threshold. The small number of people, event enrichment and uncertain completeness of reference annotations all limit interpretation. Apparent differences between positive and background files have no causal interpretation.

## Development, signal coverage and checks

Seven other people supplied the development files. Their seven background recordings set a common threshold of 4.916757947135587 times the prior local mean for the third-largest eligible channel ratio. In the seven development positives, the frozen detector missed all seven events and generated 19 unmatched alarms. That engineering check is separate from evaluation.

| Quantity | Development | Held out | Combined |
|---|---:|---:|---:|
| People | 7 | 15 | 22 |
| Whole EDF files | 14 | 30 | 44 |
| Recorded seconds | 85,212 | 154,675 | 239,887 |
| Seconds meeting the signal-quality rule | 84,239 | 153,585 | 237,824 |
| Warm-up seconds | 840 | 1,800 | 2,640 |
| Unready seconds after warm-up | 1,150 | 1,285 | 2,435 |
| Detector-ready seconds | 83,222 | 151,590 | 234,812 |
| Ready fraction | 97.66% | 98.01% | 97.88% |
| Selected EEG channel samples | 174,514,176 | 316,774,400 | 491,288,576 |

Quality and readiness overlap. The recorded duration equals warm-up plus unready time after warm-up plus ready time. The sample count is 239,887 seconds × eight selected EEG derivations × 256 samples per second. It counts each selected measurement once, excluding other channels, reference annotations and repeated verification passes. The measurements are correlated within recordings and people.

- All 44 signal objects matched the pinned release digests, totaling 3,028,022,528 verified EDF bytes. No summary clock differed from the decoded duration. The current file was discarded after decoding.
- The 22 selected binary annotation files matched their published digests. All 48 boundary markers agreed exactly with the summary times.
- A second implementation checked 30,184 channel-seconds of signal differences, sampled causal history windows and the alarm timing rule. The independent JavaScript scorer agreed on counts and signed delays for all 30 held-out files and all seven development positives.
- Independent scalar aggregation from private receipts reproduced all three paired uncertainty intervals. Two offline report runs produced byte-identical JSON. A fresh waveform reproduction would require retrieving the public files again.

## Provenance

| Item | Identifier |
|---|---|
| Frozen protocol commit | `81acf226309d85a66d91bac45409483ab5f23a4d` |
| Protocol SHA-256 | `8459c5e55095e4fce6ffa62581972b60053999a34ec7239b5be199f5bad6c194` |
| Release manifest SHA-256 | `f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b` |
| Aggregate JSON SHA-256 | `f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976` |
| Runtime | Python 3.12.16, NumPy 2.3.5, Node.js 24.24.0 |

Data from [Guttag J. (2010), CHB-MIT Scalp EEG Database v1.0.0](https://doi.org/10.13026/C2K01R), PhysioNet, under the [Open Data Commons Attribution License 1.0](https://physionet.org/content/chbmit/view-license/1.0.0/). See [Shoeb (2009)](https://hdl.handle.net/1721.1/54669) and [Pollard et al. (2026)](https://doi.org/10.1038/s44360-026-00096-z). Independent research use implies no endorsement.
