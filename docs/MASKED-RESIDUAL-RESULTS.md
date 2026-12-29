# Correcting a missing EEG sensor estimate

The nonlinear correction did not meet the [predeclared criterion](MASKED-RESIDUAL-PLAN.md). Its average post-cue error on the disjoint bipolar montage fell by 1.51% relative to linear ridge. The participant interval on the difference included zero and two of five folds worsened. Keep ridge as the simpler reference for this use.

## Findings

All 60 neural fits completed. Each used one training fold complement, a two-second window, a montage and one of three seeds. We held out 12 people in each of five folds and never mixed their trials into that fold's training data. This is still an analysis of the same 60 development participants. It does not use the separate 43-person test split.

| Window and inputs | Ridge MSE | Ensemble MSE | Corrected minus ridge | 95% paired interval | People improved |
| --- | ---: | ---: | ---: | ---: | ---: |
| Post-cue, disjoint bipolar, primary | 0.1656801 | 0.1631795 | −0.0025005 | −0.0085343 to +0.0029320 | 33/60 |
| Post-cue, original sensors | 0.0117005 | 0.0118643 | +0.0001638 | +0.0000034 to +0.0003600 | 25/60 |
| Pre-cue, disjoint bipolar | 0.1585302 | 0.1568407 | −0.0016895 | −0.0069678 to +0.0030463 | 30/60 |
| Pre-cue, original sensors | 0.0110979 | 0.0112012 | +0.0001033 | −0.0000381 to +0.0002619 | 30/60 |

Error is the mean squared difference in log standard deviation of each half-second block. Each trial contributes four target blocks per sensor, with two target sensors. We average over trials within a participant, then weight the 60 participants equally. The correction is the mean of three final network predictions added to ridge. All intervals condition on these fits. Repeating the same participant under several conditions does not increase the number of independent participants.

In the primary setting, fold differences were +0.0064724, +0.0033595, −0.0002335, −0.0136492 and −0.0084519. Lower loss favors the correction. The original electrode result and other secondary comparisons are descriptive. They were not separately adjusted for multiplicity. This experiment did not assess speech, movement decoding, a diagnostic outcome or a general-purpose pretrained model.

## Controls

On the primary montage after cue, the training mean gave 0.6077468 MSE. Rotating the visible sensors together to another trial of the same person increased ridge error to 0.2609131 and corrected error to 0.2527021. The rotation preserves some participant information. The small advantage over ridge was larger in that control than in the aligned condition. A reduction cannot, by itself, establish learned physiologic coupling. The original screening procedure also saw each full trial before masking.

The two earlier linear reports reproduced exactly on the restored source. The new experiment rechecked all 12 historical errors across two windows and two montages, then reconstructed each terminal network with separate float64 matrix operations. The maximum absolute prediction discrepancy was below 1.44 × 10⁻⁷. The 10,000 paired resamples used the same whole-person indices across comparisons. A frequency-weighted calculation checked each resampled difference.

## Reproduce

Use the CPU versions in [the aggregate](../web/lib/masked-residual-evidence.mjs). The protocol was published in `be702f0a35293d9096c5936e15a459568f0b69f4` before fitting. The [training script](../scripts/masked_residual.py) reads the same verified private imagery EDF cache and ordered training arrays as the [linear experiment](MASKED-EEG-RESULTS.md). The work directory must be outside the checkout. Use a fresh directory and separate files for logs.

```sh
set -e
umask 077
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
mkdir -m 700 "$WORK/fits"
python scripts/eeg_training_cache.py stage "$IMAGERY" "$WORK/dev.npz"
python scripts/eeg_training_cache.py verify "$WORK/dev.npz"
python scripts/masked_residual.py "$IMAGERY" "$WORK/dev.npz" "$WORK/fits" "$WORK/timing.json" > "$WORK/study.json"
python scripts/masked_residual.py "$IMAGERY" "$WORK/dev.npz" "$WORK/fits" "$WORK/check.json" --verify-only > "$WORK/replay.json"
cmp "$WORK/study.json" "$WORK/replay.json"
```

The initial run took 621 seconds and peaked at 439,352 KiB resident memory on the shared Linux runner. The verification pass took 84 seconds and peaked at 394,700 KiB. It read all 60 saved checkpoints, repeated the source and baseline checks and reproduced the full output byte for byte. These are observations on one machine and include data preparation. They do not predict throughput on other hardware.

The operator log covers per-fit runtimes, input checks and state digests. Keep the training arrays, checkpoint files and log private. A local digest can detect disagreements with retained evidence. It cannot establish independent authorship. Compact sorted Python JSON SHA-256 was `caf8097934038cc49b1e1dfc489971cadfe1d0e9b36d4e20989a0ce552abc9ab`. The browser exports compact JavaScript JSON with its own digest `37f99d58bea41687f6ae5a71a9f138d1ce0150aff7dec44ba5620db24f720d47`. The key ordering and number serialization differ.

Uses information from Schalk G (2009), [EEG Motor Movement/Imagery Dataset 1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, ODC Attribution 1.0.
