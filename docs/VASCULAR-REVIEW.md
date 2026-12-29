# Neurovascular lesion and outcome review

The operator compares a frozen segmentation with its reference mask and a
binary prediction with a later observed endpoint. Use one predeclared index
scan per person. Review a separate outcome, threshold or time horizon in a
separately registered study. This tool does not fit a model, register images
or make clinical recommendations.

## Before review

1. Confirm access, permitted use and de-identification. Verify the source
   study, scanner and participant linkage, labeler independence, model
   version and anatomical registration outside this tool.
2. Freeze the endpoint definition, eligibility criteria, study clock, model
   and probability threshold before evaluating the later cohort. Keep the
   original reviewed protocol and source inventory in private records.
3. Use one stable, case-insensitive pseudonym per person across all sites.
   Align the time origin and units across both partitions. Patient-specific
   date shifts can invalidate a temporal split. Supply integer hours from
   one study-wide origin. Never include identifiable dates or names.
4. Select the manifest and the complete set of paired masks on the local
   review page. The worker checks the protocol digest and the declared split
   first. It reads and verifies one mask pair at a time. Cancelling, changing
   files or leaving the view invalidates the current review.

The page uses a local browser worker and Web Crypto. Use HTTPS or localhost.
No input files are sent to the server or committed to project history. A
successful export includes aggregate study results, group codes and study
digests. Keep the export private pending disclosure review.

## Manifest contract

Use one UTF-8 JSON object up to 2 MiB. Include only the exact fields below.
Use ordinary ASCII codes without escape sequences or duplicate fields.
Every digest is a lowercase 64-character SHA-256 hex string.

| Top-level field | Meaning |
| --- | --- |
| `schema` | `cerbro-vascular-input-v1` |
| `sourceSha256` | Digest of the independently reviewed source inventory |
| `protocolSha256` | Digest of the canonical protocol object described below |
| `protocol` | The seven frozen fields listed below |
| `development` | Array of 1–10,000 people contributing training, tuning or threshold selection. Each record contains only `person` and `lastOutcomeHour`. |
| `heldOut` | Array of 5–256 evaluation rows with one paired reference and prediction per person |

The protocol fingerprint uses UTF-8 bytes from compact JavaScript
`JSON.stringify` with these seven keys in the order shown.

| Key | Value |
| --- | --- |
| `endpoint` | E and three digits, linked to the reviewed definition of positive and negative outcomes |
| `modelSha256` | Digest of frozen model artifacts or their reviewed inventory |
| `freezeHour` | Positive integer hour of the development cutoff |
| `predictByHours` | Latest permitted prediction time relative to onset, inclusive |
| `targetHours` | Intended follow-up time relative to onset |
| `toleranceHours` | Symmetric tolerance around follow-up, with both endpoints inclusive |
| `threshold` | Probability threshold strictly between 0 and 1 |

Each held-out record has these fields.

| Key | Value |
| --- | --- |
| `person` | 1–64 letters, digits, underscores or hyphens. The same rules apply to development records. |
| `site`, `scanner` | Two independent group codes, S and three digits, and M and three digits. Use the same scanner coding convention across sites. |
| `onsetHour`, `scanHour`, `predictionHour`, `assessmentHour` | Integer hours on the same absolute study clock as the freeze and development data |
| `probability` | Predicted probability of the registered endpoint, from 0 to 1 |
| `prediction` | Integer 1 when probability reaches or exceeds the threshold, otherwise 0 |
| `outcome` | Observed binary endpoint, integer 0 or 1 |
| `reference`, `predicted` | Each object contains `name`, a distinct basename with 1–96 letters, digits, underscores or hyphens and the .nii or .nii.gz suffix, and `sha256`, computed on the original file including gzip compression where present |

All clock values and intervals are whole numbers from 0 through 10,000,000.
The final development outcome for each person precedes the freeze.
Each holdout onset follows it strictly. Scan time is at or after onset and
no later than prediction time. The prediction deadline must precede the
earliest assessment allowed by the protocol. The actual assessment must
fall inside the window. Reused people, files, nonempty reference digests
or missing outcomes stop the review. The operator must reconcile missing
or ineligible cases with the source study before preparing the manifest.
The software cannot detect an omitted person, unreported training exposure
or two pseudonyms referring to the same person.

## Geometry and scoring

[The binary reader](../web/lib/lesion-masks.mjs) accepts little- or big-endian
3-D NIfTI-1 with single-file magic, 352-byte payload offset, no extensions,
unscaled uint8 or int16 labels 0 and 1, and millimeter spatial units.
Voxel spacings must be 0.01–100 mm. At least one coded qform or sform is
required. If both are present their space codes and physical grids must agree.
Paired shapes and space codes must match. All grid corners must agree within
0.001 mm per coordinate. Singleton axes receive a one-voxel basis check.
The reader rejects nonfinite, inconsistent or degenerate transforms.
These checks do not establish that the anatomy or lesion is correctly aligned.
The reader follows the [NIfTI-1 header layout](https://nifti.nimh.nih.gov/nifti-1/documentation/nifti1fields/)
and [NiBabel coordinate conventions](https://nipy.org/nibabel/nifti_images.html).

The limits are 32 million voxels per image, 64 MiB per file before and after
decompression, 2 GiB across the selected files and one billion voxel values
across both sides of every pair. The reader uses the absolute determinant
of the spatial affine to convert positive voxels to milliliters.

- Dice equals twice the intersection divided by the sum of positive counts.
  Intersection over union (IoU) divides the intersection by the union.
  Both-empty pairs have undefined overlap. One-sided empty pairs score
  zero. Mean Dice and IoU weight defined pairs equally. The pooled Dice uses
  all voxel counts and can give more weight to fine grids. Absolute volume
  error includes all pairs. Counts of empty predictions on positive references
  and the reverse are separate.
- Probability calibration uses the Brier score, the signed gap between mean
  forecast and event rate, and expected calibration error (ECE). ECE averages
  absolute bin-level forecast gaps weighted by bin size. The five bins start
  at 0, 0.2, 0.4, 0.6 and 0.8. Only the last includes its upper bound of 1.
  Sensitivity or specificity is null when the corresponding class is absent.
- Each site and scanner table is omitted as a whole when any nonempty group
  in it contains fewer than five people. The same rule applies separately to
  displayed probability bins. Aggregate scores still use the complete review
  cohort. Suppression reduces simple subtraction risks but does not guarantee
  anonymity. Audit correlated groups and repeated releases before sharing.

## Reproduction

Use Node 24 or the browser. To fingerprint a reviewed protocol saved as a
standalone object, use the first command. For headless replay, stage
`manifest.json` and all mask files in a private directory with mode 0700
outside Git. Use a new private output filename. The source and model
digests are attestations. Verify those artifacts separately. A manifest
and a matching protocol hash alone cannot prove the time of registration.

```sh
node scripts/vascular-review.mjs protocol "$PRIVATE_PROTOCOL"
umask 077
node scripts/vascular-review.mjs review "$PRIVATE_STUDY" > "$PRIVATE_OUTPUT"
node --test tests/lesion-masks.test.mjs tests/vascular-review.test.mjs
```

The tests include an oblique, left-handed binary mask generated by NiBabel
5.3.2 and cross-check exact denominators, file digests, chronology, participant
blocking, cancellations, small-group handling, worker output and the rendered
aggregate text. For browser regression, run
`node tests/vascular-fixture.mjs "$EMPTY_TEST_DIRECTORY"` and select its
manifest and 20 generated masks. The generated ten-person calculation yields
mean Dice 0.7, mean IoU 0.625, pooled Dice 40/55 and Brier 0.17. This tests
the implementation only. No patient cohort or clinical performance has
been validated by this test.
