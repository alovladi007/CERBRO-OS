# Can a model follow a visual cue instead of an instruction?

**No recordings were acquired or analyzed for this implementation.** The checks below use generated controls only. [The earlier Graz sensitivity analysis](GAZE-PROTOCOL.md) used EOG, and the lateral cue indicated the requested hand. This separate [offline Python analysis](../scripts/gaze_eeg_audit.py) accepts simultaneous optical gaze and EEG from a study that independently varies the visual cue and requested side. It requires distinct development and held participants.

The primary contrast is **held instruction accuracy using EEG and gaze minus accuracy using gaze alone**. A positive difference measures incremental prediction given the recorded gaze summaries. It cannot prove neural origin or rule out other eye effects, motion, visual processing or task order. The target is an instruction. Neither this analysis nor its clock checks establish voluntary intent, clinical performance or physical [device qualification](DEVICE-QUALIFICATION.md).

## Generated controls

Run the standard-library checks without recordings, downloads or a browser.

```sh
python -I -B tests/test_gaze_eeg_audit.py -v
```

Each generated full-support example has 10 development and 10 held codes with 18 scheduled trials each. The same idealized signal rule is repeated across codes. These deterministic numbers check the software, with no claim about a person or instrument.

| Generated pattern | Fit with all six cells, held EEG instruction accuracy | Fit only on matching directions, then test matching | Test opposite | Test central |
| --- | ---: | ---: | ---: | ---: |
| EEG amplitude and gaze both encode only the visual cue | 50% | 100% | 0% | 50% |
| EEG amplitude encodes the instruction, gaze encodes the cue | 100% | 100% | 100% | 100% |

For the second example, adding EEG to gaze changes held instruction accuracy by +50 percentage points. A separate missingness fixture has 198 scheduled held trials, eight invalid pairs and 15 otherwise complete pairs from a person who fails the coverage requirement. Exactly 175 pairs contribute to the model comparison. Tests also reject participant reuse, EOG substituted for optical gaze, changed assignments, timing faults and exposed input files.

## Study design and private use

Use only approved, de-identified research recordings. Arrange the instructed side independently of a visible lateral distractor or central cue. For each person, randomize equal numbers of trials across both instructed sides and all three physical cue positions. The instruction may itself supply predictive information. Document its channel, onset and relation to the measured cue before recording. Central means no lateral direction in the measured cue. It does not establish a completely uncued task.

Freeze one shared EEG and eye-tracking setup, preprocessing, optical calibration and quality rules, task timing, acquisition settings, event order and participant assignments before viewing outcomes. Retain approval, calibration and timing evidence in controlled local storage. A participant must use one globally unique, stable random key across all inputs. Keep any correspondence with real identities separate. The program cannot detect the same person using two distinct keys or verify authentic acquisition, approval, optical calibration, randomness or hardware latency.

Commit the exact header line, **including the final LF**, to your private protocol before acquisition. Use that earlier SHA-256 when reviewing the finished file. A hash calculated only after viewing results cannot verify advance planning. Keep the source hash, participant keys, event times and protocol private.

On Linux, use an absolute canonical path outside this repository, a regular file owned by the current user with one link and mode 0600, and its owned parent directory with mode 0700. The input limit is 512 MiB. Use a new destination for each analysis.

```sh
umask 077
set -C
python -I -B scripts/gaze_eeg_audit.py "$PRIVATE/paired.jsonl" \
  --origin operator-declared-local --design-sha256 "$FROZEN_HEADER_SHA256" \
  > "$PRIVATE/review.json"
```

For generated fixtures use `--origin generated-control` and the matching header. The script reads one line at a time, requires matching source declarations and makes no network requests. Exit 0 means complete, 2 means insufficient paired support with all estimates withheld, and 1 means the input was rejected. Keep failures and check the JSON status before interpretation.

Output includes the source declaration, code fingerprint, design, aggregate counts and aggregate accuracy for complete studies. It omits codes, filenames, source or schedule hashes, pulse values, model coefficients, signals and row predictions. Each displayed performance estimate requires at least ten eligible held people and ten eligible development people. Exclusion reasons affecting one through four people in a split are individually hidden as JSON null. Overall totals and scheduled-cell counts can still reveal small differences. This is a local review tool. Keep reports private and assess disclosure risk before any authorized release.

## Exact input format

Use plain UTF-8 JSON Lines, one object per line with LF terminators, no extra fields, duplicate keys, blank lines or trailing records. The [test generator](../tests/test_gaze_eeg_audit.py) is a complete generated example. Times are nonnegative integer microseconds relative to each device’s own session start and at most 100 billion. Never include a wall-clock date, name or serial number.

### First line

The maximum size is 1 MiB. Include every field listed here.

| Field | Value |
| --- | --- |
| `schema` | `cerebro-gaze-eeg-private-v1` |
| `origin` | `generated-control` or `operator-declared-local` |
| `authorized` | JSON true attesting that local processing is authorized |
| `reference` | EEG recording reference `average`, `linked-mastoids` or `Cz` |
| `design` | Exactly the configuration below |
| `people` | Array of 20 to 100 planned people, at least ten per split |

```json
{"eegHz":128,"eegChannels":["C3","C4"],"eegUnit":"uV","eyeHz":60,"eyeMethod":"optical","eyeAxes":["horizontal","vertical"],"eyeUnit":"degrees","clockUnit":"us"}
```

Each person object has exactly `participant`, `split` and `schedule`. Use `p-` followed by 16 random lowercase hexadecimal digits, select `development` or `held`, and supply an ordered array of 18–300 pairs. Each pair is `[instruction, cue]`. Instruction is `L` or `R`. Cue is `L`, `R` or `C`. Each of the six cells must have the same number of planned trials for that person.

### Remaining lines

Process people in header order. For each, provide one synchronization line and exactly one trial line per scheduled entry, each up to 65,536 bytes. Preserve missing trials explicitly.

1. A synchronization object has `participant` and `pulses`. Supply 4–600 pairs of independently observed shared hardware reference pulses `[eegUs, eyeUs]` in increasing order. Maximum spacing in EEG time is 120 seconds. The first and last pairs define an affine eye-to-EEG clock map with at most 500 ppm scale deviation from unity. Every unused interior pulse must align within 2 ms. All trial windows must be bracketed.
2. A trial object has `participant`, `slot`, `triggerUs`, `eeg` and `eye`. Slots start at 1 for each person. Trigger time is the visual event on the EEG clock. Triggers must be at least 3.010 seconds apart and 1.505 seconds inside the pulse endpoints.
3. Each modality is null if missing, or an object with its own `participant`, `slot`, `triggerUs` and `samples`. Identifiers and slots must agree. The EEG trigger matches exactly. The independently observed eye trigger must map within 3 ms of it.
4. Samples concatenate the windows [−1.5, −0.5) and [0.5, 1.5) seconds relative to the EEG trigger. Give 256 EEG triples `[eegUs, C3, C4]` and 120 optical triples `[eyeUs, horizontal, vertical]`. Retain actual sample timestamps. Both values must be finite numbers within ±1,000,000 or both null to record an unavailable pair. Include every scheduled sample position. The mapped grid tolerance is 1.5 ms for EEG and 4 ms for gaze. A malformed or misaligned trial stops the entire review.

## Pair checks and estimates

Require all EEG samples and 1–200 µV peak-to-peak per channel in each window. Require at least 54 of 60 paired gaze samples per window within ±45 degrees of the calibrated center on both axes. Missing gaze samples are omitted from the means. No signal is imputed. A failed modality or window excludes the entire trial from every comparison. Exclusion categories overlap. Keep people with at least two complete pairs in **each** of the six cells. All models share the same eligibility and paired observations.

EEG predictors are four log powers. Demean each one-second channel, apply a periodic Hann taper and sum squared Fourier magnitudes for integer bins 8–12 and 16–24 Hz separately. Divide by 128² and apply a floor of 10⁻¹² before taking natural logs. Optical predictors are mean horizontal and vertical angles. These summaries can miss rapid eye movements and other artifacts. Thresholds are fixed analysis choices, without device-specific validation.

Standardize on development rows only using equal participant weights, equal cell weights per person and equal trial weights per cell. Ignore predictors with weighted standard deviation at most 10⁻⁸. Regress the balanced ±1 label on these standardized features with a fixed ridge penalty of 0.1 on the mean squared error scale. Use the right class at scores of zero or higher. The design balances the training target, giving a zero intercept. No tuning or calibration uses held people.

- **Instruction** compares separate post-cue EEG, gaze and combined models, two pre-cue timing controls and a fixed cue-following rule that selects right on central trials. The measured cue and instruction never enter trained predictors.
- **Directional cue** predicts physical left versus right across both requested hands. The central condition has no side and is excluded here.
- **Aligned training** estimates instruction models from matching directions alone. Test those same fitted models separately on matching, opposite and central cues in the held people. The paired opposite-minus-matching contrast reveals sensitivity to mapping reversal.

Average within-cell accuracy, then cells, then held participants equally. Each target has equal representation, so this is balanced accuracy over the design. Paired differences and 95% percentile intervals use 2,000 shared resamples of complete held participants, seed 7485. Intervals condition on fitted models and retained people. They omit uncertainty from development selection and acquisition.

`scheduledBounds` separately gives worst and best possible accuracy across all planned held people in that panel. Count every unscored trial, including all trials of excluded people, as wrong and then correct. Use planned denominators and equal participant weights. These bounds expose missingness sensitivity. They do not quantify retraining uncertainty or recover missing observations.
