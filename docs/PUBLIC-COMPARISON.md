# Reproduce an installed comparison

Use **Research laboratories → Reproduce public results** (`#research-labs/reproduce`). This release supports 108 comparisons across 25 analysis groups. Every comparison uses an installed group report with a checked SHA-256. No source recording, saved private analysis, external server or user-provided formula is an input.

1. Search for words from a dataset, question or condition. For example, enter `neonatal matched 10%` to find the primary reader comparison. Choose the comparison and condition. Read the population, units and two numbers. When a denominator is present, the calculation uses the numerator multiplied by the displayed scale and divided by that denominator. Reported means are used directly. Effects use the full precision available in the released measurements.
2. Use **Link to this comparison** for a public selection you can bookmark. It contains three registered identifiers for the source, study and condition. The page omits the search, workspace, run and protocol. Opening it recalculates with the installed evidence and saves nothing. A mismatched link leaves the calculation unavailable. Use a review bundle for an exact, versioned record. Open **Methods and uncertainty** to see the original experiment, comparison design and limitations. Reproducing arithmetic cannot validate the design, obtain a clinical result or replicate data collection.
3. Choose **Save calculation**. The project retains the named selection, calculation and fingerprints. A workspace backup includes this run. Manual team synchronization excludes the local run history.
4. To associate a saved calculation with a study, use **Study plans**. A pending plan links to compatible calculations for the selected primary source. A different source blocks assignment. The matching source alone does not show that the plan was followed. Read the protocol and attest to the link only if appropriate.
5. To check the result in a second profile, open **Review bundle**. Select a numbered protocol, citations and the saved run. Record limitations, changes, exclusions, failures and instructions. Inspect the exact export before sharing it. Use [the separate digest and import checks](PROJECT-BUNDLE.md) in the other profile. Verification adds no runs or private project data to that workspace.

## What the numbers mean

| Evidence | Primary study entry | Recalculation | Interpretation limit |
| --- | --- | --- | --- |
| [EEG routing](EEG-ROUTING-NATIVE-RESULTS.md) | Imagery or additional motor tasks, according to run | Correct swaps divided by all 109 people under each rule | A nonconcurrent movement recording supplies the control. No measured device fault. |
| [Sleep stages](SLEEP-TRANSITIONS-RESULTS.md) | Sleep Telemetry | Confusion-matrix diagonal divided by all epochs in each selected stratum | Pooled percentages weight longer recordings more heavily. Participant-mean changes can differ. |
| [Sleep review budgets](SLEEP-REVIEW-BUDGET-RESULTS.md) | Sleep Telemetry | Pairwise differences in participant-mean coverage of reference disagreements | The budget depends on eligible epochs. Coverage does not measure reviewer speed or human accuracy. |
| [Matched sleep stages](SLEEP-STAGE-MIX-RESULTS.md) | Sleep Telemetry | Difference between reported mean errors on supported comparisons | Unmatched changes have no comparator. |
| [CHB-MIT selection](CHB-ENRICHMENT-RESULTS.md) | CHB-MIT scalp EEG | Ratio of annotated event rates using summary seconds | Counts do not measure detection. |
| [CHB-MIT alarm burden](CHB-SIGNAL-RESULTS.md) | CHB-MIT scalp EEG | Difference between false alarms per observed hour on the original selected files and their background subset | The groups overlap and reuse one retrospective sample. |
| [Masked electrode](MASKED-RESIDUAL-RESULTS.md) | Imagery | Relative error reduction from adding a neural correction to ridge | The paired difference interval includes zero. The analysis covers development data. |
| [EEG and fMRI](CONNECTOME-CONTRASTS-RESULTS.md) | Paired EEG and fMRI | Relative mean squared error reduction against a reference | The same people contribute to many pairs. A negative reduction means the model had higher error. |
| [Calibration](IMAGERY-CALIBRATION-RESULTS.md) | Imagery | Difference in participant-mean balanced accuracy for equal blends and single models | Comparing with donors alone gives a different conclusion than comparing with one personal run. |
| [Scanner phantom](EPI-WATER-PHANTOM-RESULTS.md) | Water phantom MRI | Change in DVARS from reversing the slice order | One physical phantom, no human participants and no observed direction field. |
| [Neonatal ratings](NEONATAL-AGREEMENT-RESULTS.md) | Neonatal EEG observer labels | Pooled pair agreement minus the equal-recording mean | Specific agreement counts two matching ratings per matching pair. Each disagreement contributes one. No gold standard was assigned. |
| [Mask overlap](ANEURYSM-EXTENSIONS-RESULTS.md) | Lausanne aneurysm masks | Volume-based ceiling minus spatial Dice | An artificial translation on a measured mask tests sensitivity to displacement. It cannot measure reader accuracy. |
| [Tumor overlap](IVYGAP-AGREEMENT-RESULTS.md) | IvyGAP paired tumor measurements | Mean observed Dice loss minus the minimum implied by volumes | Four verified compartments reuse people. The withheld whole-tumor result cannot be selected. |
| [Dallas forecasts](DALLAS-FORECAST-RESULTS.md) | Memory and MRI from two releases of a single cohort | Mean absolute error for a proposed forecast minus the comparison rule | 74 recall and 69 MRI follow-ups overlap. Negative differences favor the proposed forecast. Review attrition and interval estimates. |
| [Cork EEG](CORK-CONTINUITY-RESULTS.md) | 169 hours with hourly consensus grades | Grades 2–3 minus grade 1, weighted by infant | Main groups share 16 infants. Shuffle, paired, coverage and sampling-rate checks reuse hours. The analysis cannot validate individual seconds. |
| [Matched reference panels](STATE-DONORS-RESULTS.md) | 26 held-out fMRI sessions in one group with repeat measurements | Difference in MSE reductions relative to personal history for equally sized panels | The interval for the primary difference includes zero. |
| [Neonatal interval timing](NEONATAL-INTERVAL-RESULTS.md) | Three observers, 57 active recordings | Difference in recording-mean interval participation with a timing control or another overlap rule | Agreement is undefined for 22 recordings and does not establish diagnostic truth. |
| [Controlled motion](EPI-MOTION-RECOVERY-RESULTS.md) | Six commands at a time, one acquired water phantom frame | Mean RMS distance before realignment minus the mean after realignment | All measurements share the same frame and constructed movement. |
| [Sleep exclusions](SLEEP-COVERAGE-RESULTS.md) | 42,691 rated epochs before screening | EOG-only versus EEG-only shares of exclusions, stage-specific rates versus all other stages or recurring loss across nights | Both channels failed in 339 epochs. The recurrence comparison uses overlapping pairs. Excluded epochs have no predictions. |
| [Night-to-night variation](SLEEP-REPEATABILITY-RESULTS.md) | The same 22 people on two nights | Different-person minus same-person mean absolute agreement gaps | The paired interval includes zero. Bounds on equal-stage estimates account for missing support and have no confidence level. |
| [Local EEG calibration](CONNECTOME-CALIBRATION-RESULTS.md) | 72 people and 121 EEG and fMRI sessions | Pool errors before calculating relative gain with equal center or equal person weights | Calibration improved on the original model overall. Every center lost to the training mean. |
| [Dallas follow-up timing](DALLAS-TIMING-RESULTS.md) | MRI for 69 people or recall for 74 | Subtract two six-decimal errors relative to persistence | Actual visit intervals are retrospective. Separately rounded paired differences for MRI own minus other and recall other minus issued differ by 0.000001 from this arithmetic. Both personal matching intervals span zero. |
| [Third-reader differences](NEONATAL-REVIEW-RESULTS.md) | Three rotations per recording across 79 recordings | Subtract the equally weighted yield from a matched, uniform or reversed control at the same budget | Timing draws on the entire record. These differences measure neither correctness nor review time. |
| [Cork hour selection](CORK-HOUR-CHOICE-RESULTS.md) | 16 infants with both groups represented | Minimum or maximum recorded contrast minus the recorded uniform expectation, or recorded minus shuffled uniform expectations | The extrema can come from different hours under shuffling. Only the uniform comparison pairs recorded with shuffled timing. |

## Verification boundary

The stored method `public-counts-1` uses two allowlisted keys, study and variant. It derives the source, credit, release, license, units, denominator, expression and scope from the installed code. It pins the original JSON bytes where the study distributes original JSON and the study's serialized data object where it uses that convention. Exports carry the source digest and the complete calculation fingerprint. Changing the variant, source, published aggregate, summary or displayed calculation invalidates a replay even when a new outer bundle digest is computed.

The first 66 calculations remain byte-identical to the results from `1b8f8aa1a756fd69c32012ab89286cdddf81ab17`. The test concatenates the full serialized result for each original condition in menu order with a newline after each. Its SHA-256 is `3ba74e1ed9d4632390a19f80b5c488d348cc516526d48085a393230a80ebc2ca`. This covers the attribution and limitations as well as the numerical summary. The expanded test saves and verifies all 108 calculations in batches of at most eight.

The verification checks sharing consistency within the release. Independent analysis from the original signals, estimates of uncertainty, annotation quality and protocol adherence require separate review.

```sh
node --test --test-concurrency=1 tests/public-*.test.mjs tests/project-bundle.test.mjs tests/study-plan.test.mjs
python -B tests/public-comparison-browser.py
```

## Independent arithmetic check of all 108 conditions

Run these commands in a trusted checkout with Python 3.12 and Node 20 or newer. No local study cache or network access is needed.

```sh
python -I -B scripts/public_comparison_audit.py
python -I -B tests/test_public_comparison_audit.py
```

The [Python reader](../scripts/public_comparison_audit.py) uses two paths. Node calls the installed comparison function in menu order. Python independently reads 25 pinned public reports, extracting JSON from the data modules as text. It reconstructs both operands for every selection without calling the workspace selectors. It treats decimal strings as exact fractions and checks each published numerator, scaled value and effect within an absolute tolerance of 10⁻¹². Denominators and scales must match exactly. For reported means it checks the published value and requires an absent denominator. It cannot reconstruct individual observations behind a mean.

For example, the sleep staging screen sums the diagonal of each confusion matrix. The independent reader starts with epochs both classifiers got right, then adds lost decisions for EEG alone or corrected decisions for EEG plus the eye channel. For the 4,364 stage changes, that gives 2,545 and 2,487 correct epochs respectively. The routing check likewise uses paired outcomes. The reader reconstructs sleep transfer weights from the five stage shares and gains, and checks that the selected CHB-MIT time agrees across the selection and alarm studies. It retains the IvyGAP whole-tumor hold.

On December 30, 2026 two fresh processes agreed on all 216 operands, including 45 rows with explicit denominators. They reproduced 94 differences, 13 relative reductions and one ratio. The catalog of complete newline-delimited results from [the reviewed revision](https://github.com/alovladi007/CERBRO-OS/commit/d8502d2437cced8e6a55b812d87eafa3e2c014bf) had SHA-256 `650f89c5f461cf5bf6bac162c3227ee0577c1cf93c042e48ec8f5573ab9a0b73`. The audit summary had SHA-256 `8d0a5602caf65ce96946c0798e48916a165fd750c4d77e1b3b02cb4a864c6e78` including the final newline. The [seven tests](../tests/test_public_comparison_audit.py) include changed counts at the same rate, changed means at the same difference, repeated or omitted conditions and an altered source fingerprint.

A nonzero exit withholds confirmation. Investigate the version, source bytes, formula and operands separately before adopting any new fingerprint. This comparison uses the same published data and known results. It provides a separate arithmetic implementation. It does not establish independent study replication, verify the original recordings, recalculate the confidence intervals or substitute for an external review.

## Compare linear sleep classifiers

In **Research laboratories → Compare sleep studies**, choose full recordings or the retrospective sleep window. Compare observed performance, apply either study’s stage shares to both studies, or give the five stages equal weight. The [measured counts and reweighting analysis](SLEEP-TRANSFER-MIX-RESULTS.md) explain the eight choices. The browser checks the source matrices, paired corrections, checkpoint and coverage before computing the result. It independently checks the missing-epoch bounds using the coefficients of each stage.

**Reproduce and save** carries the window and weights into the comparison tool. Telemetry is the primary target for study plans. Both Cassette and Telemetry contribute to every comparison. The evidence fingerprint covers the ordered input commitments and plan. **Methods and uncertainty** returns to the selected weights. Exports include the observed counts and the scenario, with measurements in fractions. The earlier 100 comparison records retain their original fingerprints.
