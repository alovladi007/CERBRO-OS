# Local pediatric EEG signal quality

The [recording coverage review](PEDIATRIC-COVERAGE.md) accepts an
operator's usable-time totals. The [signal audit](../scripts/pediatric_signal_quality.py)
measures a prespecified rule directly from prepared EEG. It reports
coverage by enrollment age, assesses repeated appointments within
people and checks how uncertain ages could change the group estimates.

Only generated fixtures have been used to exercise this workflow. No
child waveform, clinical endpoint, cohort result, permission decision
or family linkage is supplied. The CHB-MIT public index has no family
linkage for this purpose. Its recording clocks cannot substitute for
measurements. Do not infer family independence from distinct person
codes. This tool makes no diagnosis or developmental assessment.

## Prepare an authorized local study

Use an owner-only directory outside this repository on a trusted POSIX
machine. Require mode 0700 for the directory and 0600 for its files.
Keep files under their own inode without symlinks or hard links. Prepare
all recordings at one sampling rate, gain and fixed ordered montage.
Retain authorization, linkage evidence, conversion records, the original
schedule and preprocessing decisions separately under local controls.
Do not supply dates, notes, names, original identifiers or clinical data.

Freeze the conversion, population, age definitions, thresholds and
partition assignments before inspecting the evaluation recordings. Keep
every relative and every recording of a participant in one partition.
Include everyone used to select rules in development. Retain consistent
pseudonyms after resolving aliases. The script cannot verify unreported
kinship, exposure, omitted participants, undisclosed recordings,
provenance before conversion or the accuracy of the clock and gain.

The two UTF-8 JSON files use exact keys, no duplicate keys or additional
fields, and integer numbers. SHA-256 values are 64 lowercase hexadecimal
characters, excluding all zeroes. Use independent, previously reviewed
digests for both files. They identify local bytes without authenticating
the operator or authorizing data use.

### policy.json

Supply one object of at most 16 KiB. There are no default signal
thresholds. Establish them separately for the study and device.

| Key | Required value |
| --- | --- |
| `schema` | `cerebro-pediatric-eeg-policy-v1` |
| `sampleRateHz` | 16 to 1,024 integer samples per channel per second |
| `channels` | 1 to 64 simultaneous channels |
| `quorum` | Required channel count, 1 through `channels` |
| `nanovoltsPerCount` | Common positive integer gain up to 1,000,000 nV per count |
| `minimumSpanUv`, `maximumSpanUv` | Inclusive peak-to-peak limits, 1 to 1,000,000 µV, in order |
| `maximumStepUv` | Largest permitted absolute adjacent sample change, 1 to 1,000,000 µV |

The implementation checks that at least one rail-free quantized waveform
could satisfy these constraints. The numerical limits describe supported
inputs. A study must justify its own thresholds.

### manifest.json

Supply one object up to 1 MiB. The `schema` value is
`cerebro-pediatric-eeg-manifest-v1`. The `policySha256` field pins
the exact policy bytes. The remaining three fields are nonempty arrays.

| Field | Keys on each row | Meaning |
| --- | --- | --- |
| `development` | `person`, `family`, `signals` | Up to 2,000 development people. List the SHA-256 of every prepared development signal for possible overlap checks, up to 200 per person. Use an empty list only when none exists. These signals are never opened. |
| `heldOut` | `person`, `family`, `ageMonths`, `plannedRecordings` | Up to 2,000 distinct evaluation people. Require 1 to 200 planned slots per person. |
| `recordings` | `key`, `person`, `index`, `plannedSeconds`, `signalSha256` | Up to 5,000 planned slots. Include each index from 0 to the declared count minus one exactly once per held-out person. Use an independent, globally unique slot key and 1 to 86,400 planned seconds. |

Use 1–64 ASCII letters, digits, underscores or dashes for pseudonyms.
Start with a letter or digit. Comparisons ignore case. Unknown family
membership is a reason to stop. The validator rejects common placeholder
codes. It rejects overlapping people or families across partitions,
duplicated signal hashes across either group and missing or duplicate
scheduled slots before reading signal files. Byte equality cannot identify
a re-encoded, cropped or transformed duplicate.

Give `ageMonths` as two inclusive bounds on completed months at
enrollment, between 0 and 215. Use identical endpoints for a known age.
Use null only for unknown months within a cohort independently confirmed
pediatric at enrollment. Do not convert adult or potentially adult entry
to a missing age. Keep each person in the same enrollment group throughout
follow-up.

### Recording files

For each non-null `signalSha256` provide the file
`<signalSha256>.i16` in the same directory. This is a headerless,
little-endian signed 16-bit matrix in sample-major order. All channels
for one time point precede all channels for the next. File size must be
exactly `2 × plannedSeconds × sampleRateHz × channels` bytes. Combined
declared evaluation signals may total at most 2 GiB.

Place samples on the planned clock. Mark each unavailable sample with
the reserved count −32,768, preserving gaps and missing channels in
place. The valid range of prepared counts is −32,767 to 32,767. Values
at either rail fail quality. A source using the reserved value for a
valid observation needs an independently reviewed conversion. Do not
pack gaps together, interpolate missing samples, pad with zeroes or
discard missed appointments. Use a null `signalSha256` for a slot
without a file. Its entire planned duration counts as absent.

## Run without network access

Use the existing Python 3.12 scientific environment with NumPy. The
command reads the designated local files, makes no network requests and
writes only JSON to standard output. Keep the report private pending
review. Supply the two approved pins in the operator environment.

```sh
python3 -I -B scripts/pediatric_signal_quality.py "$PRIVATE_DIRECTORY" \
  --manifest-sha256 "$REVIEWED_MANIFEST_SHA256" \
  --policy-sha256 "$REVIEWED_POLICY_SHA256"
```

During acquisition review, compare the source pins outside the exported
report. This CLI reads at most 512 KiB of raw signal per block. It checks
length, SHA-256, ownership and file identity before releasing any result,
then rechecks metadata of every opened file. Use an immutable working
copy. These checks cannot prove the source remained stable between
observations. A failed check exits 1 with a fixed reason and no partial
aggregate. The command never copies a waveform or updates the source.

## What counts as passing time

Each planned second belongs to exactly one state. Within the second a
channel is complete when every sample is present. A complete channel
passes when it avoids both rails, its peak-to-peak span falls inside
the declared range and no adjacent step exceeds the limit. The step
rule does not compare samples across second boundaries. Integer
differences are computed after promotion and compared in nanovolts.

| State | Definition |
| --- | --- |
| Absent | No sample on any channel or no file |
| Insufficient channels | Some samples present, fewer complete channels than the quorum |
| Failed quality | Enough complete channels, too few passing channels |
| Passed | At least the quorum of channels pass |

The pooled time denominators are nested. Recorded seconds exclude
absence. Assessable seconds further exclude insufficient channels.
Passed seconds meet every rule. The pooled pass rate uses assessable
seconds and is null when none exist. The primary family-weighted rate
uses all planned time. A high pass rate among assessable seconds can
therefore coexist with poor schedule coverage. File delivery alone
cannot establish usable time. No filter, artifact classifier, clinical
event detector or participant exclusion is applied.

## Estimates and uncertainty

For each person sum seconds across scheduled recordings before dividing
passed by planned. Average these fractions equally within each family
and then equally across families in that enrollment group. Each family
has one contribution independent of recording length and sibling count.
The secondary state fractions use the same weights. Pooled seconds have
different weights and must not be interpreted as family averages.

For people with repeat appointments, subtract the passing fraction in
slot zero from the passing fraction pooled over all later planned slots.
Average those person-level differences inside families, then average
families. A missed initial or later slot remains in its denominator.
This contrast describes change in schedule coverage. Attendance,
duration, instrumentation or handling could all influence the result.

Use the fixed enrollment groups 0–5, 6–11 and 12–17 years. An age range
crossing a boundary or an unknown age goes in the fourth, unresolved
group. Under independent family contributions, two-sided Hoeffding
bounds use radius `sqrt(log(2 × 8 / 0.05) / (2 × F))` for F families
with values in [0,1]. Double the radius for paired changes in [−1,1].
The eight comparisons cover both estimates across four groups. Intervals
are clipped to their allowed support and rounded outward to 0.001.
Family means and descriptive fractions are rounded to 0.001. A family
can contribute to multiple groups. The simultaneous adjustment permits
dependence between groups but does not address dependence across
nominally distinct families or study selection.

**Age sensitivity** asks what the primary estimate could be if each
unresolved age took any value inside its declared range. Within each
eligible known band, include every definite member. Within a family
with definite members, the smallest attainable mean for any fixed
number of optional siblings uses the lowest optional fractions. Try
every prefix including zero. Reverse for the largest mean. A family
consisting only of optional participants can stay outside the band
or contribute its individual minimum or maximum. Apply the same sorted
prefix search across these optional families. The two extrema bound
membership uncertainty for one band at a time. They cannot be combined
across bands or interpreted as confidence limits.

## Disclosure limits and checks

An empty band and any band with fewer than ten distinct families
produce the same withheld row. No cross-band totals, source digests,
ages, family keys, participant codes, filenames, thresholds per person
or individual estimates appear in the output. The shared policy,
software versions and public method hash identify the measurement rule.

- The appointment breakdown is null when one to nine families contribute
  to a supply, no-file, repeated or single-slot category.
- All time details are null when any positive quality state has support
  from one to nine families. The main family-level estimate still uses
  everyone eligible in a reportable band.
- The paired result requires ten families with repeated schedules.
  A single-slot comparison group of one to nine families also blocks it.
- Age sensitivity requires ten families with possible unresolved
  membership in that particular band. A null bound implies no conclusion
  about the number of unresolved ages.

These rules cannot guarantee anonymity. Combined exports, outside
information, unusually small subgroups and nearly uniform measurements
can reveal membership or outcomes. Do not share unreviewed results.
This analysis cannot establish that measurements are artifact-free,
evaluate treatment effects or infer development, pathology or cause.

Run the [generated fixture suite](../tests/test_pediatric_signal_quality.py)
without research inputs.

```sh
python3 -B -m unittest discover -s tests -p test_pediatric_signal_quality.py
```

The tests compare all 512 generated channel combinations with a
scalar reference and the age search with all 4,096 assignments of
twelve optional people. They cover missing time, family weighting,
repeated appointments, age boundaries, sparse cells, split leakage,
metadata drift, file permissions, malformed control files and redaction.
