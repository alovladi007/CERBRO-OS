# Could two counting rules explain the IvyGAP consistency stop?

## Question and information boundary

A location called enhancing tumor in one segmentation and edema in the
other counts as shared tumor if labels are merged first. It contributes
nothing to the sum of same-label intersections. Can the reported regional
measurements and whole-tumor fields coexist under either counting rule,
on one common measurement domain?

This is a prospective **arithmetic audit** of a previously studied export.
The [plan](IVYGAP-AGREEMENT-PLAN.md), [stop](IVYGAP-AGREEMENT-STOP.md),
[amendment](IVYGAP-AGREEMENT-AMENDMENT.md) and
[regional results](IVYGAP-AGREEMENT-RESULTS.md) are known. All 29
whole-tumor (WT) rows failed the Dice identity using precision and
sensitivity. Their Dice agreed with Jaccard and with the harmonic mean of
two error complements. These facts motivated the question. The plan is
written using public code and reports only, before opening the table for
this audit or testing the new constraints. The earlier analysis was not
blinded to those failures. The new operator must process all rows without
manual inspection, row diagnostics or adaptive analysis.

**Keep the original 29 failures and all withheld endpoints.** Never
estimate WT loss, a substitute WT score, any WT cutoff rate or any
enhancing-tumor versus WT contrast. No relabeling, field swaps, candidate
column searches, inferred patient matches, mask fitting or adjudication.
The output is a count of arithmetic contradictions under explicit assumptions.

## Frozen sources and permissions

Use the same privately staged [TCIA IvyGAP-Radiomics v2](https://www.cancerimagingarchive.net/analysis-result/ivygap-radiomics/)
derivative, updated 2023-04-23, under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
and [TCIA usage and privacy requirements](https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/).
Credit Pati, S., Verma, R., Akbari, H., Bilello, M., Hill, V.B., Sako, C.,
Correa, R., Beig, N., Venet, L., Thakur, S., Serai, P., Ha, S.M., Blake,
G.D., Shinohara, R.T., Tiwari, P., Bakas, S. (2020). *Data from the
Multi-Institutional Paired Expert Segmentations and Radiomic Features of
the Ivy GAP Dataset*. The Cancer Imaging Archive.
[Data DOI 10.7937/9j41-7d44](https://doi.org/10.7937/9j41-7d44).
[Methods DOI 10.1002/mp.14556](https://doi.org/10.1002/mp.14556).
Attribute the release and identify the new consistency checks as our
transformation. The ZIP, CSV, identifiers and row-level material stay
private. No downloads, external linkage, reidentification, controlled
images, other archive members, clinical records or outcomes.

Use only the original reader's exact ZIP (17,190,100 bytes) and exact
SRI segmentation statistics member (15,010 bytes). Require a canonical
absolute path outside Git, a private owner-only 0700 directory and
single-link, owner-only 0600 regular file. Verify these SHA-256 commitments
before and after evaluation.

| Input | SHA-256 |
| --- | --- |
| SRI ZIP | `9a84f3f256877781b6641dc1f03262085104e6a268d17f69b8fb8f06f347564d` |
| `segmentationStats_upenn2cwru_no32-42.csv` | `c6a982ff8f43e83baf23fad27e3ac873b216dda47ea77da5638d5bac9f468ea3` |
| [Original verifier](../scripts/ivygap_agreement.py) | `5a5b17c367e6b692c8144399ef0683883c29b7b884e43d2661b549d23ec66824` |
| [Original aggregate](../web/lib/ivygap-agreement-evidence.mjs) | `c24702c87b345935cd4576af38c3d38402d2d1b8aa44ab2e38ca85b93fb86dc6` |
| [Original plan](IVYGAP-AGREEMENT-PLAN.md) | `3ca56fb5750b922bda8e65abe5e71dcf90f64e90aa2eea1e82d7e3d6d47d9f6b` |
| [Stop](IVYGAP-AGREEMENT-STOP.md) | `f5ae39408a15f6c56b3436c3288b1f67fa0d684e76de7b3ab497992bfb2a028b` |
| [Amendment](IVYGAP-AGREEMENT-AMENDMENT.md) | `ac3ebe973edc33709d3427ee263844384333ea653dbe006eea3cee0cabd92216` |
| [Regional results](IVYGAP-AGREEMENT-RESULTS.md) | `f26b92075ece1279f7985ad6a71471a80e3a56bc042a8678229df64a17bbc886` |

Replay the unchanged original analysis exactly against its parsed public
aggregate, including the stop diagnostics at tolerance 0.0001. Require
37 people, 31 paired, six unpaired, two paired absent and 29 distinct
table rows. Require 28 validated and one zero-Dice entry each in enhancing
tumor (ET), nonenhancing tumor (NET) and tumor core (TC), 29 validated in
edema (ED) and all 29 WT failures. Any drift blocks the new release.

## Support and precision

Use the original header, strict CSV rules, numeric validation and missing
sentinels. Parse the new Accuracy and Specificity checks in [0,1] for
all five regions. A malformed or out-of-range entry stops the audit.
Exclude in order, once per person, any row with a zero-Dice region, then
any missing required Dice, Jaccard, Precision, Sensitivity or Accuracy,
then nonpositive Precision or Sensitivity anywhere. Keep all remaining
rows, including extremes, as primary support. Missing Specificity restricts
only the secondary check. Count exclusions jointly across regions. Do
not assume the three zero entries identify three distinct people.

Use exact base-ten rationals. For every ratio used below, intersect
the printed value plus or minus **0.000001** with [0,1], inclusive.
This fixed absolute envelope admits one unit in the sixth decimal
place. Treat this as a measurement assumption. The source's exact
formatting policy is unknown. No adaptive rounding, relative tolerance
or second width.
It cannot absorb the known WT contradiction. The harmonic mean of two
positive ratios changes by at most twice their largest absolute change,
so the combined discrepancy allowed with Dice is at most 0.000003.
The original validation rule remains unchanged.

## Feasibility model

Use a common positive measurement total `T` within a row. For each
region let `A` and `B` denote its mass in the two segmentations and `X`
the shared mass after merging labels belonging to that region. These
are anonymous mathematical variables with arbitrary common units. The
table need not contain absolute volumes. Require
`0 < X ≤ min(A,B)` and `A+B−X ≤ T`. In every region constrain

| Reported field | Quantity enclosed by its interval |
| --- | --- |
| Precision | `X/A` |
| Sensitivity | `X/B` |
| Accuracy | `(T−A−B+2X)/T` |
| Specificity, secondary only | `(T−A−B+X)/(T−B)`, requiring `T>B` |
| Dice, where specified below | `2Y/(A+B)` |
| Jaccard, where specified below | `Y/(A+B−Y)` |

Use these orientations throughout. Neither segmentation is a reference
truth. For a fraction `N/D` constrained to `[l,u]`, use both linear
inequalities `lD ≤ N ≤ uD`. Require `Y=X` for the four non-WT regions.
Leave WT Dice and Jaccard out of the common model. Overlap, signed volume
similarity and the two errors enter only the original frozen checks.
Do not use Hausdorff. Assume Accuracy includes background on the same
support across regions. A failure can implicate this assumption.

Treat ET, NET and ED as disjoint within each segmentation. Merge ET and
NET to TC, then TC and ED to WT. At each merge of left and right children
`L,R` into `U`, sum both margins `A_U=A_L+A_R`, `B_U=B_L+B_R`. Thus
the hierarchy has six leaf margins and five shared masses. Require

```text
0 ≤ X_U − X_L − X_R ≤ min(A_L−X_L, B_R−X_R) + min(A_R−X_R, B_L−X_L).
```

The extra shared mass must come from cross-label assignments in the
two directions. Each direction is bounded by both available margins.
Implement the upper bound by all four sums choosing one argument from
each minimum. This forbids gaining arbitrary overlap on merging. TC
supplies a measured intermediate union check. No spatial or integral
voxel realization is assumed.

## Prespecified comparisons

1. Check each region in isolation under its common constraints. Then
   test all five together with both merges. A failure in isolation is
   a local inconsistency. A joint failure after local success implicates
   the shared-domain or hierarchy assumptions. Keep these categories
   separate. Neither is evidence for a WT counting rule.
2. For every jointly feasible row test two additions separately, always
   starting from the full common system. **Binary union** uses
   `Y_WT=X_WT`. **Pooled same-label** uses
   `Y_WT=X_ET+X_NET+X_ED`. In each addition impose both reported WT
   Dice and Jaccard intervals on the indicated numerator under the same
   total WT margins. Neither addition changes WT Precision, Sensitivity
   or Accuracy. No field is fitted then substituted into another.
3. The **primary result** is the count compatible with pooled same-label
   counting alone among all primary-support rows. Report the complete
   mutually exclusive counts for local failure, hierarchy failure,
   neither, binary only, pooled only and both. Reconcile their sum with
   primary support and the entire 29-row accounting. Also show the count
   reaching the two additions. The earlier Dice failure implies binary
   only and both must be zero. Any contrary result stops release for
   verification. The new information is whether pooled counting survives
   all constraints. Reproducing the original failure is a control.
4. On complete Specificity support repeat the same partition with the
   additional constraint in every region. Verify that no infeasible
   system becomes feasible on adding a constraint, row by row. Report
   the primary partition on that same subset for comparison. Suppress
   a partition with fewer than two contributors and report only its
   support and status. No subgroup tables, probabilities, uncertainty
   intervals, significance tests, participant rankings or pooled rates.

## Exact checks and release gates

All constraints are homogeneous. Add `T ≤ 1` and maximize a nonnegative
common margin `t` with `t ≤ X` in each region and, when applicable,
`t ≤ T−B`. Positive feasibility is equivalent to `t>0` because a
positive solution can be scaled to `T=1`. Use deterministic exact
rational linear programming with the zero solution as the initial
feasible point, slack variables and Bland's rule for ties. Stop after
5,000 pivots per system if unresolved. No numerical epsilon.

Verify every positive certificate by direct substitution into the
original ratios and the two explicit minima. For a negative result,
write the inequalities as `M v ≤ b`, `v ≥ 0`, with objective vector
`c` selecting `t`. Require an independently checked exact dual witness
`y ≥ 0`, `yᵀM ≥ cᵀ`, `yᵀb=0`. Thus no positive margin can exist.
Keep all variables, optimizer states and certificates in memory only.
A solver limit, absent certificate or failed verification stops the audit.

Before private evaluation test the merge bounds against exhaustive
nonnegative integer cross-counts on domains of size one through five.
Use generated exact pairs with two matched units in each foreground
label, two matched background units and one extra ET-to-NET unit.
The binary WT pair (Dice, Jaccard) is (1,1) and the pooled pair is
(6/7,3/4). Require each to pass only its intended addition. Require
(1/2,1/3) to fail both and a fully matched control to pass both.
Also test inconsistent Accuracy and Specificity, missing and zero fields,
closed interval boundaries, common scaling, impossible hierarchy,
degenerate zero-only feasibility and tampered positive and dual witnesses.
Check CSV eligibility accounting and fail-closed handling of unsafe paths,
wrong hashes, altered earlier decisions and leaked row output.

Use Linux CPython 3.12.16, NumPy 2.3.5 for the original replay and
standard-library rational arithmetic for the audit. Run two fresh,
sequential isolated processes offline with bytecode writes disabled,
one numerical thread, no extracted files, less than 200 MiB peak RSS
and at most 300 CPU seconds each. Verify frozen inputs, plan and code
before and after each pass. Require byte-identical sorted, two-space
indented UTF-8 JSON with a final newline and no nonfinite numbers.
Publish one verified aggregate under `cerebro-ivygap-consistency-v1`
with the public protocol commit, code and input digests, source credit,
runtime versions, assumptions, control status, coverage, failure counts
and retained withholding. Record the aggregate digest and successful
two-process check separately. No identifiers, paths, traces, partial
outputs, inferred masses or row patterns. On a failed release gate retain
only the general stop reason and require a separate prospective amendment
before changing the analysis.

Compatibility only shows that the algebra admits a solution. Even a
perfect match cannot identify the source implementation, establish a
column error, validate mask geometry or show that a particular workflow
was better. A failure may reflect label definitions, different measurement
domains, background treatment, numerical precision or other differences.
This reuses the same public measurements and adds no people, scans,
clinical interpretation or independent external validation.
