# Human EEG and cardiac evidence

**Finding.** On the [fixed Pz analysis](HUMAN-EEG-PROTOCOL.md), the classifier
identified 16 of 35 before-session and 20 of 35 after-session recordings.
Balanced accuracy was 51.4% with a 44.3–58.6% conditional bootstrap interval
and a within-person swap p of 0.4644. An always-before rule scores 50%.
None of the 15 exploratory timing tests survived the additional across-model
Holm adjustment. Treatment efficacy, disease status, sleep staging and motor
decoding are outside this experiment.

## Reproduction and provenance

Use [Paul Andrew Frewen et al., EMN-2, Borealis V2](https://doi.org/10.5683/SP3/EM7LQJ).
The public dataset record identifies a CC0 1.0 release. Check that the release
and planned use are still appropriate. The associated manuscript by Timothy
Pong, Zhongjie Bao and colleagues describes consent and Western ethics review
(protocol 128365). The deposited proof references a different draft DOI. This
analysis uses the released EMN-2 record and its analysis scripts, independent
of acceptance or publication status. Treat the recordings as sensitive.
Keep inputs outside Git and web roots. Run on a private research machine.
The downloader is specific to this public release. The separate BIDS review
process still applies to OpenNeuro data.

Python 3.12, NumPy 2.3.5 and SciPy 1.17.0 were used locally. Allow over 2.2 GB.
Use a fresh private destination. The fetch stage needs network access.
The analysis runs offline.

```sh
python scripts/emn2_fetch.py "$HOME/EMN2-private-v2"
python scripts/human_eeg.py "$HOME/EMN2-private-v2/spectra.csv"
OPENBLAS_NUM_THREADS=1 python scripts/emn2_raw.py "$HOME/EMN2-private-v2" > /tmp/emn2-aggregate.json
```

The two original analysis sheets have file IDs 1173509 and 1173556. The
deposited R Markdown (1173688), settings (1173635), README (1173546) and
manuscript proof (1200088) informed interpretation. No source code from the
deposit runs here. The analysis verifies the released file inventory, archive
MD5 checks, unique content, participant/group/time alignment and SHA-256 over
sorted tuples of file ID, source name, size and SHA-256. It verifies bytes
again at processing. The browser imports only [aggregate metrics](../web/lib/emn2.mjs).
The export carries protocol revisions and digests. No identities, questionnaire
responses, raw traces, fitted weights or person-level predictions are shipped.

## Two different scientific questions

The study's group-by-time comparison asks if change in the real stimulation
arm differed from change in the sham arm. On the deposited Pz table, we
excluded flagged rows as in the authors' code and used complete pairs
(23 real, 12 sham). With two time points, the interaction F equals the
squared pooled two-sample t on participant changes. We also report the
unequal-variance Welch result and its interval in the export.

| Pz band | F(1,33) | Unadjusted p | Holm p across six |
| --- | ---: | ---: | ---: |
| Theta | 5.982 | .0200 | .1197 |
| Alpha | 4.723 | .0370 | .1460 |
| Lower alpha | 4.985 | .0325 | .1460 |
| Upper alpha | 3.589 | .0670 | .1460 |
| Beta | 4.608 | .0393 | .1460 |
| Low gamma | 5.199 | .0292 | .1460 |

Lower alpha F is 4.984774 from the CSV. The manuscript gives 4.99.
The cause of the last-digit difference is unknown. The six-band Holm
adjustment is an additional sensitivity check. This is a recomputation of
the released table. The raw branch uses different artifact handling and
cannot establish exact reproduction of the authors' preprocessing.

Our prediction question asks if session timing generalizes to a new person.
We hold out both sessions together, including all associated windows. Only
training observations determine normalization and the ridge fit. Model
selection on these predictions would require new validation data.

| Analysis | Paired people | Balanced accuracy |
| --- | ---: | --- |
| Original Pz | 35 | EEG 51.4% |
| All five positions | 8 | Power 62.5%, covariance 37.5%, quality alone 62.5% |
| Five positions and cardiac | 6 | EEG 58.3%, cardiac 58.3%, both 66.7% |
| Three positions, post hoc | 10 | Power 60%, quality alone 55% |
| Three positions and cardiac, post hoc | 8 | EEG 62.5%, cardiac 56.3%, both 62.5% |
| Deposited Pz and cardiac, post hoc | 29 | EEG 53.4%, cardiac 65.5%, both 63.8% |

The last row uses complete, positive, same-person pre/post RMSSD and SDNN.
The cardiac-only result has raw p .0054, within-trio adjusted p .0162 and
across-15 adjusted p .081. The latter also accounts for the other timing
comparisons but cannot account for every exploratory decision. A separate
scikit-learn StandardScaler and Ridge SVD check reproduced all four summary
confusion matrices. The conditional bootstrap resamples people after fitting.
It omits training variability. The label swaps refit ridge algebraically
and assume exchangeability. Time order and paced breathing may confound
the comparison. With six people there are only 64 distinct swap patterns.

## Recording quality

The [extension and amendments](EMN2-EXTENSION.md) describe the locked steps.
We inspected 2,172,013,102 raw bytes covering 40 paired people. The 6,063,023
sample times are repeated measurements. Files contain 14 or 15 columns with
no header. We used the first five candidate signal columns at 256 Hz and
ignored auxiliary channels. Position-specific correlations against deposited
alpha are descriptive. Electrode mapping and amplitude calibration remain
unconfirmed. Settings split beta and low gamma at 30 Hz, whereas the
manuscript says 31 Hz. We followed the settings. We linearly detrend,
use a Hann periodogram and median log band densities, and compute matrix
logarithms of regularized window covariance as a secondary representation.

Only 1,274 of 5,896 complete windows passed the joint quality screen across
all files. After exclusions and matching, 1,051 windows from eight people
contributed. Independently screening the five positions retained 22, 28,
10, 32 and 31 people respectively. Position 3 is a major bottleneck.
Study flags excluded four people before analysis. We did not select a
threshold to maximize accuracy. A new cohort needs a verified montage and
quality protocol locked before outcome inspection.

## Independent evaluation

Run `python scripts/eeg_replication.py spectra.csv external.csv private.review.json`
offline with research authorization. This command fits the original Pz model
on the 35 complete discovery pairs. It applies the unchanged transform and
coefficients to a separate cohort. No test calibration or tuning is allowed.
The external CSV header must be
`id,Time,channel,theta,lowAlpha,highAlpha,beta,lowGamma` with one Pre and one
Post row per private pseudonym, channel PZ, matching authors' measurement
units and preprocessing. Submit only eligible complete pairs. The current
evaluation handles 10–1,000 pairs. That lower bound is no claim of power.

The private JSON must contain reviewer, laboratory, version, doi, reviewedOn
and expiresOn (ISO dates), sha256 of the exact external CSV, license
CC0-1.0 and protocolCommit 14530d7f2f36c98460fa1a954bb2c58a27cf0e6e.
An authorized reviewer must affirm independentInvestigators, participantsDisjoint,
protocolMatched, privacyCleared, processingCleared and publicReleaseVerified
as booleans. The command rejects the discovery DOI and digest, copied vectors,
duplicate sessions and invalid timing. It cannot authenticate reviewers or
establish independence from a declaration. Confirm provenance, authorization
and cohort separation with the institutions. Keep results private through
release review. No eligible second laboratory was verified in this round.

## Platform review

- The browser's general ML engine now rejects predictors named for outcomes,
  duplicate column names and repeated predictors in training and optimism
  correction. SHAP now uses the same outcome exclusions as training. The
  general workflow still splits rows. Use the grouped research commands for
  repeated measurements. Renamed target proxies require human review.
- The browser route suite loads 23 workspace routes, nine analysis tabs, 12
  research pilots and two evidence views at two widths. Separate flows cover
  offline hosting, project preservation, provenance, twins and the phantom kit.
  Rendering a route does not validate every interaction or scientific method.
- The EMN-2 page caches aggregate results only. No individual data enter sync. No live ingress,
  AWS account isolation, alert delivery, off-site restore, PostgreSQL migration,
  restricted research deployment or clinical validation was exercised.
- The separate CPU simulation `python scripts/neuro_pair_scale.py` uses 4,096
  generated pairs in 512 groups split 384/64/64 for training, validation and
  testing. A held-out validation set selects an epoch. On PyTorch 2.8.0 CPU
  the EEG-to-imaging network MSE was .1439 vs ridge .1463, and reverse MSE
  was .1696 vs ridge .1651. Shifting paired groups increased MSE to 1.9217
  and 1.9349. Synthetic shared latent factors make reconstruction feasible.
  There is no real EEG–MRI validation in this experiment.

## Method references

- [Brookshire et al., leakage in translational EEG](https://pubmed.ncbi.nlm.nih.gov/38765672/)
  motivates participant-level evaluation.
- [Barachant et al., EEG covariance classification](https://pubmed.ncbi.nlm.nih.gov/22010143/)
  motivates a covariance comparison. Our log-covariance ridge method is a
  separate baseline.
