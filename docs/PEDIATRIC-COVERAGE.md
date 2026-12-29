# Pediatric recording coverage

The research workflow at `/app/#research-labs/pediatric-review` asks how much
planned recording time met a prespecified quality rule in each enrollment
age group. It does not diagnose disease, score development, or establish
whether a clinical intervention works. The public metadata panel and a
private quality review have different inputs and denominators.

## Local study design

Use approved de-identified recording summaries. Resolve related participants
under a stable family code before any split. Assign every encounter of a
person and every sibling to the same partition. Freeze preprocessing, artifact
thresholds, visit schedule and eligibility criteria before examining the
held-out data. Include everyone involved in fitting, tuning, deciding on
thresholds or model selection in development. Review pretraining overlap
separately. An unknown family relationship or exposure history limits what
can be claimed about independence.

Supply one UTF-8 JSON file of at most 4 MiB with these fields only.

| Field | Contents |
|---|---|
| schema | `cerbro-pediatric-input-v1` |
| protocolSha256 | Lowercase SHA-256 digest of the frozen protocol |
| sourceSha256 | Lowercase SHA-256 digest of the authorized source manifest |
| development | One object per person with `person` and `family` |
| heldOut | One object per evaluation participant with `person`, `family` and `ageMonths` |
| recordings | One object per planned recording with `key`, `person`, `plannedSeconds`, `recordedSeconds` and `usableSeconds` |

Each array must contain 1 to 25,000 entries. Use 1–64 ASCII alphanumeric
characters, underscores or dashes for codes. Codes are case insensitive.
Use an independent unique key for each planned recording, including missed
visits. No personal names, dates, record identifiers, notes or raw signals
belong in the file. Use pseudonyms. The importer cannot verify authorship,
identity, source permission or undisclosed links. The two supplied digests
are carried into the export for independent verification.

Age is completed months at enrollment, held fixed across follow-up.
The four prespecified groups are 0–71, 72–143, 144–215 months and age
unavailable. Only use null for an unknown age within a cohort independently
confirmed to be pediatric at entry. Adult entry is rejected. Keep planned
time positive and no longer than seven days per recording. Supply whole
seconds satisfying planned ≥ recorded ≥ usable ≥ 0. Zero recorded and
usable seconds preserve an entirely missing visit. Omitting visits can
inflate apparent coverage.

## Estimand and uncertainty

Each person's usable fraction is the sum of usable seconds across that
person's recordings divided by the sum of planned seconds. The mean of
these fractions within each family and age band gives one number per family.
The displayed mean weights contributing families equally. It answers a
family-level question. Pooling seconds across the entire band would instead
give longer schedules greater influence.

Recorded, missing and rejected fractions use the same denominator and
weighting. Missing time is planned minus recorded. Rejected time is recorded
minus usable. Individual fractions round to the nearest 0.1 percentage
point in the aggregate release.

With $F$ independent families contributing to one band, the usable fraction
for each family is in $[0,1]$. A two-sided
[Hoeffding bound](https://people.eecs.berkeley.edu/~bartlett/courses/281b-sp08/13.pdf)
with Bonferroni adjustment across all four predeclared bands gives a radius

$$
r = \sqrt{\frac{\log(2\times4/0.05)}{2F}}.
$$

Clip the interval around the observed family mean to $[0,1]$ and round
bounds outward. This gives at least 95% simultaneous coverage for the
expectations of the family means under the independence assumption. Families
can contribute to multiple bands. The adjustment does not require independent
bands. Shared site or household effects between nominally independent
families can invalidate these bounds. They address sampling variation only.
Selection bias, missed visits and incorrect metadata remain separate concerns.

## Disclosure controls

The local output contains no individual rows, exact ages, group codes, raw
file digest, cross-band totals or group-specific free text. The application
withholds counts and measurements for every band with fewer than five
families. Empty bands use the same representation. When all groups are
withheld, export is disabled. A family can appear in multiple bands, so
adding displayed family counts is invalid.

These are disclosure safeguards, not a privacy guarantee. Source digests,
previous exports, overlapping cohorts and outside information can reveal
sensitive membership. Keep results local until a qualified reviewer clears
release. The file is read in the tab with no upload, sync, persistent storage
or project log. Clear the review after use.

## Public metadata audit

[Guttag J., CHB-MIT Scalp EEG Database v1.0.0](https://physionet.org/content/chbmit/1.0.0/).
PhysioNet, 2010. [DOI 10.13026/C2K01R](https://doi.org/10.13026/C2K01R).
Aggregate derived under the [Open Data Commons Attribution License v1.0](https://opendatacommons.org/licenses/by/1-0/).
See [Shoeb, MIT, 2009](https://hdl.handle.net/1721.1/54669) and
[Pollard et al., Nature Health, 2026](https://doi.org/10.1038/s44360-026-00096-z).

The checker verifies the same release as the [event audit](EVENT-REVIEW.md)
and adds the 284-byte public roster. It uses age and the case linkage from
the source documentation. One returning person counts once at the initial
age. Their follow-up recordings remain attached to the original group.
Cases without age metadata and adults at entry are omitted. Public bands
require at least five distinct people. The source does not provide family
relationships for this analysis, so these numbers describe the fixed public
index only. No family-level uncertainty, quality measurement or clinical
endpoint was inferred.

| Entry age | People | Indexed recordings | Start and end clocks listed |
|---|---:|---:|---:|
| 0–5 years | 5 | 120 | 120 |
| 6–11 years | 9 | 283 | 283 |
| 12–17 years | 5 | 153 | 153 |

The 556 recording paths come from the same release as Lab 7. Do not add
them as independent data. Having clocks cannot establish signal availability,
continuity or artifact burden. No participant table, waveform, individual
measure or private report is included in the repository.

Set `CHB_ANNOTATIONS_DIR` to a private directory outside the repository.
The first command can download verified public metadata. It reads the
roster transiently when missing. The offline replay test requires an existing
verified local roster called `SUBJECT-INFO` and the summary cache.

```sh
python scripts/pediatric_coverage.py "$CHB_ANNOTATIONS_DIR" --fetch
CHB_ANNOTATIONS_DIR="$CHB_ANNOTATIONS_DIR" python -m unittest discover -s tests -p test_pediatric_coverage.py
node --test tests/pediatric-review.test.mjs
```
