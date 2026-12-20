# Cross-center prediction from simultaneous EEG and fMRI

Plan before scoring. Only layout, atlas names, dimensions, missingness and duplicate
checks were inspected. This independent secondary analysis uses the public
[Wirsich et al. collection, Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit the
[original NeuroImage paper](https://doi.org/10.1016/j.neuroimage.2021.117864).
The published between-modality association motivates a stricter question.
Can an EEG-based prediction beat a training-average fMRI connectome for a
person at an unseen imaging center? A second question is whether getting the
pairing right matters, after accounting for the center.

## Cohort and repeated measurements

* Pin all five archives by published MD5 and observed SHA-256. Expect 16, 26,
  9 and 21 people respectively in 64-channel 1.5 T, 64-channel 3 T, 64-channel
  7 T and 256-channel 3 T. Names repeat between centers. Use the center and
  source participant key together. Read both modalities from one session
  structure. Average repeated sessions within person in the released scale.
  Require 121 full sessions and 72 people. For the duration check require
  72 records. Never count repeated sessions or alternate parcellations as new people.
* Use the authors' row-major upper triangles (no diagonal) in atlas order.
  Require 68 or 148 regions, 2,278 or 10,878 finite edges, matching EEG/fMRI
  lengths and nonconstant vectors. Stop on duplicate subjects within site,
  repeated fMRI vectors or changed inputs. Do not infer missing edges.
  Use the full Desikan set and five-band imaginary coherency (cohi) as primary.
* This is a study of released functional connectivity estimates. No raw images,
  source reconstruction, motion regression, BOLD preprocessing or independent
  check of the authors' identities or registration is claimed.

## Prediction and null

1. Leave an entire acquisition cohort out at a time. Predict its fMRI edge
   vectors from the five concatenated EEG bands. Standardize each input edge
   with the training mean and population SD (floor below 1e-10 to one).
   Form K = XXᵀ / feature count on scaled features. Fit multi-output kernel
   ridge using K + I and training-centered outputs, then add the training
   mean back. No feature selection or tuning. Compare to training mean.
   Test observations cannot change scaling, the intercept or weights.
2. Primary score is relative reduction in edge MSE versus the mean predictor.
   Average losses within participant, then within cohort, then equally over
   four cohorts, before forming the ratio. Report both losses and the gain by
   cohort. Also report the within-vector Pearson correlation for both methods.
   A high correlation with the mean can arise from shared anatomy.
3. Permute assignment of EEG to fMRI independently within each center 99,999
   times (NumPy seed 2721), preserving all sessions and bands of a person.
   Refit all folds for each permutation including permuted training pairs,
   with the same assignment wherever a given cohort appears. Test the primary
   gain in the upper tail, including ties with tolerance 1e-12 and plus-one
   correction. This tests exchangeability of pairing within center, not
   superiority to the mean or a clinical use. Use a participant bootstrap
   stratified by center for conditional 95% intervals (10,000 draws, seed
   2722). Keep held-out predictions fixed for this interval. Only four
   centers were observed. Do not generalize the interval to unseen centers.
4. Secondary checks repeat the model on the other atlas and on the matched
   duration (298.5 second) subsets. On full series also try orthogonalized
   and uncorrected amplitude envelope correlation. Compare single bands.
   Run reverse prediction from fMRI to five-band EEG. Compare true pairing
   against the exact average across all wrong pairings within the same test
   center. A gain over mismatched pairs can coexist with a loss to the mean.
   Treat all these as descriptive, without selecting a result to replace
   the primary endpoint.
5. Show fMRI and alpha EEG group mean matrices with equal weighting of centers
   after within-person averaging. Show individual-center summaries only at the
   group level. Do not expose embeddings, fitted models, individual scores,
   identities, participant vectors or identification tools. Record archive,
   analysis and software provenance. Check predictive mathematics independently.
