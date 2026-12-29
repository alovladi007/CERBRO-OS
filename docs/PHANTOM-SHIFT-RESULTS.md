# Head-phantom transfer and fault controls

**Startup correction reduced Walking root mean squared error (RMSE) from 1,632.48 to 15.51 µV, yet 14,102 of 51,200 channel measurements still exceeded the adjusted limits.** Every unmodified Walking window triggered the offset test. It failed to isolate the affected channel in all 12 injected step windows. These findings argue against using the residual threshold alone to diagnose hardware failure.

The [frozen plan](PHANTOM-SHIFT-PLAN.md) specifies a second analysis of the existing replay kit. The [machine-readable result](PHANTOM-SHIFT-RESULTS.json) includes the full limits, per-channel and per-window summaries, control counts, provenance and numerical environment. The [original browser replay](../web/lib/phantom-replay.mjs) remains unchanged.

## Matched transfer comparison

The study used three 30-second measured segments, four ActiveTwo scalp outputs A1–A4 at 512 Hz, totaling 184,320 measured channel samples. The programmed source waveform was identical across conditions. The fit used only Brain and the limits used only Eyes. The same Walking excerpt had been studied previously, so the new comparison is exploratory.

The original 30-second comparison reproduced the published weights, limits, peaks and 15,360 excesses per Walking channel. In the second comparison, each recording contributed five seconds to estimate its own initial mean residual and 25 seconds to measure performance. The raw and adjusted approaches each used separate Eyes 99th-percentile absolute-error limits from the matched 25-second span. Their excess counts therefore compare two procedures with different limits.

| Condition | Raw RMSE (µV) | Adjusted RMSE (µV) | Raw excesses | Adjusted excesses |
|---|---:|---:|---:|---:|
| Brain, fit | 6.55 | 8.06 | 0 | 1,378 |
| Eyes, limit selection | 697.18 | 6.93 | 512 | 512 |
| Walking, transfer | 1,632.48 | 15.51 | 51,200 | 14,102 |

All excess counts use 51,200 measurements per row. The adjustment degraded Brain RMSE. In Walking it reduced average error considerably while leaving 27.54% of measurements over the adjusted Eyes limits. The five successive Walking windows had 3,207, 2,879, 2,485, 2,623 and 2,908 exceedances among 10,240 channel measurements each. The 1% excess rate in Eyes follows from choosing limits there.

| Walking output | Startup offset (µV) | Adjusted Eyes limit (µV) | Adjusted RMSE (µV) | Excesses out of 12,800 |
|---|---:|---:|---:|---:|
| A1 | +2,073.68 | 21.95 | 12.59 | 991 |
| A2 | +654.23 | 16.49 | 15.76 | 3,700 |
| A3 | +543.41 | 15.49 | 19.48 | 5,841 |
| A4 | +2,369.26 | 14.40 | 13.25 | 3,570 |

Startup correction assumes a synchronized reference and a usable initial segment. A constant shift present during startup can vanish from the adjusted residual. The raw offsets must remain available for review.

## What the digital controls identify

Each of 22 scenarios changed a fresh copy of Walking between seconds 10 and 25. The classifier received only the predicted and measured signals. It used five-second windows, excluding 16 leading samples from each for common delay support. The shape test centered each window, compared with 18 known alternatives and required strictly positive improvement over identity. The Eyes selection rule yielded a shape threshold of zero µV². The separate DC test flagged a channel when the absolute window mean of its adjusted residual exceeded its largest value in Eyes.

| Digital change | Scenarios | Altered windows | Exact class and channels | Wrong channel set | Shape flags | DC flags |
|---|---:|---:|---:|---:|---:|---:|
| Swap fluctuations between two channels | 6 | 18 | 18 | 0 | 18 | 18 |
| Delay by 16 samples (31.25 ms) | 4 | 12 | 12 | 0 | 12 | 12 |
| Increase gain to 1.5× | 4 | 12 | 12 | 0 | 12 | 12 |
| Hold at startup mean | 4 | 12 | 12 | 0 | 12 | 12 |
| Add +100 µV after startup | 4 | 12 | 0 | 12 | 0 | 12 |

The shape test localized the exact dynamic change and channel set in 54 of 54 altered windows, with zero shape flags on the five unmodified windows. All 54 also triggered the DC test. For a step, successful localization required only the injected channel to trigger the DC test. In all 12 step windows an incorrect channel set was flagged. There were no additional missed flags or wrong shape classes under the protocol definitions.

The unmodified Walking windows already triggered the DC test on two or three channels in every window. All 44 pre-change and recovery comparisons agreed with the unmodified classifications. The zero-change sham reproduced all five original windows. Adding +100 µV to each channel separately from the beginning left adjusted residuals unchanged to numerical tolerance and produced the same classifications in all 20 comparisons. A persistent offset is therefore a blind spot of this adjustment.

The injected waveforms reuse the same short recording and use the same digital transformations as the candidate library. These are controlled checks at known magnitudes. They establish neither detection rates on unseen faults nor physical causes. The channels, samples and windows are dependent. There are no independent device replicates from which to estimate uncertainty. Serial number, firmware, reference instrument, acquisition settings and external acceptance limits remain unverified. Physical qualification would require a registered device and independently acquired synchronized sessions.

## Check a Walking recording locally

Open **Engineering → Phantom transfer checks**. Switch the measured condition or digital change to inspect the denominators, five-second windows and control outcomes. **Export published aggregate** saves the exact JSON shown here. The verification section can check a saved copy against the original bytes. Reformatting JSON changes its digest.

Selecting the original `Walking.npz` runs a separate [JavaScript calculation](../web/lib/phantom-shift-audit.mjs) locally. It verifies the recording digest through the original reader, reproduces the original results and checks the matched comparison at the channel and window level. It independently recomputes template scores using a running central moment of each residual and reruns all 22 perturbations, four persistent offsets and the sham. This process uses the published Brain coefficients and Eyes limits. Only the Python analysis below independently refits the model and calculates new limits. The app never saves waveform arrays, filenames or replay state to a project.

The optional JavaScript test uses Node.js 24 with support for raw DEFLATE decompression.

```sh
PHANTOM_NPZ="/private/path/Walking.npz" node --test tests/phantom-shift.test.mjs
```

## Reproduce and verify

Use the exact private `Cerebro-Phantom-Replay.zip` outside the checkout. The [reader](../scripts/phantom_shift.py) checks the archive and member digests, decodes numeric arrays without pickle and executes no kit code. No network access is needed. The released run used Python 3.12.16 and NumPy 2.3.5 with a single numerical thread.

```sh
set -eu
umask 077
: "${PHANTOM_SHIFT_KIT:?set the absolute path to the original private ZIP}"
export PHANTOM_SHIFT_KIT
python scripts/phantom_shift.py "$PHANTOM_SHIFT_KIT"
python -m unittest discover -s tests -p 'test_phantom_shift*.py' -v
```

The [test suite](../tests/test_phantom_shift.py) checks injected timing, frozen limits, startup invariance, strict thresholds, signed channel changes, report arithmetic and optional full-kit reproduction. With the original archive it independently recalculates the residuals from the published coefficients and checks every channel’s error and excess count. Two runs produced byte-identical JSON in the recorded environment. Different numerical libraries can produce small floating-point differences.

| Identifier | Value |
|---|---|
| Published protocol | `be942e320ca44607834281fcbcc9f1c399e053e4` |
| Protocol SHA-256 | `2b8773e01e32155a4ad6a7264d9c8f9416d8764cbe60c38929f4b6834cf0bea7` |
| Kit SHA-256 | `45f28b897fafb1c7e6733b582eafa2ee35f5793eca251ee555786a60d1c55dbe` |
| Result SHA-256 | `22574c8c32da93210cbb88aeca860881095c9732746a5334f5f9ae9638863edf` |

Data from Downey RJ and Ferris DP, [OpenNeuro ds004784 v1.0.4](https://doi.org/10.18112/openneuro.ds004784.v1.0.4), CC0. Original study [Sensors 2023, 23, 8214](https://doi.org/10.3390/s23198214). These additional analyses were performed independently.
