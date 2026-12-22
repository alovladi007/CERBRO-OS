# Sleep cassette EEG and eye-channel validation

Protocol before feature extraction or scoring. The checksum index, a sample
header and corresponding annotation layout were inspected. This evaluates
retrospective agreement with technicians, never a clinical diagnosis.

## Corpus and integrity

Uses information from Bob Kemp (2013), [Sleep-EDF Database Expanded v1.0.0](https://doi.org/10.13026/C2X676),
PhysioNet, [ODC-By 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/).
See [the corpus description and citations](https://physionet.org/content/sleep-edfx/1.0.0/),
Kemp et al., IEEE TBME 47, 1185–1194 (2000) and Goldberger et al., Circulation
101, e215–e220 (2000). No endorsement implied.

Take all 153 public Sleep Cassette PSG and hypnogram pairs only. Exclude Sleep
Telemetry. Require 78 participant groups using the published filename scheme.
Verify index SHA-256 1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf
and every file digest. Verify recording identifiers by the matched file prefixes,
check clocks and annotation alignment, never export headers or unaggregated
measurements. Use private temporary storage and only local computation.

## Retained epochs

Use 30-second epochs of Fpz-Cz, Pz-Oz and horizontal EOG, sampled at 100 Hz.
Require matching start clocks, calibrated physical units and complete epochs
with a single label. Exclude unknown, movement or uncovered windows. Map
Rechtschaffen–Kales 3 and 4 to one deep-sleep class. Preserve W, 1, 2 and R
separately. These are historical ratings, not modern rescoring. Require finite
waveforms and peak-to-peak span from 1 to 1000 microvolts inclusive for each
of the three channels. Report losses. Do not trim long wake periods using
test labels in the primary analysis. Do not use night, age, participant,
file order, clock time or previous labels in signal models.

For each of the three channels use Welch power density with a periodic Hann
window of 400 samples, 50% overlap and constant detrending. Integrate power
in [0.5,4), [4,8), [8,12), [12,16), [16,30), [30,45) Hz. Use six log10
powers (floor 1e-12) and six fractions of their sum per channel.

## Validation

Order participant codes by the hex digest SHA-256 of the ASCII string
`cerbro-sleep-v1|SC4ss` with ss replaced by the two release digits. Assign
rank modulo five as held-out fold. Keep both nights together. Require all five
classes in each training and test partition. No tuning or label smoothing.
Predict each retained epoch out of fold with four fixed ExtraTrees classifiers
(150 trees, sqrt feature selection, minimum leaf 10, balanced classes,
seed 817, no bootstrap). Compare both EEG leads together
(primary), EOG alone, EEG plus EOG and a recording-progress control (the
fractional position at the center of the epoch within the recording). Both
EEG leads are midline derivations. EOG can carry brain activity as well as eye
movements. Importance of this control does not imply artifact separation.

Use macro F1 of the pooled five-class out-of-fold confusion as primary outcome.
Report per-class recall, precision, F1 and support, accuracy, balanced accuracy,
Cohen kappa and confusion. Resample participants with replacement (10,000
draws, seed 818) retaining nights together for conditional percentile intervals
and paired macro F1 differences. Cross-validation training sets overlap.
The intervals describe the fixed predictions and do not account for refitting.
As a secondary analysis only, restrict each recording to the first through
last scored sleep epoch plus 30 minutes of wake context at either end,
before signal rejection, and rescore the same predictions without refitting.
This label-dependent subset cannot be constructed prospectively.

The released group is demographically narrow. Long wake periods, nonclinical
recordings and legacy scoring limit applicability. Do not expose records,
night summaries, weights or individual predictions. No new sleep-stage
annotations or medical recommendations are offered.

## Implementation record

The intake encountered one PSG with 60-second EDF records. The reader now
splits each signal into two consecutive 30-second windows within those
records before combining channels. Record durations do not affect any
feature or inclusion rule. Both layouts were checked against MNE. The
feature commitment at `e624c65ced9ba84514b8a06031c6c83c15c72bd4` preceded
model training.

The first process completed one fold before the host stopped it for
memory use. No performance scores were calculated. We restarted from
the beginning using batches of ten trees and the identical random
seed stream. Probabilities are summed in the original order before
division by 150. A generated regression test requires bit-for-bit
equality with a single ordinary forest. The optional resume flag saves
only local intermediate predictions in the operator's private cache.
Use a clean run for independent reproduction.

## Local waveform inspection

Download an original Sleep Cassette PSG and matching Hypnogram EDF directly
from PhysioNet. In the Sleep and Circadian Neuroscience Lab, choose the two
files together. **Verify and open** checks the pair of SHA-256 digests against
the pinned release and verifies the clock and signal layout. The viewer keeps
the files in a worker on this device. It does not save the measurements to
history, upload them or run a clinical classifier. **Clear recording** and
navigation away from the page terminate the worker.

The initial window is the first rated sleep epoch. Use the stage menu for
the first occurrence of a rating, or step by epoch or stage transition.
The original stage 3 and 4 ratings remain separate in the viewer. Only
the study groups them. All three channels determine whether a window passes
the amplitude screen. The power table uses the selected signal. A zero
band sum has no defined share. Zero-power windows fail the signal check.

### Reproduction checks

Use [the pinned Python environment](../scripts/requirements-transfer.txt)
and Node 22 or later. Use an operator-only directory outside the source
tree. The acquisition script verifies each download, retains derived
measurements privately and discards raw files. To check the readers,
also place the two unmodified files for at least one pair in the same
private directory with the original release names.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1
P="$HOME/cerebro-transfer"
mkdir -p "$P"
python scripts/sleep_cassette.py "$P/sleep"
python scripts/verify_sleep.py "$P/sleep"
python scripts/verify_sleep_js.py "$P/sleep"
python scripts/sleep_study.py "$P/sleep" > "$P/sleep.json"
```

In the implementation check, MNE and the release parser agreed on all
samples across three signals in 4,916 epochs from two pairs. The JavaScript
reader agreed on every mapped epoch label. All 684 spectral features from
19 windows matched SciPy within the test tolerance. The browser test
accepts `SLEEP_PRIVATE` pointing to a directory with both example pairs.
The generated digest map can be reproduced with
`python scripts/sleep_pairs.py "$P/sleep/index"`.

### Recovery on smaller machines

The earlier ten-tree batching reduced peak memory but the shared host
continued to interrupt some fits. The optional streaming command reads
one fold and feature group at a time and saves numeric probability sums
every five trees. It validates the original ordered input digest before
training. A generated regression test interrupts the classifier after
35 trees and requires exactly the same probabilities after resumption
as the ordinary 150-tree classifier. It also tests rejection of a changed
fold identifier or corrupted class sums.

```sh
python scripts/sleep_batches.py "$P/sleep"
python scripts/sleep_study.py "$P/sleep" --resume > "$P/sleep.json"
```

Repeat the first command after an interruption. For the final summary
the second command checks input and cache digests and recomputes the
grouped confusion metrics. Keep these files in operator-only storage.
A digest detects accidental changes and cannot establish who generated
a cache. Use a clean directory for independent replication.
