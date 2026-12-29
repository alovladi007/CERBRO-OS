# Dallas forecast source amendment before outcome analysis

The [original plan](DALLAS-FORECAST-PLAN.md) was published at
`1838748aa98205268cb2b267272062dc2636ee05`. All six specified v1.3.0
objects matched the frozen sizes and digests. Inspection was limited to
roster headings, workbook structure, worksheet names and column headings.
No participant measurement was evaluated, no forecast was issued and
no outcome comparison was computed.

## Original source check failed

The file named
[Construct4_EpisodicMemory.xlsx in v1.3.0](https://github.com/OpenNeuroDatasets/ds004856/blob/077d0a4e4f32b7c18e3628893a96708ef24e1178/derivatives/cognition/Construct4_EpisodicMemory.xlsx)
is 658,773 bytes with SHA-256
`6760fa7b5901e9ba931755b47a7c75b806dc607f1de19b8275a9c6e791953bec`.
Its three worksheet names are `WorkingMemory_W1`, `WorkingMemory_W2` and
`WorkingMemory_W3`. The task headings cover tasks 4 through 9. None
contains the required `HopDelayRcll15` field. The Git annex pointer
for [Construct2_WorkingMemory.xlsx](https://github.com/OpenNeuroDatasets/ds004856/blob/077d0a4e4f32b7c18e3628893a96708ef24e1178/derivatives/cognition/Construct2_WorkingMemory.xlsx)
specifies the same object digest and length. The origin of the duplicate
is unknown.

**Both linked forecasts under the six-file input rule are blocked.**
Preserve the original workbook and checks in the private cache and record
the failed heading test in the output. The MRI workbook has the specified
subcortical and baseline global volume headings. Do not use a working
memory variable as a proxy for delayed recall.

## One permitted source correction

Before opening another workbook, freeze one candidate from the immediately
preceding release of the same study. This is a source change only. Retain
the original roster, split, age and timing fields, structural MRI file,
cognitive task, metrics, model specifications, exclusions, thresholds,
bootstraps and missing-outcome bounds. Make no selection based on observed
scores, retention, forecasts or model performance. Use no alternate time
point or construct and no additional participant table.

[OpenNeuro ds004856 v1.2.0](https://doi.org/10.18112/openneuro.ds004856.v1.2.0)
at [commit 27484da](https://github.com/OpenNeuroDatasets/ds004856/tree/27484dafb59c66bd625932d4ca5299cda0c54b68)
also declares [CC0](https://github.com/OpenNeuroDatasets/ds004856/blob/27484dafb59c66bd625932d4ca5299cda0c54b68/dataset_description.json)
and cites the same institutional oversight. Park et al.,
[Scientific Data 12, 846 (2025)](https://doi.org/10.1038/s41597-025-04847-7)
describe separate consent for open access and subsequent analysis.
Keep the source credit, privacy rules and aggregate-only policy in
the original plan. The public snapshot is an earlier version of this
same cohort and provides no external validation.

Verify the v1.2.0 public description and Git metadata before decoding.
The roster and dictionary in both tags have identical Git blob IDs.
Do not download a second roster.

| v1.2.0 entry | Bytes | Frozen digest |
| --- | ---: | --- |
| dataset_description.json (Git blob) | 1221 | `fd5e2a168b70d9661b6cfb91083c3c2337b0369a` |
| participants.tsv (Git blob) | 65202 | `7fe4d8c7ba3527f0f1546fce4dfa0b388555b1a5` |
| participants.json (Git blob) | 6958 | `1d6f51e9dc006f6f726e1ed98f385e4286faef96` |
| cognition/Construct4_EpisodicMemory.xlsx (SHA-256) | 614666 | `55c5ed9a82b56c2184b3117cc9f9f60de763473c7b86aa29fe977c5cf44715e2` |

Use the [official public snapshot file](https://openneuro.org/crn/datasets/ds004856/snapshots/1.2.0/files/cognition:Construct4_EpisodicMemory.xlsx)
and only its normal public OpenNeuro object-store redirect. The publisher's
[archive pointer](https://github.com/OpenNeuroDatasets/ds004856/blob/27484dafb59c66bd625932d4ca5299cda0c54b68/cognition/Construct4_EpisodicMemory.xlsx)
has Git blob ID `03044feb5602075a982a07ddecea24c2ca4f1fdf`.
Use separate filenames for each version. Never replace a cached file or
use an unverified mirror.

Require the documented subject number `S#`, wave `Wave`, availability
`HasData` and exactly one delayed-recall field `HopDelayRcll15` at
all three waves. Case, spaces, separators or an explicit matching wave
suffix can differ. Require concordance with unambiguous wave labeling.
Read no other cognitive endpoint. Keep the original validation of
literal integer counts from 0 to 12. Link only by the original subject
number and wave. Report failed or ambiguous linkage. Never infer identity
from row positions or other measurements.

If access, provenance, field selection or linkage cannot be verified,
retain the blocked cognitive and linked forecasts. Report only available
structural inventory and measurement coverage separately. Do not fit a
substitute endpoint. No change to any outcome definition is authorized.
