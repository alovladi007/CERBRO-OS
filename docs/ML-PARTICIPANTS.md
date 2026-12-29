# Participant-blocked model validation

In **Analysis lab → Machine learning → Train & validate**, load a de-identified table and select **Participant key** for repeated windows, sessions or visits. Use a stable key across all records of each person. The default **Independent rows** keeps the existing row workflow and method version. It assumes independent observations.

The participant option asks how a procedure performs on people excluded from training. It cannot establish prospective, external or clinical validity. It does not test time order, family or site independence, overlapping identifiers across datasets, or feature construction before import. Review these risks separately. Frozen-model external validation remains a separate row-based tool.

## Leakage checks

- Keys are required even on rows later excluded for invalid or missing outcomes. Text is normalized using NFKC, trimmed and lowercased. Integer spellings with leading zeros or a zero decimal part are treated as the same key. Use distinct text prefixes if such spellings mean different people. Pass large numeric codes as strings.
- The key, common identifier names and exact key copies are excluded. With repeated people, one-to-one recodings among observed values are excluded from predictors, site and subgroup roles. This conservative screen may reject a unique baseline measurement. A survival time can legitimately be unique per person, but direct copies of the key cannot serve as times. The engine checks both the input and retained rows.
- No automatic screen detects every proxy, corrupted alias or combination of features that identifies a participant. Remove names, dates, IDs, post-outcome information and other proxies before analysis. Use neutral column names and category labels. Features derived using other people’s outcomes can invalidate the design even when the folds pass.

## Method

Supply the optional column name `participant` to `trainReport` or `trainEvaluate`. The saved grouped run uses `ml-participant-report-v1`. The original `ml-train-report-v1` has no grouping field.

Seeded assignment shuffles ties, prioritizes larger blocks and seeds folds with people contributing both classes or separate contributors for each class. Remaining people are assigned to balance class-specific row counts and participant counts. Each person appears in exactly one test fold per repeat. Each binary class must occur in at least as many people as folds. Survival requires a preset positive horizon, at least two people per fold, an event contributor per fold and comparable validation pairs. The existing minimum of five observations per binary class or five events still applies.

Inner folds use only the corresponding training participants. Every split checks disjointness and learns imputation and categorical encoding again. Optional tree, forest and boosting searches use three inner folds and grids based on declared feature count. Elastic nets use up to five inner folds by default, reduced to participant support with a minimum of two. Penalties compare the same fractions of each training fold’s own maximum down to 0.0001. Logistic class weights use the training prevalence and inner validation uses unweighted loss. Cox tuning uses the difference in partial log likelihood on the combined and training risk sets.

Insufficient support stops fitting without switching to row splits. A site analysis requires a single observed site per included person. Site refits nest tuning and record failures separately. The final fit repeats tuning on all retained people. The run record includes anonymous row and participant counts in outer, tuning, site and final refit partitions.

## Reading results

Pooled scores use first-repeat held-out predictions. Fold means and spread cover all repeats. Fitting and pooled discrimination weight rows. Accuracy counts a prediction of at least 0.5 as positive. Row-weighted accuracy averages correctness over rows. Participant-weighted accuracy averages each person’s fraction correct with equal participant weights. Binary Brier scores use the same two conventions on squared errors. A person with changing labels can contribute to both outcome classes. Survival metrics describe rows and do not model recurrent events.

The pooled AUC or Harrell’s C interval takes the 2.5th and 97.5th percentiles of 200 participant bootstrap draws with replacement. Each draw keeps all rows of a sampled person together. Predictions stay fixed, so the interval omits refitting and model selection uncertainty. It is withheld below 190 comparable draws or above 100,000 binary or 500 survival rows. Grouped displays omit row-based calibration intervals, optimism correction and decision curves.

Key values, row assignments and source filenames are omitted from grouped exports. The run retains the key column name, dataset digest, settings and aggregate results. Model files can contain learned category levels, thresholds and event times. Reports can expose small subgroup results. Keep exports private unless reviewed for disclosure risk.

## Checks

Run `node --test tests/ml-participants.test.mjs` and `python tests/ml-participants-browser.py` with Playwright and Chromium available. A synthetic adversarial fixture repeats a unique combination of channels six times for each of 24 people with arbitrary labels. A row split scores 100% accuracy and a person split scores 50%. This is a leakage demonstration, not a measured effect in a real cohort.
