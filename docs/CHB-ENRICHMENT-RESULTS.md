# Why the CHB-MIT benchmark contained more events per hour

**Requiring one event-positive file per person was the largest source of enrichment.** The 30 benchmark files contained **1.79 times** the annotated events per hour of the eligible inventory for the same 15 people. Choosing the first files in release order reduced that gap. Selecting only 7.42% of the eligible file time left 111 of 128 annotated events outside the detector evaluation.

The [frozen design](CHB-ENRICHMENT-PLAN.md) was set after the [original detector results](CHB-SIGNAL-RESULTS.md) were known. This secondary analysis combines the verified text inventory with that published aggregate. It reads no waveforms, adds no participants and makes no new individual predictions. See the [full numerical result](CHB-ENRICHMENT-RESULTS.json).

## Comparing file-selection rules

Use the same participant partition and recording criteria throughout. The eligible inventory includes 473 files, 92 of them positive. The selected files represent 6.34% of eligible files, 7.42% of file-clock seconds and 13.28% of events. The 443 unprocessed files include 77 positives. A file clock is a duration from the summary. The original study verified actual decoded durations for the 30 selected files.

| Rule | Files | Positive files | Events | Seconds | Events/hour | 95% participant-mix interval |
|---|---:|---:|---:|---:|---:|---:|
| All eligible files | 473 | 92 | 128 | 2,083,599 | 0.2212 | 0.1207 to 0.3981 |
| Two random files per person | 30 | 6.23 | 9.03 | 151,571.04 | 0.2145 | 0.1080 to 0.4272 |
| Random positive and negative per person | 30 | 15 | 18.01 | 147,249.37 | 0.4402 | 0.3039 to 0.6624 |
| First positive and negative per person | 30 | 15 | 17 | 154,675 | 0.3957 | 0.2907 to 0.5606 |

The middle rows are exact expectations over hypothetical draws, rounded here. The rate divides the expected total number of events by expected total hours. This choice weights exposure time rather than assigning equal weight to each individual rate. “First” follows the release recording list and carries no claim about chronological ordering.

## Separating the effects

| Ordered change | Change in events/hour | 95% participant-mix interval |
|---|---:|---:|
| Allocate two random files per person | −0.00666 | −0.03425 to +0.05188 |
| Require a positive and a negative | +0.22571 | +0.14891 to +0.33213 |
| Select the first qualifying pair | −0.04454 | −0.13475 to +0.02413 |
| Total change | +0.17451 | +0.06014 to +0.30879 |

The three differences sum to the total before rounding. The paired rate ratio was 1.789, with a 95% participant-mix interval of 1.174 to 3.048. The components depend on the order of the hypothetical changes. Their intervals are correlated and cannot be added. All intervals use the same 10,000 draws of 15 whole people with replacement. They describe variation with participant mix in this small sample. The inventory counts themselves are fixed.

### How often would random pairs contain at least 17 events?

| Pairing rule | Possible event totals | Median | Central 95% of event totals | Probability of 17 or more |
|---|---:|---:|---:|---:|
| Two random distinct files per person | 0 to 49 | 9 | 3 to 17 | 3.15% |
| One random positive and one random negative per person | 15 to 26 | 18 | 15 to 23 | 66.67% |

Each person’s possible pairs were enumerated and their event counts combined by exact integer convolution. These probabilities describe the random designs if each person’s pair were drawn independently. The actual benchmark used a deterministic rule. Neither probability is a significance test. The central ranges here reflect which files could be selected for fixed participants. The intervals above reflect which participants are included.

## What the detector results cannot establish

The detector matched four of 17 events and issued 29 false alarms in the selected files. There are 1,928,924 unprocessed file-clock seconds. Even assuming that every eligible file decodes to its listed duration and the text annotations hold, the remaining detector behavior is unknown. Keeping the observed outcomes fixed gives the following separate outer bounds.

| Metric | Observed in the selected files | Possible outer range over eligible files |
|---|---:|---:|
| Event sensitivity | 23.53% | 3.125% to 89.844% |
| Alarm precision | 12.12% | 0.00126% to 79.861% |
| False alarms per hour | 0.675 | 0.050 to 547.853 |

The 13 known misses put sensitivity below 90% even if every additional event were matched. The frozen warm-up, integer-second triggering and merge rule cap the number of additional distinct alarms at 317,056. The false-alarm upper endpoint reflects only that structural limit. It has no claim to plausibility. These extrema need not occur jointly, have no confidence level and cannot support a corrected performance estimate or a clinical claim. More waveform evaluation under a design independent of event presence would be needed.

## Review the sampling choices in the app

Open `/app/#research-labs/chb-enrichment`. Switch among the registered comparisons to inspect the two rates and their paired difference. The random-pair selector shows how requiring a positive recording changes the event-count distribution. Open the sensitivity check to enter a whole percentage. It calculates the minimum number of additional matches mathematically required, without assigning outcomes to any file. For example, 90% would require at least 116 total matches, or another 112 when only 111 events remain.

**Export sampling study** saves the original aggregate bytes. Your comparison choices and sensitivity target are omitted. The [browser reader](../web/lib/chb-enrichment.mjs) verifies the sampling and signal aggregates, reconciles the measured denominators and recomputes the outer bounds. The [Python analysis](../scripts/chb_enrichment.py) is required to reproduce the per-person calculations from source summaries.

## Verification and attribution

The [offline reader](../scripts/chb_enrichment.py) validates the original reader and selector, the manifest, recording lists, 24 summaries, the published signal aggregate and the new protocol. It repeats the canonical mapping for the returning case and checks every first pair against the original split. No participant paths or event coordinates enter the output.

```sh
set -eu
umask 077
: "${CHB_ANNOTATIONS_DIR:?set the private CHB-MIT 1.0.0 text cache directory}"
export CHB_ANNOTATIONS_DIR
python scripts/chb_enrichment.py "$CHB_ANNOTATIONS_DIR"
python -m unittest discover -s tests -p 'test_chb_enrichment*.py' -v
```

The [tests](../tests/test_chb_enrichment.py) check the alarm cap against all short trigger patterns. The optional private metadata run checks exact pair expectations against alternate enumeration, integer convolution against probability-polynomial multiplication and paired resampling against a scalar calculation. Python 3.12.16 and NumPy 2.3.5 produced identical JSON in two runs. Participant-level analysis used one numerical thread.

| Identifier | Value |
|---|---|
| Published protocol commit | `b4c009b8e5c451621aead2382d841c55178245c7` |
| Protocol SHA-256 | `d47654f4cd6912ef23602dfd2710c177952f15e1913672357d21fc23c67206c4` |
| Result SHA-256 | `a9000a2da695a3ec9bf7dc1fb7530d81620699b6958248a6adb3fcb6d1bbbfda` |

Data from Guttag J. (2010), [CHB-MIT Scalp EEG Database v1.0.0](https://doi.org/10.13026/C2K01R), PhysioNet, [Open Data Commons Attribution License 1.0](https://physionet.org/content/chbmit/view-license/1.0.0/). See [Shoeb (2009)](https://hdl.handle.net/1721.1/54669) and [Pollard et al. (2026)](https://doi.org/10.1038/s44360-026-00096-z). Independent analysis implies no endorsement.
