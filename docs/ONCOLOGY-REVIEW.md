# Linked neuro-oncology cohort review

This tool estimates overall survival conditional on eligibility at a fixed landmark and checks segmentation agreement on the same people. It links one preselected tumor scan, one molecular result and one outcome per person. It does not identify patients, verify anatomy, perform tumor segmentation, recommend treatment or estimate causal effects.

## Prepare a study

Before selecting the cohort, document a common time origin, a landmark, follow-up duration, marker assay and positive definition, index-scan selection, independent reference method, relevant development exposure and exclusion rules. Record the SHA-256 of the frozen protocol. The digest is supplied by the operator. This tool cannot certify the protocol, who froze it or when it was chosen.

Use only authorized pseudonymized material. Keep files on a private volume outside version control, web roots and synchronized folders. Use the browser under the neuro-oncology lab or use Node 20 or newer with the [local operator](../scripts/oncology_review.mjs). Put the manifest and paired masks together in a flat directory. The operator reads the original bytes in place and rejects symlinks at the file or selected directory level.

```sh
umask 077
node scripts/oncology_review.mjs "$PRIVATE_COHORT" > "$PRIVATE_COHORT/review.json"
```

Check the exit status. A failed validation yields no valid report. The aggregate contains the protocol digest, counts, study settings, estimates and limitations. It omits person codes, individual times, names, image hashes, individual scores and masks. Neither browser review nor the operator sends patient data to a server. The browser does not add these files to project history. Small counts and repeated releases can still disclose information. The operator must review any export before sharing.

## Linkage contract

Use a UTF-8 file named `manifest.json`, up to 1 MiB, without duplicate keys, escape sequences or extra fields. Use plain lowercase codes of 1–48 letters, digits, hyphens and underscores, starting with a letter or digit. Use the same person code across every list. Do not put direct identifiers in codes, NIfTI headers or filenames.

| Field | Required content |
|---|---|
| `schema` | `cerebro-oncology-link-v1` |
| `origin` | `diagnosis`, `resection` or `enrollment` for the entire cohort |
| `landmarkDay` | Integer 0–3,650 from the origin |
| `horizonDays` | Integer 30–3,650 after the landmark |
| `marker` | `IDH`, `MGMT` or `1p19q` with a prespecified assay definition |
| `protocolSha256` | 64 lowercase hexadecimal characters |
| `development` | Distinct codes used in development, fitting, tuning and threshold selection. Use an empty list only when no one was used. |
| `outcomes` | Evaluation roster of unique objects with `person`, `entryDay`, `lastDay` and `event` |
| `molecular` | Zero or one object per roster person with `person`, `availableDay` and `status` |
| `scans` | Up to 256 objects with `person`, `scan`, `scanDay`, `readyDay`, `referenceSha256` and `predictionSha256` |

All recorded days are nonnegative integers measured from the same origin. Dates must preserve within-person intervals after any privacy transformation. Entry is the first observed day. Last day is the death day for event 1 or the last verified living contact for event 0. Two null fields denote missing outcome information. A result is `positive` or `negative` on the first day its status became available. Use `unknown` with a null availability day when no reliable status is known. Missing rows and explicit unknowns are counted separately.

Scan day is acquisition. Ready day is the first day both masks were available. Supply two unscaled binary 3D NIfTI-1 files for every listed scan, even if its person is later excluded. Use the scan code followed by `-reference.nii` and `-prediction.nii`, with optional `.gz` extensions. Hash the exact bytes of each file as selected, including compression. Repeated file digests stop the review. Verify genuine identical files separately under the study protocol. Do not alter headers to pass a reuse check. Changed metadata or compression can also conceal duplicate data. The checks cannot establish biological identity, independence or registration.

The [mask reader](../web/lib/lesion-masks.mjs) accepts uint8 and int16 labels 0 and 1, millimeter geometry and consistent coded transforms. Each file must fit within 64 MiB before and after decompression and contain at most 32 million voxels. Input files together may total at most 2 GiB. Review proceeds one mask pair at a time, without estimating transforms or resampling. A wrong digest, unmatched record, duplicate scan, duplicate participant within a list, declared training overlap or geometry mismatch prevents export.

## Timing and estimation

The [landmark design](https://pubmed.ncbi.nlm.nih.gov/29024071/) starts follow-up at the end of the landmark day. This avoids using information first observed during later follow-up to classify earlier risk time. The estimand is survival after that day among the linked, observed survivors. This can be a selected population. It does not describe survival from diagnosis among all incident cases.

Each person gets the first applicable exclusion in this order.

1. Missing outcome or entry after the landmark.
2. Death or censoring on or before the landmark.
3. No molecular row, unknown status or status available only after the landmark.
4. No scan row, acquisition after the landmark or masks ready after the landmark.

All remaining participants contribute once. Marker availability may be on the landmark day. A death on that day precludes follow-up. A terminal event after the horizon remains in the earlier risk sets without counting as a death by the horizon. Censoring is right censoring at last contact. Interpretation requires censoring independent of the underlying event process within relevant strata and a consistent definition of the time origin.

The [Kaplan–Meier implementation](../web/lib/stats.mjs) treats tied deaths before tied censorings, with each included in the pre-event risk set. Reports contain only three prespecified follow-up checkpoints, one-third, two-thirds and the full horizon, rounded down to whole days. They omit individual event times. [Log-log Greenwood intervals](https://www.math.wustl.edu/~sawyer/handouts/greenwood.pdf) are approximate, pointwise and unavailable at zero or one. They do not account for censoring bias, site clustering or multiple comparisons.

Segmentation estimates average per-person scores, giving people equal weight regardless of lesion volume. Dice and intersection over union exclude double-empty masks. A single empty mask yields zero for both. Reference coverage omits empty references and precision omits empty predictions. Signed volume error is predicted minus reference volume in mL. The absolute volume error discards direction. [Overlap metrics](https://pmc.ncbi.nlm.nih.gov/articles/PMC10864175/) do not by themselves assess lesion detection, boundary acceptability or clinical utility.

At least ten linked people are required. Both marker summaries are withheld if either includes fewer than five. Survival at a checkpoint requires five people still at risk. Segmentation means require five defined measurements. If either group falls below its threshold for a particular checkpoint or segmentation metric, the matching result in the other marker group is also withheld. This prevents recovering a sparse mean or risk count by subtracting from the overall total. Approximate 95% Student intervals require ten independent people and nonzero variance. Intervals for fractions are clipped to the feasible range. Small exclusion and attendance counts remain visible and require disclosure review.

## Verification boundary

Run `node --test tests/oncology-review.test.mjs`. Generated controls test landmark exclusions, censoring ties, sparse risk sets, empty masks, altered digests, geometry mismatches, participant leakage, aggregate-only output and cancellation. They do not constitute clinical validation. No patient cohort, real tumor masks or estimates of clinical performance ship with this workflow. It requires an independently reviewed cohort and external anatomical, molecular and outcome adjudication.
