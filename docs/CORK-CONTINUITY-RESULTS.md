# Quiet seconds clustered differently across consensus EEG grades

The 12 quietest seconds in each minute formed **1.093 more adjacent pairs per minute** in hours graded 2–3 than in hours graded 1 (95% person bootstrap interval 0.768 to 1.413). For the 16 people with hours in both groups, the corresponding within-person difference was **1.029** (0.643 to 1.386). After shuffling the seconds within each minute the group difference was 0.023 (−0.020 to 0.067).

The timing result describes how relative amplitude values clustered in these selected EEG excerpts. It cannot identify suppression, explain grade assignments or demonstrate performance in a clinical setting.

## Measurements

We averaged usable minutes within each hour for timing measures. The absolute level control used the median amplitude over usable seconds in an hour. For all measures we then averaged hours within person and grade group, followed by an equal-weight mean of people in that group. A person with four eligible hours and one with a single eligible hour each had one vote within a group.

Grade 1 contributed 41 people, 104 hours and 6,203 minutes. Grades 2–3 contributed 27 people, 53 hours and 3,170 minutes. Sixteen of the 52 distinct contributors appeared in both groups. This primary contrast compares two partly overlapping group means. The paired comparison below is restricted to those same 16 people in each group.

| Measurement | Grade 1 | Grades 2–3 | Difference with 95% interval |
| --- | ---: | ---: | ---: |
| Adjacent pairs above random expectation, per minute | 1.972 | 3.065 | 1.093 (0.768 to 1.413) |
| After one shuffle per minute, per minute | −0.011 | 0.013 | 0.023 (−0.020 to 0.067) |
| Observed minus shuffled, per minute | 1.982 | 3.052 | 1.070 (0.753 to 1.383) |
| Median amplitude, µV | 13.999 | 8.010 | −5.989 (−8.221 to −4.090) |

The shuffle preserves the number of quiet seconds. Its contrast was close to zero. Absolute amplitude also differed, so the observed timing contrast cannot establish that continuity alone determined the grades. We calculated differences before rounding.

| Sensitivity analysis | Grade 1 people | Grades 2–3 people | Shared people | Difference in pairs per minute with 95% interval |
| --- | ---: | ---: | ---: | ---: |
| Within the same people | 16 | 16 | 16 | 1.029 (0.643 to 1.386) |
| Smallest original hour number | 36 | 14 | 0 | 1.206 (0.695 to 1.698) |
| All 60 minutes usable | 40 | 27 | 16 | 1.130 (0.789 to 1.469) |
| 200 Hz acquisition group | 22 | 18 | 12 | 1.137 (0.757 to 1.508) |
| 256 Hz acquisition group | 19 | 9 | 4 | 1.001 (0.363 to 1.700) |

Grade 4 was summarized separately because of potentially low temporal contrast. The five contributors had 12 hours and 702 usable minutes. Mean excess was 1.397 pairs per minute (0.897 to 1.883). The five-person group sits exactly at the release threshold. Its estimate is particularly uncertain.

We resampled the same 53 people as intact units 10,000 times across all estimates. Every comparison retained all draws. The separate grade 4 mean was undefined in 50 draws lacking a contributor, leaving 9,950. The prespecified minimum was 9,500. We verified bootstrap indexing against multiplicity weights and reproduced all 28 reported means or differences and intervals with a separate inclusive-quantile calculation. These are descriptive intervals without multiplicity adjustment.

## Source verification and coverage

Both source tables agreed with all 169 waveform members and with each other on the overlapping fields. The archive matched the byte count, MD5, member CRCs and directory entries. Its SHA-256 was `6e92f7436bbca9a203a8d8c30e207fd210c3ee19a43374688ac49b08e0d8949f`. The acquisition streamed the input without retaining raw files on disk. Each standard EDF header and payload supported exactly 3,600 seconds. The files lack independent EDF+ clock annotations, so the check cannot detect gaps removed before export.

- At 200 Hz, 29 people contributed 96 hours. The recorded reference code C3-C4 represents the documented average of C3 and C4. At 256 Hz, 24 people contributed 73 hours with FCz reference.
- Eight selected inputs supplied 1,091,174,400 scalar observations over 608,400 seconds. Six bipolar differences reuse those observations. They do not add independent samples or participants.
- Of the 608,400 seconds, 37 reached a digital limit, 1,139 contained a constant input and 1,101 contained a constant bipolar trace. These flags overlapped. Their union excluded 1,176 seconds and left 607,224 available.
- We dropped all 65 affected clock minutes. No remaining minute tied at the quiet cutoff. All 169 hours retained at least 45 complete minutes. The analysis used 10,075 of 10,140 minutes, or 3,627,000 bipolar-channel seconds. Five people contributed to grade 4, and people can appear in other grade groups.

## Meaning and controls

Each one-second value is the median of six bipolar root mean square amplitudes in the 1–30 Hz Fourier bins. We selected the 12 lowest seconds in each complete minute. A run of three creates two adjacent pairs. The expected count in a random ordering is 59 × 12/60 × 11/59 = 2.2. Subtracting this expectation gives a range from −2.2 to 8.8 pairs per minute. A fixed 12 quiet seconds makes the measure insensitive to a common change in gain. It cannot estimate absolute low-amplitude burden.

The researchers selected one-hour excerpts with relatively few artifacts. Gaps between those excerpts are unknown. The two experts resolved their grades jointly. The public tables provide only the resulting consensus. Continuity was one grading attribute alongside amplitude, frequency, sleep–wake cycling, symmetry and other features. The hourly grades cannot label individual seconds or isolate the effect of any one attribute.

The acquisition groups had different sampling rates and references. Subtracting channels with a shared reference removes that common term, but cannot account for other hardware, recording or participant differences. Flat signals and digital extremes can reflect genuine low activity as well as poor contact. Other artifacts can escape these checks. This study addresses one neonatal unit and carries no clinical or individual interpretation. Do not add these people to totals from other datasets as if cross-study independence had been established.

## Reproduce the two stages

The [frozen plan](CORK-CONTINUITY-PLAN.md) was published at `ceee196c4114fc428c4ba659b040aa814b557955`. Use CPython 3.12 and NumPy 2.3.5. Work in a private directory outside the project, web roots and synchronized folders. The public summary contains no file identifiers, individual measurements, labels or free text.

### 1. Signal acquisition with network access

[Source reader](../scripts/cork_source.py) and [waveform measurement](../scripts/cork_acquire.py). Supply a fresh private directory. This stage retrieves two checksum-verified CSVs and streams the entire 1,645,625,204-byte EDF ZIP from Zenodo. The script runs one network request at a time and writes no raw EEG. A failed download, ZIP check, clock mismatch, repeated waveform or coverage error prevents generation of the hourly file. No partial archive is eligible.

```sh
umask 077
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
mkdir -m 700 "$CORK_PRIVATE"
python scripts/cork_acquire.py "$CORK_PRIVATE"
```

The acquisition output `hours.json` contains private, keyed hourly summaries. Keep it and both CSVs outside the repository. Neither the exported report nor the browser requires these files.

### 2. Offline aggregate replay

[Replay script](../scripts/cork_continuity.py) and [checks](../tests/test_cork_continuity.py). The optional gate verifies the original hourly file fingerprint and independently recalculates the aggregate and bootstrap intervals. This stage performs no waveform processing and never fetches data.

```sh
export CEREBRO_CORK_SUMMARIES="$CORK_PRIVATE/hours.json"
python scripts/cork_continuity.py "$CEREBRO_CORK_SUMMARIES"
python tests/test_cork_continuity.py -v
node --test tests/cork-continuity.test.mjs
```

The [aggregate evidence](../web/lib/cork-continuity-evidence.mjs) preserves source hashes, denominators, the analysis rule, withheld estimates and intervals. The browser validates the counts and identities and checks the SHA-256 of the compact JSON download against `fb393fc39ca8cff91dda3969731d0dc4714f016ed1c63480fb4a299832440371`.

## Attribution

John M. O’Toole, Sean R. Mathieson, Fabio Magarelli, William P. Marnane, Gordon Lightbody and Geraldine B. Boylan. *Neonatal EEG Graded for Severity of Background Abnormalities*, [Zenodo 2.0, DOI 10.5281/zenodo.7477575](https://zenodo.org/records/7477575), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Scientific Data descriptor](https://doi.org/10.1038/s41597-023-02002-8). This analysis derives new aggregate measurements, timing controls and uncertainty estimates from the public release.
