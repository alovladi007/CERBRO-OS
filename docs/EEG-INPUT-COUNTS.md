# Counting human EEG channel values across four public datasets

On 29 December 2026 the four datasets below accounted for **5,439,499,424 EEG channel values**. A value means one recorded channel at one sample time, before quality exclusions. The count describes the size of the processed inputs. It cannot tell us the effective sample size of an experiment, how many unique people the platform has studied, how much data is still stored, or how well a model generalizes.

| Source scope | Recording units in scope | Values in scope | Values already counted | Values counted once |
| --- | ---: | ---: | ---: | ---: |
| [EEGMMIDB, Schalk, PhysioNet v1.0.0](EEG-RELIABILITY.md) | 1,526 recordings | 1,780,056,064 | 0 | 1,780,056,064 |
| [Cork, O’Toole et al., Zenodo v2.0](CORK-CONTINUITY-RESULTS.md) | 169 one-hour excerpts | 1,091,174,400 | 0 | 1,091,174,400 |
| [CHB-MIT, Guttag, PhysioNet v1.0.0, original study](CHB-SIGNAL-RESULTS.md) | 44 recordings | 491,288,576 | 0 | 491,288,576 |
| [CHB-MIT monitoring extension](CHB-EXTENSION-STATUS.md) | 213 of 473 planned recordings | 2,121,078,784 | 316,774,400 | 1,804,304,384 |
| [Sleep Telemetry, Kemp, PhysioNet v1.0.0](SLEEP-TELEMETRY-VIEWER.md) | 44 nights | 272,676,000 | 0 | 272,676,000 |
| **Combined input count** | | **5,756,273,824** | **316,774,400** | **5,439,499,424** |

Every recording contributes once within a source release. No cross-repository identity linkage was attempted. Dataset-specific attribution, versions, permissions and limitations are in the linked reports. The inventory excludes other collections, mouse voltage recordings, sleep feature tables, secondary montages, time windows, ratings, repeated fits and generated perturbations.

## Counting sleep recordings

In the [two passes through Sleep Telemetry](SLEEP-TELEMETRY-VIEWER.json), both readers agreed on the calibrated values in all complete 30-second epochs from 22 people. Each of 45,446 epochs contributes 3,000 samples per channel at 100 Hz. The EEG count includes all complete epochs, including those removed later for amplitude, movement or missing labels. The horizontal eye channel contributes **136,338,000 EOG values**, reported separately. Incomplete groups at the ends of the nights contributed 430 seconds outside this comparison. The viewer, [stage analysis](SLEEP-CHECKPOINT-RESULTS.md) and [decoder perturbations](EDF-DECODER.md) all reuse the same underlying recordings. Neither extra passes nor additional assays add new inputs. Sleep Cassette is outside this count.

Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet, [DOI 10.13026/C2X676](https://doi.org/10.13026/C2X676), ODC-By 1.0.

## Where overlap enters

EEGMMIDB has two native sample rates. The count sums seconds at each native rate across the disjoint run groups, then multiplies by 64 recorded channels. The baseline, imagery and other task analyses reuse those files. In Cork, eight input channels contributed 96 hours at 200 Hz and 73 hours at 256 Hz. Six derived bipolar leads reuse those same measurements.

The original CHB-MIT benchmark used 14 development recordings from seven people and 30 evaluation recordings from 15 other people. The [extension procedure](../scripts/chb_extension.py) checks the original results and includes those same 30 evaluation files exactly once. They represent 154,675 seconds at 256 Hz on eight channels, or 316,774,400 values.

There are two equivalent ways to count CHB-MIT. Start with 44 files and add the 183 additional recordings, or start with 213 verified extension files and add the 14 development files. Both give **227 distinct recordings, 14,770,591,744 EDF input bytes and 2,295,592,960 selected channel values**. The byte count covers complete files. The channel count covers the selected signals.

The [public extension snapshot](CHB-EXTENSION-COVERAGE.json) preserves the exact output of the two matching default exports. A verified snapshot describes denominators. It does not contain interim detector results. The sample and byte counts come from the [documented acquisition totals](CHB-EXTENSION-STATUS.md). Observed sample counts and clock-based eligibility are distinct quantities even where the total seconds agree. There are still 260 missing extension recordings. No extension sensitivity, alarm burden or clinical conclusion follows from these counts.

## Reproduce or select a scope

In **Research laboratories → Study inventory**, open **Count recordings once**. The five checkboxes recalculate the contribution and any overlap. In particular, the full 213 recordings count when the extension alone is selected. **Export selected counts** saves only that scope. **Export inventory** includes all five scopes. Deselect Sleep Telemetry to reproduce the [earlier four-scope count](EEG-INPUT-COUNTS.json) of 5,166,823,424 values. Exports without Telemetry retain their original format and byte order.

From the root of this release, use the standard-library command below. The calculator checks exact public input hashes and parses data literals without executing the web application. It can reproduce the [complete export](EEG-INPUT-COUNTS-WITH-TELEMETRY.json), select any nonempty subset, or compare the exact unedited browser export from standard input.

```sh
python3 -I -B scripts/eeg_input_counts.py
python3 -I -B scripts/eeg_input_counts.py --include benchmark extension
python3 -I -B scripts/eeg_input_counts.py --verify < docs/EEG-INPUT-COUNTS-WITH-TELEMETRY.json
python3 -I -B scripts/eeg_input_counts.py --verify < docs/EEG-INPUT-COUNTS.json
python3 -I -B scripts/eeg_input_counts.py --verify < eeg-input-counts.json
node --test tests/signal-coverage.test.mjs
```

The full export SHA-256 is `cd0a0d81b3fef2ed7a1aa443921e615e6d1331e43e781e88f69e8102b15456bb`. The earlier export SHA-256 remains `36dd5c25cf1b2550920fe4944d88d56ce09f2e1aaf09ad11fa10d6578c47fee6`. All 31 nonempty combinations are checked independently. This is an arithmetic check of published evidence. It does not re-read private recordings or authenticate a new data acquisition.
