# Two counting rules fit different fields in the IvyGAP export

**All 28 eligible rows were compatible with pooled same-label counting
alone.** When the audit also required agreement with reported specificity,
the classification stayed the same for every eligible row. This gives one
mathematically possible explanation for a discrepancy in the published
measurements. It cannot identify how the source software actually counted.

**All 29 original whole-tumor failures stand.** Whole-tumor loss, threshold
rates, bounds and the planned comparison with enhancing tumor remain
withheld. The [regional results](IVYGAP-AGREEMENT-RESULTS.md) are unchanged.
This audit reuses the same measurements and adds no people or images.

## Why the rules can disagree

Imagine a location marked as enhancing tumor in one segmentation and
edema in the other. If each workflow first merges all tumor labels, that
location contributes to shared tumor. If the calculation first compares
each tissue label separately and then adds up the matches, that location
does not contribute. The total amount of tumor in each segmentation
stays the same.

The [published audit plan](https://github.com/alovladi007/CERBRO-OS/blob/285522de994de0ca3725af55cbd8ecb98d87fd98/docs/IVYGAP-CONSISTENCY-PLAN.md)
specified two tests for whole-tumor Dice and Jaccard. Both kept precision,
sensitivity and accuracy on the binary region definition. Only the
intersection term for Dice and Jaccard changed between tests. Under
binary union it counted all locations marked tumor by both workflows.
Under pooled same-label counting it added the matching intersections for
enhancing tumor, nonenhancing tumor and edema.

## What passed the checks

Of 37 people in the collection, 31 had paired segmentations and six did
not. The public table contains 29 paired rows, leaving two unavailable.
Three regional zero-Dice observations occurred in **one** row. Excluding
that row left 28 eligible for the joint audit. There were no further
exclusions for missing fields or nonpositive precision or sensitivity.
All 28 also had specificity for every region.

| Mutually exclusive outcome | Primary | Primary on complete specificity support | With specificity required |
| --- | ---: | ---: | ---: |
| A region failed in isolation | 0 | 0 | 0 |
| Regions failed the joint hierarchy | 0 | 0 | 0 |
| Neither counting rule fit | 0 | 0 | 0 |
| Binary union alone fit | 0 | 0 | 0 |
| Pooled same-label alone fit | 28 | 28 | 28 |
| Both rules fit | 0 | 0 | 0 |
| **Eligible rows** | **28** | **28** | **28** |

All 28 reached the two counting tests in each column. The columns reuse
the same rows. The original [validation stop](IVYGAP-AGREEMENT-STOP.md)
already ruled out binary consistency at the earlier tolerance. The new
finding is that the pooled interpretation survives the simultaneous
constraints, including those on tumor core.

## What compatibility establishes

The verifier asks whether a common measurement domain, including
background, can accommodate the reported fractions. It treats enhancing
and nonenhancing tumor as disjoint components of tumor core, then adds
edema to form whole tumor. At each merge, any increase in shared tissue
must fit in the two available cross-label margins. The check uses one
fixed interval of ±0.000001 around each reported fraction, clipped to
[0,1]. That width is an assumption. The source's rounding policy is unknown.

For a compatible system the operator checked a positive mathematical
witness by direct substitution. For an incompatible one it verified
an exact dual bound showing that a required positive denominator or
shared mass could not be maintained. Calculations used rational arithmetic.
The new audit followed the known validation failure. Its operator evaluated
the table automatically without exporting or manually inspecting individual
observations. The original [analysis](IVYGAP-AGREEMENT-PLAN.md) and
[amendment](IVYGAP-AGREEMENT-AMENDMENT.md) were replayed unchanged first.

Other field definitions, preprocessing, registration, differences in
support or rounding could matter. The audit neither recovers spatial
geometry nor establishes the source algorithm. It gives no evidence
about which segmentation was better, longitudinal change or clinical
performance. These counts describe one export. There is no population
estimate, significance test or independent validation cohort.

## Reproducibility

The [unmodified aggregate](IVYGAP-CONSISTENCY-RESULTS.json) contains the
source commitments, prior decision identifiers, runtime and counts.
The [operator](../scripts/ivygap_consistency.py) reproduced the original
aggregate and checked 2,624 small integer configurations, eight counting
rule examples and two impossible regional controls before evaluation.
The [tests](../tests/test_ivygap_consistency.py) also cover exact boundaries,
invalid witnesses, privacy checks and the public receipt.

An initial location check refused the archive because it was inside a
Git work tree. It produced zero output bytes. The operator staged a
temporary byte- and hash-verified copy outside Git with directory mode
0700 and file mode 0600, verified it again and removed the copy after
the runs. No analysis rule, source content or permission check changed.

Two fresh sequential Linux processes completed with exit code zero
under CPython 3.12.16, NumPy 2.3.5 and one numerical thread. The output
bytes matched exactly. Both runs were below the 200 MiB peak resident
memory and 300 CPU-second limits.

| Process | Wall seconds | CPU seconds | Peak resident KiB |
| --- | ---: | ---: | ---: |
| First | 27.373 | 23.628 | 52,196 |
| Second | 33.852 | 27.474 | 52,196 |

- Aggregate SHA-256 `0327ca7328fa7a7e97ea47ca53dd8f7c44b8fd83c72d5ea3c9e0ec3278205c2b`
- Operator SHA-256 `1295a2415976c4b82de847bc3f0ee6cc83427ad9bedc136b1b7aee35d7538eb3`
- Protocol SHA-256 `ebcac14c668881133bd13e13cc57202d13e43a297aed31f20fbce6904f479f79`

To verify a permitted local copy of the original public SRI ZIP, use a
canonical absolute path to a single-link, owner-only regular file outside
Git as described in the plan. Keep both output paths private. Each command
runs one isolated pass. Compare the exact bytes before using the result.

```sh
set -eu
umask 077
export MALLOC_ARENA_MAX=2
python -I -B scripts/ivygap_consistency.py "$CEREBRO_IVYGAP_ZIP" > "$PRIVATE_OUTPUT/pass-1.json"
python -I -B scripts/ivygap_consistency.py "$CEREBRO_IVYGAP_ZIP" > "$PRIVATE_OUTPUT/pass-2.json"
cmp "$PRIVATE_OUTPUT/pass-1.json" "$PRIVATE_OUTPUT/pass-2.json"
cmp "$PRIVATE_OUTPUT/pass-1.json" docs/IVYGAP-CONSISTENCY-RESULTS.json
```

## Attribution

Pati, S., Verma, R., Akbari, H., Bilello, M., Hill, V.B., Sako, C.,
Correa, R., Beig, N., Venet, L., Thakur, S., Serai, P., Ha, S.M., Blake,
G.D., Shinohara, R.T., Tiwari, P., Bakas, S. (2020). *Data from the
Multi-Institutional Paired Expert Segmentations and Radiomic Features of
the Ivy GAP Dataset*. The Cancer Imaging Archive.
[Data DOI 10.7937/9j41-7d44](https://doi.org/10.7937/9j41-7d44).
[IvyGAP-Radiomics v2](https://www.cancerimagingarchive.net/analysis-result/ivygap-radiomics/),
updated April 23, 2023. [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
[TCIA usage and privacy requirements](https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/).
[Methods DOI 10.1002/mp.14556](https://doi.org/10.1002/mp.14556).
This work derives new aggregate compatibility checks from the released
segmentation statistics. No original scans, segmentations or participant
records are redistributed.
