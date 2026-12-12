# Scientific provenance coverage audit

Scope: successful computations and evidence verification in the current browser tools, not UI navigation,
formatting, failed input validation, independent clinical validation, or a tamper-proof audit service.
The v2 record fingerprints JSON serialization of input/result. For sensitive row-level inputs only the
digest and explicitly selected metadata are kept; aggregate summaries can still disclose information
about small cohorts. Some full-result digests include elapsed time, so they fingerprint the exact
output rather than promising bitwise reproducibility. A hash alone is not an identity or signature.

| Route | Run identifiers / coverage |
|---|---|
| Cohort explorer | cohort-profile, cohort-descriptives, cohort-correlation-matrix |
| Hypothesis tests | two-group-comparison, k-group-comparison, paired-t-test, chi-square, correlation, multiplicity-adjustment |
| Regression / survival | ols-regression, kaplan-meier |
| Oncology | cox-ph, cumulative-incidence, rmst, tumour-response, simon-two-stage, boin-boundaries, exact-binomial-interval, recist-assessment |
| ML | ml-train, ml-clusters, ml-optimism-bootstrap, ml-external-validation |
| Signal | signal-welch-psd (includes filtered/raw Welch, spectrogram and artifact result digest) |
| Meta / power | meta-analysis, meta-hedges-g, meta-two-by-two, power-sample-size |
| Oncology data / trials | tumour-mutational-burden, alteration-survival, biomarker-trial-finder, mutation-landscape |
| Review / synthesis | paired-screening-agreement, journal-appraisal, journal-synthesis, decision-curve-uncertainty |
| Genes / models | gene-dossier, model-inference |
| Device / replay | device-twin-calibration, twin-registration, twin-qualification, twin-qualification-verification, recording-replay, recording-replay-verification, phantom-replay, phantom-replay-verification |

Correction: previous instrumentation omitted the cohort profile/correlation, BOIN, exact binomial
interval, RECIST, effect-size converters and twin/phantom verification. These now record successful
computations. The ML clustering request and bootstrap configuration are captured at invocation
rather than reconstructed from controls after the worker returns. Full result digests are still
not universal (e.g. generated power curves, survival/oncology plot derivatives and post-hoc
display filters); failure events and user edits to derived data are not logged systematically.
Automatic logging is local and best effort if browser storage is full or conflicting.

Verification: `tests/provenance.test.mjs` checks record content and private input omission;
`tests/provenance-browser.py` checks actual cohort, oncology and conversion UI workflows using
synthetic data; `tests/twin-browser.py` checks qualification and reviewer verification records.
The phantom report test requires the specific external replay kit and is not run by CI.
Other routes are statically audited here; full browser coverage and independent reproducibility
qualification remain release work.
