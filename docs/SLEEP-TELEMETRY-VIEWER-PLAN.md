# Verify Sleep Telemetry records in the browser reader

The [Telemetry analysis](SLEEP-TELEMETRY-PLAN.md) already has a known cohort and aggregate result. The original local recording viewer accepts only Sleep Cassette. Before changing that viewer, freeze an engineering test for a second layout. Can the same application read ten-second records without exchanging channels, losing a sample, shifting a stage or changing which epochs pass the original filters?

Use Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/). Use only the existing authorized local Telemetry cache and the official release checksum index with SHA-256 `1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf`. The public browser allowlist can contain published checksum pairs. Do not distribute files, session names, identifiers, example traces, intermediate digests, fitted weights or predictions.

## Pass and stop rules

1. Identify 44 exact public pairs, two nights per study code across 22 codes, using the existing release index. Verify both files by SHA-256 before interpreting their contents. Reject cross-pairs and unknown files. Never select a layout from a filename. Preserve the existing 153 Cassette pairs. Check both lists for reuses. No download, external upload, new model, trial selection or inference about identity.
2. Read just the first three 100 Hz channels in their published order, Fpz-Cz, Pz-Oz and horizontal EOG, with their own reported physical calibrations. Require the clocks to match and only contiguous full triples of ten-second records for Telemetry. Group three records in the browser by addressing the original bytes directly. Compare with the existing Python reader that rebuilds a separate 30-second EDF payload. Discard less than 30 seconds only at each recording end and count that loss. Use no time correction or padding.
3. Require exact equality on every night for a SHA-256 over all calibrated float64 samples in little-endian epoch, channel, time order including excluded epochs. Compare all reference stage codes under the study mapping, retention flags, amplitudes and within-night counts independently. Keep stages 3 and 4 separate for display. Pool them for comparison with the study. An unknown or movement rating takes precedence over the inclusive 1 to 1,000 µV span check with 1e−9 µV tolerance. An unscored gap cannot disappear when moving through the trace.
4. As a second numerical check select first, middle (zero-based floor of half the count) and last retained epochs per night. Compute all 36 log powers and shares using the existing Welch procedures. Require absolute error at most 1e−11 plus 1e−10 times the absolute SciPy value per feature. No sampling of nights. Validate three distinct epochs in all 44. Use no comparison of fitted stages, sensitivity or clinical decision.
5. Require the existing totals of 45,446 complete epochs, 430 trailing seconds, 2,672 unknown labels, 83 movement labels, 2,856 amplitude exclusions and 39,835 retained epochs. Check the five retained reference stage counts against the published row sums. The 409,014,000 calibrated values include a third EOG channel. They reuse the Telemetry nights, so keep them separate from any EEG-only total.
6. Run twice in fresh processes using one night at a time and compare complete aggregate bytes. Include generated record-order, incomplete-tail, incorrect-pair and transition tests. Exercise navigation, cancellation and local processing separately in Chromium using a verified private pair if available. Stop at any disagreement, preserve the first failure and report incomplete coverage. Browser behavior and the independent Node execution of the browser reader are distinct checks.

## Frozen references

| File | SHA-256 |
| --- | --- |
| `scripts/sleep_cassette.py` | `56fdce25473fa44e28e839c489c35477501491a8da4e86fba924e6aa4fa4cf0a` |
| `scripts/sleep_telemetry.py` | `5728458959d8e89b4bb24f5519f36061c4fbf86aa8d4151eaa7a531aea5883eb` |
| `web/lib/sleep-telemetry-evidence.mjs` | `8d5d799c300d5b7c104927ede0406a0de0a8079f712ea33c0a4f2b8ba28dc990` |
| `web/lib/signal.mjs` | `bd902f88dbfbf19dc8ff854a5a1eb37e72ec162308d83795e8e7605814c8b050` |

Preserve the original Python procedures. Use the locked Python 3.12 environment, Node 24, CPU-only and no network. Only the human-reviewed aggregate and the code may be included in the review branch.
