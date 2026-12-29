// Cerebro OS — model cards and TRIPOD+AI reporting drafts for trainEvaluate() results.
// The TRIPOD+AI draft is organised by the checklist's sections (Collins et al., BMJ 2024;385:e078378).
// It fills what the run knows and marks everything else "[author to complete]". It does not replace
// the official checklist, which authors must still complete item by item.

const f3 = v => (Number.isFinite(v) ? v.toFixed(3) : '—');
const TODO = '[author to complete]';

/** Plain-JSON model card. meta: { dataName, dataSha256, runId, createdAt } */
export function modelCard(r, meta = {}) {
  const surv = r.task === 'survival', p = r.pooled;
  return {
    schema: 'cerebro-model-card-1',
    name: `${r.label} for ${surv ? `${r.outcome.time} / ${r.outcome.event}` : `${r.outcome.column} = ${r.outcome.positive}`}`,
    createdAt: meta.createdAt || new Date().toISOString(),
    runId: meta.runId || null,
    intendedUse: 'Research use only: hypothesis generation and methods development. Not validated for, and must not be used for, individual patient diagnosis, prognosis or treatment decisions.',
    outOfScope: ['Clinical decision support for individual patients', 'Populations unlike the training data', 'Use without external validation'],
    data: { name: r.grouping ? null : meta.dataName || null, ...(r.grouping ? {participants:r.grouping.people,inputParticipants:r.grouping.inputPeople} : {}), sha256: meta.dataSha256 || null, rows: r.n, excludedRows: r.dropped, ...(surv ? { events: r.events } : { positives: r.positives }) },
    outcome: r.outcome,
    predictors: r.features,
    preprocessing: `${r.imputation === 'iterative' ? 'Iterative imputation of numeric predictors (chained ridge regressions, as scikit-learn IterativeImputer)' : 'Median imputation of numeric predictors'} and mode imputation of categorical predictors; categorical predictors dummy-coded against the most frequent level; learned within each training fold and frozen with the model.`,
    model: { type: r.model, label: r.label, hyperparameters: r.params, seed: r.seed, engine: r.version, ...(r.tuning ? { tuning: { method: `nested ${r.tuning.folds}-fold CV`, metric: r.tuning.metric, selected: r.tuning.best } } : {}), ...(r.params.classWeight ? { classWeight: r.params.classWeight } : {}) },
    validation: { ...(r.grouping ? {participants:r.grouping} : {}), method: r.grouping ? `Participant-blocked ${r.folds}-fold validation × ${r.repeats}. Pooled scores use first-repeat held-out rows.` : `Stratified ${r.folds}-fold cross-validation${r.repeats > 1 ? ` × ${r.repeats} repeats` : ''}; out-of-fold predictions`, horizon: r.horizon,
      performance: surv
        ? { cIndexFoldMean: r.summary.mean, cIndexFoldSD: r.summary.sd, cIndexPooled: p.cIndex, cIndexCI: p.cCI ? [p.cCI.lower, p.cCI.upper] : null, brier: p.brier, ipa: p.ipa, predictedRisk: p.predictedRisk, observedRisk: p.observedRisk }
        : { aucPooled: p.auc, aucCI: r.grouping && p.lower == null ? null : [p.lower, p.upper], aucFoldMean: r.summary.mean, aucFoldSD: r.summary.sd, brier: p.brier, scaledBrier: p.scaledBrier, calibrationIntercept: p.calibration.intercept, calibrationSlope: p.calibration.slope },
      siteValidation: r.sites || null },
    subgroups: r.subgroups || null,
    limitations: [
      ...(r.grouping ? ['Fitting and pooled discrimination weight rows. People with more rows contribute more. Confidence intervals resample participants with predictions held fixed.', ...(surv ? ['Repeated rows do not define independent event histories. This procedure does not model recurrent events.'] : [])] : []),
      'Internal validation only unless site or external validation is reported; performance usually drops in new settings.',
      ...(r.subgroups?.some(s => s.small) ? ['Some subgroups have fewer than 30 events or cases; their estimates are unreliable.'] : []),
      ...(r.dropped ? [`${r.dropped} rows were excluded because the outcome was missing.`] : []),
      ...(r.params.classWeight === 'balanced' ? ['Classes were balanced with weights: predicted probabilities are not calibrated risks.'] : []),
    ],
  };
}

/** Markdown TRIPOD+AI draft. */
export function tripodDraft(r, meta = {}) {
  const surv = r.task === 'survival', p = r.pooled, card = modelCard(r, meta);
  const g = r.grouping;
  const interval = g?.interval;
  const uncertainty = interval?.lower != null ? `Participant bootstrap 95% CI ${f3(interval.lower)}–${f3(interval.upper)} from ${interval.valid} of ${interval.requested} draws, conditional on fixed predictions.` : 'No participant bootstrap interval is available.';
  const weighted = g?.accuracy ? `At probability 0.5, row-weighted accuracy was ${f3(g.accuracy.rowWeighted)} and equally weighted participant accuracy was ${f3(g.accuracy.participantWeighted)}. Participant-weighted Brier score was ${f3(g.brier.participantWeighted)}.` : '';
  const perf = g ? `${surv ? "Harrell's C" : 'AUC'} ${f3(surv ? p.cIndex : p.auc)} on first-repeat held-out rows. ${uncertainty} Fold mean ${f3(r.summary.mean)}, SD ${f3(r.summary.sd)}. Row-weighted Brier score ${f3(p.brier)}. ${weighted}` : surv
    ? `Harrell's C ${f3(r.summary.mean)} (fold SD ${f3(r.summary.sd)}; pooled out-of-fold ${f3(p.cIndex)}${p.cCI ? `, bootstrap 95% CI ${f3(p.cCI.lower)}–${f3(p.cCI.upper)}` : ''}). At ${r.horizon}: IPCW Brier ${f3(p.brier)}, index of prediction accuracy ${f3(p.ipa)}, predicted risk ${f3(p.predictedRisk)} vs Kaplan–Meier observed ${f3(p.observedRisk)}.`
    : `AUC ${f3(p.auc)} (DeLong 95% CI ${f3(p.lower)}–${f3(p.upper)}; fold mean ${f3(r.summary.mean)}, SD ${f3(r.summary.sd)}). Brier ${f3(p.brier)} (scaled ${f3(p.scaledBrier)}). Calibration intercept ${f3(p.calibration.intercept)}, slope ${f3(p.calibration.slope)}.`;
  const sites = r.sites?.length ? r.sites.map(s => `- Site ${s.site}: ${g ? `${s.people} people, ` : ''}n = ${s.n}, ${surv ? `C = ${f3(s.cIndex)}` : `AUC = ${f3(s.auc)}, calibration slope ${f3(s.slope)}`}`).join('\n') : `- Not performed in this run. ${TODO}`;
  const subs = r.subgroups?.length ? r.subgroups.map(s => `- ${s.level}: ${g ? `${s.people} people, ` : ''}n = ${s.n}, ${surv ? `C = ${f3(s.cIndex)}` : `AUC = ${f3(s.auc)}`}, observed ${f3(s.observed)} vs predicted ${f3(s.predicted)}${s.small ? ' (small: interpret with caution)' : ''}`).join('\n') : `- Not assessed in this run. ${TODO}`;
  return `# TRIPOD+AI reporting draft

Generated by Cerebro OS (${r.version}) from run ${meta.runId || '—'}. Organised by the sections of the TRIPOD+AI statement (Collins et al., BMJ 2024;385:e078378). Check every item against the official checklist before submission.

## Title and abstract
- Title: identify the study as developing/evaluating a prediction model, the target population and the outcome. ${TODO}
- Abstract: follow TRIPOD+AI for Abstracts. ${TODO}

## Introduction
- Background and rationale, including the healthcare context and existing models. ${TODO}
- Objectives: development with internal validation of a ${surv ? 'time-to-event' : 'binary'} prediction model (${r.label}). ${TODO}

## Methods
- **Data source:** ${g ? 'Private grouped dataset' : meta.dataName || TODO}. Dataset SHA-256: \`${meta.dataSha256 || TODO}\`. Study dates and setting. ${TODO}
- **Participants:** ${g ? `${g.people} participants analysed from ${g.inputPeople} available. ` : ''}${r.n} rows analysed; ${r.dropped} excluded for a missing outcome. Eligibility criteria. ${TODO}
- **Data preparation:** ${card.preprocessing}
- **Outcome:** ${surv ? `time \`${r.outcome.time}\`, event \`${r.outcome.event}\` (1 = event); ${r.events} events; prediction horizon ${r.horizon}` : `\`${r.outcome.column}\` = ${r.outcome.positive}; ${r.positives} positive cases`}. How and when the outcome was assessed, and blinding. ${TODO}
- **Predictors (${r.features.length}):** ${r.features.map(f => `\`${f}\``).join(', ')}. Definitions and timing of measurement. ${TODO}
- **Sample size:** ${surv ? `${r.events} events` : `${Math.min(r.positives, r.n - r.positives)} cases in the smaller class`} for ${r.features.length} candidate predictors. Justify (e.g. Riley et al. criteria). ${TODO}
- **Missing data:** handled by single imputation learned on training folds (${r.imputation === 'iterative' ? 'iterative chained ridge regressions for numeric predictors, mode for categorical' : 'median/mode'}). Report the amount missing per predictor. ${TODO}
- **Analytical methods:** ${r.label}; hyperparameters \`${JSON.stringify(r.params)}\`${r.tuning ? ` (tuned by nested ${r.tuning.folds}-fold CV on ${r.tuning.metric}; final choice \`${JSON.stringify(r.tuning.best)}\`)` : ''}; random seed ${r.seed}. Internal validation by ${g ? 'participant-blocked' : 'stratified'} ${r.folds}-fold cross-validation${r.repeats > 1 ? ` with ${r.repeats} repeats` : ''}; all preprocessing and tuning were repeated inside each training fold. Performance measures: ${surv ? "Harrell's C, IPCW Brier score and calibration at the horizon" : g ? 'AUC, Brier score, calibration intercept and slope' : 'AUC with DeLong CI, Brier score, calibration intercept and slope, calibration plot'}.${g ? ' All rows of each participant stayed together at every validation level. Fitting and pooled discrimination weight rows. Validation excludes repeated rows of the same person from training. The procedure does not model recurrent events.' : ''}
- **Class imbalance:** ${surv ? 'not applicable' : r.params.classWeight === 'balanced' ? `prevalence ${f3(r.positives / r.n)}; classes were balanced with weights (n / 2n_class), so predicted probabilities are not calibrated risks` : `prevalence ${f3(r.positives / r.n)}; no resampling or reweighting was applied, so predicted probabilities keep the observed prevalence`}.
- **Fairness:** ${r.subgroups ? 'performance was examined by subgroup (see Results).' : 'not assessed in this run.'} Describe the groups considered and why. ${TODO}
- **Model output:** ${surv ? `predicted survival probability at ${r.horizon} and a relative risk score` : 'predicted probability of the outcome'}.
- **Training versus evaluation:** differences in setting, eligibility, outcome or predictors between development and evaluation data. ${TODO}
- **Ethics:** approval and consent, or waiver. ${TODO}

## Open science
- Funding, conflicts of interest, protocol, registration. ${TODO}
- Data availability. ${TODO}
- Code and model availability: the frozen model and model card can be exported from Cerebro OS as JSON.

## Patient and public involvement
- ${TODO}

## Results
- **Participants:** flow of participants and characteristics, including missing data. ${TODO}
- **Model performance (internal validation):** ${perf}
- **Site (internal–external) validation:**
${sites}
- **Subgroup performance:**
${subs}
- **Model specification:** ${r.coefficients ? `${r.coefficients.length} non-zero coefficients at λ = ${f3(r.finalModel?.model?.lambda)} (${r.params.lambdaRule} rule).` : 'ensemble model; full specification in the exported model file.'}
- **Model updating:** ${TODO}

## Discussion
- Interpretation, including comparison with existing models and clinical relevance. ${TODO}
- Limitations: ${card.limitations.join(' ')} ${TODO}
- Usability and next steps (external validation, impact study). ${TODO}

---
Research use only. Not for individual patient diagnosis, prognosis or treatment decisions.
`;
}
