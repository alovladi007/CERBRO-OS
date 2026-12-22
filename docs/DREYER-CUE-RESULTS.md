# Predictable motor instructions in the Dreyer event tables

**Run number and cue position alone reached 67.70% pooled balanced
accuracy on 19,312 instructions from 81 candidate identifiers.**
A model using only the less frequent hand so far reached 55.51%.
We used the [prespecified controls](DREYER-CUE-PLAN.md) in `4e84dc7`.
No EEG entered the predictions. This is a reason to include schedule
controls in future comparisons on the exact retained trials. It cannot
be subtracted from an unrelated EEG score to estimate neural information.

## Two releases of the same data

* The [original archive](https://doi.org/10.5281/zenodo.8089820) lists 694
  GDF files, including 174 baselines and 520 motor runs. Two planned
  feedback runs were absent, consistent with the [paper](https://doi.org/10.1038/s41597-023-02445-z).
  We verified the 167,587-byte ZIP64 directory range with two readers.
  This validates directory contents only.
* The [NEMAR release](https://doi.org/10.82901/nemar.nm000250)
  [documents one additional removal](https://github.com/nemarDatasets/nm000250/blob/a8004c37af6c723f40d398bbf5b26b2ceaa83a4c/CHANGES).
  We inspected the flagged pair in isolation. We checked the two original
  compressed members against the pinned central directory, lengths and
  ZIP checksums, then compared the decompressed bytes. The two files
  had identical sample blocks and cue times. Twenty of 40 hand codes
  disagreed. An independent comparison of signal definitions and sample
  digests found the same collision. ZIP checksums are integrity checks,
  not proof of provenance. We did not audit every recording or decide
  which labels are correct. The conversion's removal was retained.
* The conversion supplies 519 BIDS event tables with 20,752 instructions.
  All event blobs matched their repository entries at
  [a8004c3](https://github.com/nemarDatasets/nm000250/tree/a8004c37af6c723f40d398bbf5b26b2ceaa83a4c).
  Following the [NeuralBench exclusion](https://facebookresearch.github.io/neuroai/stable/neuralbench/tasks/eeg/motor_imagery.html)
  for six potentially repeated identifiers leaves 483 runs, including
  one shortened run. We did not use profiles or pool the two releases.

## Results on identical cues

| Rule | All runs | Acquisition | Online feedback |
| --- | ---: | ---: | ---: |
| Less frequent hand so far | 55.51% | 55.51% | 55.51% |
| Switch from previous hand | 56.84% | 56.17% | 57.17% |
| Always left | 50.00% | 50.00% | 50.00% |
| Majority at the same run and position in other people | 67.70% | 67.08% | 68.02% |

The columns report pooled balanced accuracy. The prespecified first
rule had a 95% conditional interval of 55.23–55.81%. The position rule
had an interval of 66.95–68.46%. Its equal-person estimate was 67.73%.
We kept each person's runs together in 10,000 bootstrap draws. These
intervals hold the fitted votes fixed. The vote used no cues from the
held person. History rules did use each run's earlier instructions.
No complete sequence was identical across two retained identifiers.
Partial structure can remain without exact repetition.

## Reproduce

Use the project Python environment and Node. Both network commands
request public metadata only. The second uses the pinned NEMAR
repository snapshot, parses only event files in memory and verifies
the canonical event collection. For offline use, supply the retained
directory range or a private BIDS tree. A Node implementation checks
all four decisions on every cue and the point estimates before export.

```sh
python scripts/dreyer_inventory.py --fetch
python scripts/dreyer_cues.py --fetch
python scripts/dreyer_inventory.py --directory-range "$DIRECTORY_RANGE"
node scripts/check_dreyer_directory.mjs "$DIRECTORY_RANGE"
python scripts/dreyer_cues.py --bids "$PRIVATE_BIDS"
python scripts/gdf_duplicate_check.py "$PRIVATE_GDF_FOLDER"
python -m unittest discover -s tests -p 'test_dreyer*.py'
node --test tests/dreyer-cues.test.mjs
```

For the last data check, put only the two files described in the NEMAR
change log in a private directory. The checker expects the specific
32-stream GDF 1.25 layout. It emits aggregate collision counts only.
Do not publish individual paths, event tables, sequences or digests.

Derived counts and analyses from Dreyer, Roc, Rimbert, Pillette and
Lotte (2023), Zenodo and NEMAR via MOABB. Both sources identify
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
