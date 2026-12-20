# Second external test of the frozen imagery models

We know the PhysioNet and Graz scores. We inspected Cho archive metadata,
the first MAT layout and sample timing, and the sensor ordering in the
[MOABB reader](https://github.com/NeuroTechX/moabb/blob/develop/moabb/datasets/gigadb.py).
No Cho data have been scored yet. The results of this study cannot retroactively
change either earlier endpoint.

Use the 52 MAT files from [Cho, Ahn, Ahn, Kwon and Jun (2017), GigaDB](https://doi.org/10.5524/100295)
and the [study description](https://doi.org/10.1093/gigascience/gix034).
Exclude questionnaires, personal attributes, overt movement and coordinates.
The class streams tile trials by side, so reconstructing cue history from
their order would leak the answer. No such model is permitted here.

* Keep the identical PhysioNet fitting people, local power model and spatial
  filter bank from the [Graz protocol](EEG-TRANSFER-PROTOCOL.md).
  Evaluate spontaneous performance only in the sense of zero calibration.
  The task is instructed. No interpretation as spontaneous action is intended.
* Validate the source clock (512 Hz), class length, marker spacing (7 s),
  68 channels and two-second fixation. The first marker is at index 1023 on the
  first inspected recording. Take the first two seconds of each block for
  baseline and [2.75,4.75) seconds for response relative to the block start,
  allowing one sample difference between nominal onset and marker. No crossing
  a trial boundary or preprocessing across labels. Use the same independent
  per-window mean removal, periodic Hann and bands as the earlier studies.
* Exclude both classes' respective voltage and EMG-associated bad trial
  indices provided in MATLAB (one-based, union within class), and apply the
  original 1 to 300 microvolt local amplitude rule to pre and post windows.
  Report counts, including people with fewer than 20 accepted trials on
  either side. Require at least 30 eligible people. Restrict both methods
  and controls to the same retained trials. Stop on unsupported schema.
* Primary metric is the spatial post-cue classifier's mean person-balanced
  accuracy. Compare to pre-cue spatial and both local versions. Report
  confusion and paired conditional intervals as in the earlier protocol.
  Use a two-sided sign-flip null for primary scores centered at 50% (99,999
  draws, seed 744, plus-one correction, symmetry assumption). Report paired
  source and target person refit bootstrap for the spatial versus local
  difference (10,000 replicates, seed 743) as for Graz.
* EMG diagnostic. Compare the four EMG channels alone before and after cue
  using per-channel log10 variance of two-second windows, floor 1e-12,
  standardized ridge penalty 10 trained on all other eligible Cho people
  and held out by participant. Never use EMG in the transferred features.
  This within-study diagnostic is not a transfer model or evidence of compliance.
* To quantify how sensitive transfer is to which people enter training,
  fit on random subsets of 5, 10, 20, 30, 40 and 50 of the 60 eligible source
  people, without replacement. Use nested prefixes of the same random order
  for each of 2,000 repeats (seed 745). Score each model on all eligible
  people in each external cohort separately. Report medians and central 95%
  ranges across training subsets, not confidence intervals for new patients.
  Do not use the results to select a training subset.
* Record source byte sizes and ETags, independently pin SHA-256 and check
  private reduced caches before scoring. No private records, EEG, EMG, fitted
  parameters, or per-person results in Git. Downstream data are research only.
