# Mouse current-clamp forecasting

In **Research laboratories → View mouse benchmark**, compare the models, export
coefficients and results, and run an offline synthetic waveform through either fit.
This research tool forecasts voltage shape in mouse slice recordings. It does not
decode behavior or establish performance on EEG, humans or clinical tasks.

## Sources and scope

| Published DANDI release | Material | Files | Reported IDs | Sweeps | Role in the original experiment |
| --- | --- | ---: | ---: | ---: | --- |
| [Kim et al., 001544](https://doi.org/10.48324/dandi.001544/0.260827.1410) | Ventral pallidal neurons | 44 | 21 | 750 | Development |
| [Howard et al., 000292](https://doi.org/10.48324/dandi.000292/0.220708.1652) | Layer 5 cortical neurons | 11 | 11 | 155 | Separate study |

Both version records explicitly declare CC0-1.0, open access and house mouse.
The two studies share a recording type and compatible sampling rates. This
pipeline permits these releases only. Additional studies need a new license,
species, method and access review and updated tests. No restricted or human
data enters this pipeline. The OpenNeuro review process remains separate.

The downloader checks the release, all 55 asset records and membership against
the committed lock before fetching any NWB bytes. The lock pins asset and blob
IDs, sizes and SHA-256 digests. Each file is verified again before parsing.
The 287,994,176 bytes of recordings stay outside the source tree. Storage use
may vary by filesystem. Public metadata and aggregate coefficients are in Git.

## Reproduction

Use a fresh Python 3.12 environment. Choose a new directory outside this
repository for the public data. Only the first two commands need network access.
The downloader refuses changed releases and corrupt existing files.

```sh
python -m pip install numpy==2.2.6 h5py==3.15.1
python scripts/dandi_public.py /tmp/cerbro-public-mouse
OPENBLAS_NUM_THREADS=1 python scripts/mouse_forecast.py /tmp/cerbro-public-mouse > /tmp/mouse-model.mjs
cmp /tmp/mouse-model.mjs web/lib/mouse-model.mjs
python -m unittest discover -s tests -p 'test_mouse_forecast.py'
node --test tests/mouse-forecast.test.mjs
```

An exact comparison is appropriate on the same numerical stack. Different BLAS
builds can change floating-point last digits. Inspect deviations before accepting
any new output. The report fingerprint covers the original Python JSON bytes
between the export assignment and terminating semicolon. Browser JSON exports
reformat numbers, so compare parsed values or use the source module to verify
that fingerprint. Do not execute downloaded model code to validate it.

## Method and audit findings

* Use only CurrentClampSeries voltage responses. Discard contiguous trailing
  NaN padding (13,000 samples across three sweeps). Reject internal gaps,
  infinities, duplicate raw traces, invalid rates and constant sweeps.
  Retain 23,296,308 finite samples before downsampling. Average consecutive
  pairs at 20 kHz for 10 kHz bins. This simple filter can leave aliasing.
* Take a 40-bin history ending at t every five bins. Subtract the last value
  from the preceding 39 samples and from each target at t+5 and t+20. Fit
  two ridge regressions with penalty 0.00001 on the mean second moments.
  Prediction adds the weighted differences back to the last value. Only past
  samples are needed, with no stimulus, ID, study or future sample as input.
* In 000292 the voltage conversion factors include 1e-12 and 0.001.
  Use scale-independent loss without inferring absolute physical voltages.
  Divide squared residuals by the variance of the sweep, average across
  windows, then sweeps within each group, then groups, and take the square root.
  The same normalization applies to the last-value baseline. Sweep scale sets
  loss weights only. Neither model parameters nor normalization statistics are
  fitted to the test groups for the original external evaluation.
* Leave one group out at a time, keeping all its files together.
  The 4,029,685 overlapping windows are correlated. Use the 21 reported IDs in 001544.
  [Howard et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC9664072/) report
  11 cortical cells from five mice. The 11 NWB IDs in 000292 identify recordings.
  Group them by the five distinct local session dates as a proxy. The dates
  do not establish animal identity. This v2 analysis supersedes the first
  recording-ID comparison and changes both weighting and validation folds.
  For the separate study, percentile intervals resample five dates in paired draws
  10,000 times with seed 20261212. Small samples limit precision.

| Evaluation | 0.5 ms reduction in error | 2 ms reduction in error |
| --- | ---: | ---: |
| Original, leave one ID out on 001544 | 17.45% | 9.32% |
| Original, frozen transfer to 000292 | −111.84% | −7.76% |
| Exploratory first-half calibration on 001544 | −161.34% | −82.28% |
| Exploratory first-half calibration on 000292 | −244.10% | −163.42% |
| Exploratory pooled, leave one group out on both | 3.33% | 8.35% |

Negative reductions mean higher error than carrying forward the most recent
sample. Transfer intervals were [−219.36%, −26.46%] and [−33.73%, 6.47%].
The follow-up calibration fit a separate model on the first half of each sweep
and scored only its second half, with no windows crossing the boundary. Its
baseline and scoring interval differ from the original experiment.

The pooled analysis followed inspection of the transfer failure. It used both
studies for development. The packaged pooled coefficients fit all 26
groups. Its cross-validation metrics come from separate held-out folds. A new,
independently sourced third study with verified animal linkage is needed to
assess generalization. Keep the last-value baseline and the original negative
results in any comparison. No clinical inference or automatic promotion.
