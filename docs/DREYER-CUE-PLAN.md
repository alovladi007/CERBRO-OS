# Cue-only checks on the Dreyer conversion

Freeze this plan after inspecting release counts and before calculating
predictability. The [original paper](https://doi.org/10.1038/s41597-023-02445-z)
notes missing runs. The [Zenodo directory](https://doi.org/10.5281/zenodo.8089820)
has 520 motor runs. The [NEMAR conversion](https://github.com/nemarDatasets/nm000250/tree/a8004c37af6c723f40d398bbf5b26b2ceaa83a4c)
has 519 event tables because the maintainers report an additional duplicate
signal under a different cue sequence. Treat both as releases of the same
study. Do not union them. The inventory inspection already established
20,752 event rows, one shortened table and two hand codes.

## Input and scope

Use the [NeuralBench motor protocol](https://facebookresearch.github.io/neuroai/stable/neuralbench/tasks/eeg/motor_imagery.html)
identifier exclusion for the six potential repeat records. Require the
conversion's numeric identifier convention and subject set 1 through 87.
Use the 81 remaining candidate identifiers without further feature or
quality selection. This is an event-table diagnostic, separate from
NeuralBench training, scoring and participant splits. It requires no EEG
signals, participant profiles, embeddings or fitted pretrained models.

Verify the exact canonical collection SHA-256
`9cae37ec776500be4c4902714d3cd9be56818403088c9331cf0c41c7f0f70b05`
over a compact JSON object of sorted relative event paths and UTF-8 text
retaining byte-order marks. Require monotone nonoverlapping events, 5 s
durations, correct hand code and value mapping, unique subject and run
pairs, and the reviewed counts. Retain the short run if included.

## Endpoints

Reset history at every run. Evaluate all events including the first.
Use a left prediction on ties and on the first cue of a history rule.
The primary outcome is pooled balanced accuracy for predicting the less
frequent hand so far in that run. This uses past cues only. Secondary
rules always predict left, switch from the previous instruction, or
use the majority at the same run number and ordinal position among
other people. The last control never uses a held person's cues. Never
use actual final class totals or the future length of a run as inputs.

Report pooled confusion tables, pooled accuracy, mean recall over the two
classes and equal-person balanced accuracy. Resample candidate identifiers
as whole clusters, keeping all runs together, for 10,000 percentile
draws at seed 20261220, conditional on the existing predictions.
Repeat the descriptive summaries for acquisition and feedback runs.
Count repeated whole-run cue sequences across different identifiers.
Use an independent implementation for every prediction and the aggregate
scores. No release of cue sequences, identifiers or per-person results.

If timing, hardware or cue balance affects a result, retain that as an
alternative explanation. A sequence advantage could reflect the schedule.
This cannot demonstrate reading intentions or apply to future tasks.
Any later EEG comparison needs the same retained rows and partitions.
