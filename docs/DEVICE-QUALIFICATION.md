# Private review of a device against a bench reference

The [engineering plan](NEUROTECH-DELIVERY.md) calls for a frozen device
definition, synchronized measurements and a separately acquired repeat.
The [qualification library](../web/lib/device-qualification.mjs) implements
a local check of that record. All automated examples are synthetic. **No
physical instrument, serial number, operator or certificate has been
independently verified.** This software cannot issue a qualification,
safety approval or clinical decision.

The [existing registry](../web/lib/twin-revision.mjs) accepts synchronized
triples and checks affine residuals against peak and range limits. Its
export contains full traces. The private workflow below accepts two
separately timestamped streams. It uses the same affine fit and verifies
the later peak and range counts against the existing registry algorithm.
It never reads or writes the registry.

## Sequence

1. Before calibration, document the test protocol, device, reference,
   approved limits, units, acquisition settings and intended stimulus.
   Keep raw files, checksums, approval history and the reference certificate
   in the lab's controlled storage. Use operator codes that remain consistent
   across visits. Do not include patient or volunteer recordings.
2. Use disjoint calibration and validation acquisitions. Fit each channel
   on calibration only and check validation once. Failed calibration or
   validation returns diagnostics and blocks qualification. Revising any
   limits after inspecting results requires a new protocol and fresh data.
3. Freeze the registration after validation. Use one later session or two
   chronological sessions with the same instrument and settings. A later
   visit by the same engineer remains a repeat. For an operator-independent
   check, the second session must declare a different operator from the
   first session, calibration and validation. A new device, reference,
   firmware or setting needs its own registration.
4. Give the reviewer the private inputs separately through authorized lab
   storage. Recompute the receipt on another machine and retain all
   exceedances. Replaying one packet checks arithmetic. Confirming operator
   independence, file authenticity and genuinely separate acquisitions
   requires external evidence.

## Private input contract

Use plain JSON with exactly the named fields below. Times ending in
`At` use UTC with milliseconds, for example `2026-03-04T12:01:02.345Z`.
Identifiers and short descriptions are nonempty strings of at most 128
characters without surrounding whitespace or controls. Keep repeated
equipment objects identical. Object property order is immaterial. Array
order is significant. Use numeric values for readings, rates and limits.

**Registration** is a single object.

| Field | Required value |
| --- | --- |
| `schema` | `cerebro-bench-private-v1` |
| `plan` | Object described below |
| `calibration`, `validation` | Two acquisition objects |
| `frozenAt` | Declared UTC time at or after validation ends |

**Plan** contains the following fields.

| Field | Contract |
| --- | --- |
| `origin` | `synthetic` for fixtures or `operator-declared-bench` for a documented acquisition |
| `approvedAt`, `limitSource` | UTC time no later than calibration start and the private source of external limits |
| `equipment` | Objects `device`, `reference`, `settings` |
| `minSamples` | Integer 3–100,000, subject to the channel budget |
| `channels` | Ordered list of 1–64 channel mappings and limits |
| `timingLimits` | Six fields given below |

In `equipment`, both `device` and `reference` require `model`, `serial` and
`firmware`. The reference adds `certificate`, `calibratedAt` and
`expiresAt`. Each acquisition must fall entirely inside this calibration
interval. The model and serial combination must distinguish the reference
from the device. Settings require `sampleHz` (1–100,000), `referenceUnit`,
`measuredUnit`, positive numeric `gain`, and text `filters` and `montage`.
Settings describe the acquisition, including filtering already performed.
The pipeline applies no additional filtering or gain correction.

Each channel mapping includes its `reference` and `measured` label, inclusive
`gainRange` as a two-element numeric array excluding zero, and nonnegative
`maxOffsetUv`, `peakUv`, `rmsUv`, `trendUvPerSecond`. Supply a positive
`minCalibrationSpanUv` and `minSpanFraction` in (0, 1] to require adequate
reference excitation. A negative gain range allows calibrated inversion.
Use independently chosen engineering limits. This project supplies no
equipment-specific defaults.

**Later sessions** form a separate JSON array of one or two acquisition
objects. Each acquisition, including calibration and validation, has all
of these fields.

| Field | Meaning |
| --- | --- |
| `session`, `operator` | Private acquisition identifier and operator code |
| `startedAt` | UTC origin for both streams |
| `sourceSha256` | Lowercase 64-character SHA-256 of the retained acquisition file or its per-session manifest |
| `equipment` | Complete equipment object from the plan |
| `reference`, `measured` | Each has `channels` in that stream's column order, `unit` and `rows` |
| `markers` | 3–10,000 paired events, each `[uniqueCode, referenceMs, measuredMs]` |

Each stream row is `[relativeMs, value1, value2, …]`. Require 3–100,000
finite rows and at most 120,000 channel values per stream. Use strictly
increasing relative times within one day. Each stream contains exactly
the declared labels once. Reference and device columns may differ in order.
The supported voltage scales and spellings are volts (`V`), millivolts
(`mV`) and microvolts (`uV`, `µV`, `μV`). Convert each to microvolts before
fitting. The declared scale must match the stream, allowing alternate micro
symbols. With [continuous EDF input](../web/lib/edf.mjs), copy only
`channels`, `unit` and `rows` into the corresponding stream. EDF alone
does not establish a common start, paired markers or device identity.

The acquisition interval ends after the last sample in either stream plus
one nominal sample period, rounded up to a millisecond. Intervals must be
ordered and disjoint. Session codes ignore case and compatibility variants
when detecting reuse. A repeated source digest is rejected. The software
does not have the source files and cannot authenticate these declarations.
Identical measured arrays after column alignment and voltage conversion
block a calibration/validation split. At qualification they keep their
scores and flag duplicate content. Reusing a stimulus alone is allowed.

## Timing and failure interpretation

The [clock check](../web/lib/device-timing.mjs) requires these finite limits.

| Timing field | Test |
| --- | --- |
| `maxStepErrorMs` | Largest absolute difference from the nominal sampling period on each clock |
| `maxPairSkewMs` | Largest absolute difference between same-index sample times |
| `maxClockPpm` | Absolute error of each mean period and absolute slope of marker delay against reference time, in parts per million |
| `maxTriggerDelayMs` | Largest absolute event delay |
| `maxTriggerResidualMs` | Largest absolute residual from the fitted delay line |
| `minMarkerCoverage` | Minimum span of markers divided by stream duration on both clocks |

Require nonnegative upper limits. Step and pair limits must each be below
half a sampling period. Coverage lies in (0, 1]. Event codes are unique
within an acquisition. Both event clocks must increase inside their own
recording windows. Delay is measured time minus reference time. The report
includes the signed median, 95th percentile of absolute delay with linear
interpolation, maximum delay and residual. Trigger transport can contribute
to apparent clock drift. No hardware cause is inferred.

Unequal sample counts, insufficient samples or a timing exceedance retain
timing diagnostics and withhold signal scores. No interpolation, realignment,
clock correction or deletion of failed windows is performed. Malformed
times, mismatched instruments or missing evidence reject the packet.

The signal residual is measured voltage minus the frozen affine prediction.
Peak and RMS limits use the original residual. Range violations count even
when the prediction is exact. Each failed index counts once in `failed`,
even when both range and peak limits are exceeded. `firstFailure` and
`lastFailure` are zero-based indices and may bracket passing samples.
RMS, trend and excitation can fail with zero flagged indices. A least-squares
trend against reference seconds and the detrended RMS describe drift. They
never replace the original residual in the acceptance check.

The receipt separates recurring criteria from changes in mean residual
and trend. Positive and negative trend violations are distinct. On identical
reference grids and waveforms it also reports the intersection and union
of failed sample indices and their Jaccard ratio. A zero union has no ratio.
Changed stimuli or unscored signals have no overlap estimate. Recurrence
of one criterion cannot identify the source of an error.

## Local API and disclosure boundary

```js
import {freezeDevice, qualifyDevice, forgetDevice, verifyDeviceReceipt}
  from './web/lib/device-qualification.mjs';

const handle = await freezeDevice(registration);
let receipt;
try {
  if (handle.ready) receipt = await qualifyDevice(handle, laterSessions);
} finally {
  forgetDevice(handle);
}
if (receipt) await verifyDeviceReceipt(registration, laterSessions, receipt);
```

The preview contains aggregate diagnostics. A private in-memory handle
binds the unchanged registration, fit and limits. Cloning the preview
cannot restore a revision. Clearing the handle discards the module's
reference to those inputs and invalidates pending results. The caller
remains responsible for its own copies. No browser storage or network
request is used by the library.

Portable receipts carry ordinal channels, limits, aggregate timing,
residual statistics and failure indices. They omit device and operator
identifiers, dates, channel names, file hashes and samples. Each receipt
uses a fresh 128-bit nonce. Web Crypto computes a SHA-256 commitment over
the version, nonce and complete private registration and session list
with sorted object keys. Replay recomputes this binding and every reported
field. This check supplies neither a signature nor proof of experiment
timing. The public nonce does not provide secrecy. Aggregate measurements
may themselves identify a setup. Review disclosure permissions before
sharing and handle private inputs separately.

No session count in this tool meets the broader physical validation
requirements by itself. The [independent bench plan](INDEPENDENT-VALIDATION.md)
also requires calibrated instruments, repeated tests across units and days,
noise and frequency characterization, external reviewers and signed records.

## Tests

```sh
node --test --test-concurrency=1 tests/device-timing.test.mjs tests/device-qualification.test.mjs tests/device-twin.test.mjs tests/twin-revision.test.mjs tests/recording-replay.test.mjs tests/replay-evidence.test.mjs tests/edf.test.mjs tests/provenance.test.mjs
```

The fixtures include reversed columns, different scales, calibrated
inversion, clock drift, missing samples, sparse failures, opposing signal
trends, repeats, stale handles and changed private inputs. They test the
calculation only.
