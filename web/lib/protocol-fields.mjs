// Labels and field order are part of the signed protocol projection.
const BASE = [
  ['title', 'Study title', 'e.g. Plasma p-tau217 and 3-year cognitive decline in amyloid-positive adults'],
  ['question', 'Research question', 'Population, intervention/exposure, comparison, outcome, timeframe (PICOT).'],
  ['hypothesis', 'Primary hypothesis', 'A testable hypothesis with the expected direction and magnitude.'],
  ['population', 'Population & eligibility', 'Inclusion/exclusion criteria, setting, recruitment and sampling.'],
  ['design', 'Design & comparator', 'Design, allocation, blinding, comparator, follow-up.'],
  ['outcomes', 'Primary & secondary outcomes', 'Measures, units, time points, primary endpoint; label exploratory outcomes.'],
  ['analysis', 'Statistical analysis plan', 'Estimand, models, covariates, confounding, missing data, multiplicity, sensitivity analyses.'],
  ['sample', 'Sample size rationale', 'Effect-size source, assumptions, power, attrition, feasibility (link a Power run).'],
  ['governance', 'Ethics & data governance', 'Approval status, consent, permitted use, access control, retention, de-identification.'],
  ['reproducibility', 'Reproducibility plan', 'Dataset IDs and versions, preprocessing, code version, environment, preregistration.'],
];
export const TEMPLATES = {
  rct: { label: 'Randomized trial (SPIRIT-style)', extra: [['randomization', 'Randomization & allocation concealment', 'Sequence generation, allocation ratio, concealment mechanism, stratification.'], ['interventions', 'Interventions', 'Each arm in replicable detail, adherence, concomitant care.'], ['harms', 'Harms & monitoring', 'Adverse event collection, data monitoring committee, stopping rules.']] },
  observational: { label: 'Observational study (STROBE-style)', extra: [['exposures', 'Exposures & confounders', 'Exposure definition and measurement, DAG or confounder rationale.'], ['bias', 'Bias', 'Selection, information and confounding bias and how they are addressed.']] },
  review: { label: 'Systematic review (PRISMA-P-style)', extra: [['sources', 'Information sources & search', 'Databases, registers, dates, full search strategy (link saved searches).'], ['selection', 'Study selection', 'Screening process, number of reviewers, conflict resolution.'], ['rob', 'Risk of bias & certainty', 'RoB 2 / ROBINS-I, GRADE approach.'], ['synthesis', 'Data synthesis', 'Effect measures, pooling model, heterogeneity, small-study effects.']] },
  generic: { label: 'General research protocol', extra: [] },
};
export const fieldsFor = p => [...BASE, ...(TEMPLATES[p.template || 'generic']?.extra || [])];
