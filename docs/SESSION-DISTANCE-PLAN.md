# Does EEG predict which repeat scans differ most in fMRI?

## Question and prior knowledge

Suppose a person has three paired resting EEG and fMRI measurements.
Can the **relative sizes** of the three differences in EEG connectivity
improve predictions of the corresponding fMRI differences beyond a
baseline that knows which session positions are compared?

Freeze this plan before calculating new distances or testing the prediction.
This is an exploratory reuse of the Wirsich release. The earlier
[prediction study](CONNECTOME-RESULTS.md), [repeatability estimates](FMRI-REPEATABILITY.md),
[signed edge differences](CONNECTOME-CONTRASTS-RESULTS.md),
[session forecasts](STATE-REPLAY-RESULTS.md) and [donor study](STATE-DONORS-RESULTS.md)
are known. The signed difference model gave no clear within-person
improvement. Two modalities could nonetheless both change substantially
between the same scans, even on different connections or in opposite
directions. That motivates this distinct question. A result here cannot
change the earlier findings or supply an independent cohort.

This is a concurrent, held-person prediction of three **relative
distances**. EEG from all three acquisitions of the held person is
available to the predictor. All of that person's fMRI is withheld until
scoring. No attempt is made to identify people, reconstruct images,
predict individual edges or forecast a future visit.

## Pinned data and roles

Use only the authorized local copy of the processed full-duration Desikan
connectomes from Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
[NeuroImage 2021](https://doi.org/10.1016/j.neuroimage.2021.117864).
Credit the source and mark this analysis as a new transformation of its
released connectivity estimates. No additional recordings, metadata,
alternative durations, other atlases, downloads or external linkage.

Require the original private directory outside the source tree and
the nonsymlink regular file `eeg-fmri_connectomes_desikan.zip`,
33,881,215 bytes, publisher MD5 `def75312aec82a0520b255889235d413`
and SHA-256 `b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346`.
Require exactly the four members named
`eeg-fmri_connectomes_desikan_scrubbed_GROUP.mat`, with GROUP equal to
`64Ch1_5T`, `64Ch3T`, `64Ch7T` or `256Ch3T`. Stream only
`eeg-fmri_connectomes_desikan_scrubbed_64Ch3T.mat`. Never extract it.
The other groups have 46 single-session people in the prior inventory.
Their measurements play no role in this test.

Verify the [earlier reader](../scripts/state_replay.py) and the
[separate streaming checks](../scripts/connectome_contrasts.py)
against the following SHA-256 commitments. Check the source archive,
protocol, operator and supporting artifacts before and after the analysis.

| Path | SHA-256 |
| --- | --- |
| `scripts/connectome.lock.json` | `5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c` |
| `scripts/state_replay.py` | `4e74f1628c988dfad9e263d70e33d836953639a2a8d39bedb949a486922b3ccc` |
| `scripts/connectome_contrasts.py` | `b11d218909e879f01ab1a1403bdee200e560dc80b23bad537483ddb4105302c3` |
| `scripts/contrast_statistics.py` | `bb6b6ca2251a80c317ae031f568e86aa64ae4c13f360769ff997fe7506995d6e` |
| `scripts/connectome_study.py` | `31d747988f20c9ef7bcd3690468986d2f48978f6c56470cb5a953ee0f05f44e9` |
| `scripts/connectome_sessions.py` | `dbfced9b8a73e99f4d04f833876bb482f0cd2f8a3cf47cc88d80ba0039a32b79` |
| `scripts/connectome_fetch.py` | `f9a96ef9edd0ce1b12cb780650590bff5505e9ab4dea65a3ff025f257f757f9c` |
| `scripts/physionet_fetch.py` | `ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee` |
| `scripts/graz_fetch.py` | `48507d2382438a5ac26fae417aedf8b744382667a72f32035e05827d3913371d` |
| `docs/FMRI-REPEATABILITY.md` | `9ba36d8dfb6fd436ea7d15c4e2cc71bd7b4d4dab3db3c4bef9aa5eec1b0bdf71` |

Require 26 distinct nonempty identifiers and 75 sessions in the
64-channel 3 T group, with distinct nonempty session labels within
person. Verify the atlas, method roster, five bands in release order,
finite nonconstant vectors, 68 regions and 2,278 undirected edges per
vector. Check for exact duplicate fMRI vectors and duplicate concatenated
EEG vectors across the 75 sessions. Independently compare keys, order,
session counts, all fMRI vectors and the alpha imaginary-coherency vectors
from the two readers. Use release order throughout. It does not establish
chronology, elapsed time or identical scheduling across people.

Before restricting the cohort, compute the mean within-person squared
difference for each modality across all 26 people, averaging all unordered
pairs within each person first. Require agreement within 0.0000000051
with the published rounded values 0.04249738 for fMRI and 0.00050851 for
EEG. The three people with two sessions each supply one pair apiece to
this check only. A single pair has no relative ordering to predict.
Use all **23 people with exactly three sessions** for the new analysis.
That gives 69 scans in each modality and 69 dependent pairs. The three
pairs share sessions and the normalized distances sum to three. The
unit of splitting, weighting and uncertainty is the person.

## Measurements

Within each person, keep the three unordered pairs in position order
(1,2), (1,3), (2,3). For each pair, take the mean squared difference
over all fMRI edges. Separately compute the mean squared difference of
the five concatenated EEG imaginary-coherency (`cohi`) bands in the
order delta, theta, alpha, beta, gamma. Each band has the same number
of edges. Use the supplied scales without thresholds or learned weights.

Divide the three distances for each person and modality by **their own
three-pair arithmetic mean**. Call the resulting EEG triple X and fMRI
triple Y. No fMRI value enters X. A value of one means typical distance
for that individual across these three comparisons. This removes overall
differences in distance scale between people. It deliberately cannot
measure whether a participant's scans were unusually variable in absolute
terms. Require finite, nonnegative distances and each normalizing mean
above 10⁻¹⁴. Keep flat triples if the normalizing mean is positive.

## Held-person comparison

For each of the 23 people hold out the complete triplet. Train only on
the other 22, with whole-person weights w equal to one in the original
analysis. Let x̄ and ȳ be the three-coordinate weighted training means for
EEG and fMRI. Fit a single signed scalar slope

```text
b = Σ wᵢ (Xᵢ − x̄) · (Yᵢ − ȳ) / Σ wᵢ ||Xᵢ − x̄||²
```

Use these three predictions for the held person's Y.

1. **Position only** predicts ȳ. This active comparator allows a recurring
   difference between specific positions in the released arrays.
2. **Position plus EEG** predicts ȳ + b (X − x̄). Only the held EEG
   triple enters this prediction. Allow negative slopes and predictions.
   Do not clip, rescale, select bands or tune any model.
3. **Equal distance** predicts (1,1,1). This checks the value of even
   knowing the release positions.

For each method average squared error over the three coordinates, then
equally over people. The **primary result** is one minus mean error
for position plus EEG divided by mean error for position only. Positive
gain favors EEG. Also report the absolute difference in mean errors
(position only minus position plus EEG), the two gains over equal
distance, the three mean errors and the number of people with lower,
tied or higher error after adding EEG. Use an absolute tie tolerance
of 10⁻¹². Report the mean training slope and counts of positive, tied
with zero and negative slopes across the original folds.

For a descriptive ranking check, compare the position pair with largest
predicted distance to the pair with largest observed distance. Include
all coordinates within 10⁻¹² of each maximum. For maximizing sets P and
O give credit `|P ∩ O| / (|P| |O|)`. This is expected credit under
independent uniform tie breaking. Report total fractional credits out of
23 for all three methods and the counts of actual and predicted ties.
The equal-distance prediction always receives one third per person.
This secondary check cannot replace the primary squared-error result.

## Uncertainty and falsification

* **Whole-person bootstrap.** Use NumPy Generator with PCG64 seed
  3905121. Draw 23 integer indices from [0,23) with replacement for
  each of 10,000 draws. Redraw only draws with fewer than three distinct
  people, recording their count. Stop after 100 such rejections. Keep
  paired modalities and array positions together. Use multiplicities
  as weights. For every distinct held person remove **every copy** from
  training and refit all training terms. Average the held squared errors
  using the original draw multiplicities before taking the ratio.
  Give linear 2.5th and 97.5th percentile intervals for the primary gain,
  the absolute difference and the three mean errors. These are approximate
  conditional intervals given this single acquisition group and complete
  triplets. Bootstrap training sets have fewer distinct people. No
  independent-fold or independent-edge standard errors.
* **Order-preserving negative control.** Independently initialize PCG64
  seed 3905122. Generate 19,999 successive uniform permutations of 23
  indices with `Generator.permutation(23)`. Reassign intact EEG triples
  across people, leaving fMRI fixed and preserving positions inside
  each triple. Allow fixed points. Refit all folds on the reassigned
  pairs for each permutation. Hold out one reassigned pair at a time.
  This tests whether the actual pairing helps beyond shared positional
  patterns. Report the null mean, linear 2.5th, 50th and 97.5th
  percentiles, count at least the observed gain minus 10⁻¹² and
  plus-one upper-tail fraction with denominator 20,000. The reference
  assumes exchangeable people within this complete-triplet group.
* **Pattern sensitivity.** Repeat the held-person comparison replacing
  squared distances by one minus Pearson correlation across edges within
  each pair. For EEG compute this separately for each band then average
  the five distances equally before normalization. Require nonzero
  centered norms. Clamp a correlation to [−1,1] only for numerical
  overshoot of at most 10⁻¹². Repeat the bootstrap with the same draws.
  Report as descriptive only, without a second permutation test. This
  check removes sensitivity to per-map offsets and positive scale factors.
* To describe a consistent predictive gain in this exploratory replay
  require a positive lower bootstrap endpoint for the primary gain,
  positive point gain over equal distance and primary permutation upper
  tail at most 0.05. Otherwise report that this screen did not pass.
  Keep all unfavorable and uncertain results. A failure does not show
  equivalence or an absence of relationships in other populations.

## Verification and stops

Use binary64 throughout. In every fold require the training slope
denominator divided by three times the total training weight to exceed
10⁻¹⁴. Require both comparator mean squared errors averaged over people
to exceed 10⁻¹⁴ in the observed analyses and every draw. No
fallback slope, exclusions for model fit or extra resampling. Stop on
failed controls, missing inputs, nonfinite numbers, discrepancies, wrong
support or violated precision or resource limits. Record a general reason
only and require a separate dated plan before changing the analysis.

Verify direct pair distances against the norm and dot-product identity,
and correlation distances against half the squared distance between
centered unit vectors. Check the unit row means and normalization under
common rescaling of each person's original distances. Independently
compare the vectorized calculation against explicit held-person loops
with direct training centering for both original analyses, the first 32
bootstrap samples and the first 32 permutations where applicable. Check
predictions, losses, slopes and scores wherever computed. Require absolute
agreement within 10⁻¹⁰ plus 10⁻¹⁰ times the absolute reference value.
Check the original predictions again after changing only that held
person's fMRI targets. Their predictions must remain unchanged.

Use generated controls before private scoring. Include a shared positional
pattern with no additional EEG benefit, perfect cross-modal coupling,
opposing changes, repeated copies of a held person, tied maxima, zero
normalizers, a rank-deficient training set and altered or incomplete
source structure. Confirm that a common permutation of the three
positions leaves scores unchanged when applied to everyone and both
modalities. Check that a mismatch does not silently become a correct match.

Run in two fresh sequential isolated Linux processes with CPython 3.12.16,
NumPy 2.3.5, SciPy 1.17.0 and one numerical thread. Disable bytecode
writes and network access. Require less than 180 MiB peak process RSS
and at most 180 CPU seconds per run. Emit only sorted, two-space indented
UTF-8 aggregate JSON with a final newline, at most 16 KiB and no nonfinite
numbers. Require both successful runs to match byte for byte. Record the
published protocol commit, source credit, input and method digests,
environment, denominators, controls and limits. Keep identifiers,
session labels, arrays, individual predictions and losses, training and
draw records, paths and diagnostics out of exports and public Git.

## Interpretation boundary

Shared head motion, scan quality, retained sample duration, preprocessing
or other acquisition conditions could make both modalities vary together.
The position baseline controls only an average pattern by release
position. It cannot identify or eliminate visit drift. Session labels
alone supply no timing information for this analysis. A positive result
could reflect common artifact. It would establish neither a neural
mechanism nor accuracy for a new center, a later visit, an imaging
quality decision or a clinical use.
