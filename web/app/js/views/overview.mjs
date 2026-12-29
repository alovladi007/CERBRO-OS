import { store } from '../store.mjs';
import { esc, icon, pageHead } from '../ui.mjs';

const TOOLS = [
  ['Evidence search', 'Europe PMC, PubMed and ClinicalTrials.gov in one query, de-duplicated, with saved-search monitoring.', 'evidence'],
  ['Screening & PRISMA 2020', 'Keyboard-driven include/exclude decisions with recorded reasons and a live flow diagram.', 'screening'],
  ['Dataset discovery', 'Live search across OpenNeuro and DANDI with versions, plus a directory of major repositories.', 'datasets'],
  ['Statistics & regression', 't-tests, non-parametric tests, ANOVA, χ², correlation, OLS regression, multiplicity control.', 'lab/stats'],
  ['Signal studio', 'Welch PSD, zero-phase filtering, spectrogram, band power and the aperiodic 1/f exponent.', 'lab/signal'],
  ['Meta-analysis & power', 'REML, Paule–Mandel and DL random effects, Hartung–Knapp, Egger’s test, exact noncentral-t power.', 'lab/meta'],
];

export async function resolve(params) {
  if (params[0]==='observation') return import('./research-observation.mjs');
  if (params[0]==='operations') return import('./pilot-review.mjs');
  if (params[0]==='plan') return import('./study-plan.mjs');
  return {render};
}

function sleepAssignments({ open, checked, unverified }) {
  const states = { pending: 'Awaiting review', investigate: 'Needs investigation' };
  return `<h3>${open.length} open · ${checked} checked</h3>
    ${unverified ? `<p class="error">${unverified} saved sleep ${unverified === 1 ? 'record needs' : 'records need'} verification.
      Check the <a href="#library/runs">run history</a> and queue a fresh result if necessary.</p>` : ''}
    ${open.map(({ digest, study, state }) => state === 'held'
      ? `<a class="list-row" href="#library/runs"><div><strong>${esc(study)} · Needs verification</strong>
          <p>Review the latest record and the order of decisions before relying on this assignment.</p></div></a>`
      : `<a class="list-row" href="#research-labs/sleep-review/${digest}">
          <div><strong>${esc(study)} · ${states[state]}</strong><p class="mono">${digest.slice(0, 12)}</p></div>${icon('external', 15)}</a>`).join('')}
    ${open.length || checked || unverified
      ? '<p class="small muted">Counts reflect local decisions on matching published results. Reviewer identity and independence remain unverified.</p>'
      : '<p class="muted">Use Queue for review on a sleep result to keep a copy of its settings in this project.</p>'}`;
}

function projectReview(project, hasSleep) {
  const count=Array.isArray(project.studyPlans)?project.studyPlans.length:0;
  const plans=count ? (count===1?'1 saved study plan':count+' saved study plans') : 'Plan a study';

  const protocol = project.protocols[0];
  return `<div class="section-head"><h2>Project review</h2><a class="btn primary" href="#overview/plan" id="overview-plans">${plans} →</a></div>
    <p class="muted">Choose a dataset version, freeze a protocol and track analysis and review in this project. <a href="#library/runs">Run history</a></p>
    <div class="grid2">
      <section class="card">
        <div class="eyebrow">Current protocol</div>
        ${protocol ? `<h3><a href="#protocols/${encodeURIComponent(protocol.id)}">${esc(protocol.title)}</a></h3>
          <p>Draft version ${esc(protocol.version || 1)}</p>` :
          '<h3>Define your question and outcomes</h3><p><a href="#protocols/new">Start a study protocol</a></p>'}
        <div class="actions"><a class="btn small" href="#paired-review/assignments">Assign reviewers</a>
          <a class="btn small" href="#library/bundle">Review bundle</a></div>
        <hr class="divider">
        <div class="eyebrow">Sleep-EDF Expanded · 1.0.0</div>
        <h3>Compare sleep-stage errors</h3>
        <p>Recalculate the published results and exchange a review file with a colleague.</p>
        <a class="btn primary" href="#research-labs/sleep-review">Review sleep results</a>
      </section>
      <section class="card"><div class="eyebrow">Local assignments</div>
        ${count?'<div id="overview-study-queue" style="overflow-wrap:anywhere" role="status">Checking study plans…</div><hr class="divider">':''}
        <div id="overview-sleep" role="status">${hasSleep ? '<p>Checking saved sleep reviews…</p>'
          : sleepAssignments({ open:[], checked:0, unverified:0 })}</div>
        <div class="actions"><a class="btn small" href="#lab/recipes">Replay a table</a>
          <a class="btn small" href="#account">Team jobs</a>
          <a class="btn small" id="overview-operations" href="#overview/operations">Replay and recovery</a></div>
        <p class="small muted">Review records stay in this browser and are excluded from project sync.</p>
      </section>
    </div>`;
}

export async function render(main) {
  const p = store.project, screened = Object.values(p.screening), included = screened.filter(s => s.decision === 'include').length;
  const lastRun = p.runs[0], lastSearch = p.searches[0];
  const hasSleep = p.runs.some(r => r?.tool === 'sleep-review');
  const recentHash = typeof lastRun?.inputSha256 === 'string' && /^[a-f0-9]{64}$/.test(lastRun.inputSha256)
    ? lastRun.inputSha256.slice(0, 12) : '';
  main.innerHTML = pageHead('Overview', esc(p.name), '', `<a class="btn primary" href="#evidence">${icon('search', 15)} New search</a><a class="btn" href="#protocols/new">New protocol</a>`)
    + `<div class="grid3 tools">
        <a class="tool" href="#research-labs/study-inventory"><span class="num-label">Published results</span><h3>Explore studies</h3><p>Inspect cohorts, model comparisons and source checks.</p></a>
        <a class="tool" href="#lab/signal"><span class="num-label">Local analysis</span><h3>Analyze a recording</h3><p>Choose CSV as the signal source to process a file locally.</p></a>
        <a class="tool" href="#research-labs/signal-reliability"><span class="num-label">Synthetic inputs</span><h3>Run a demonstration</h3><p>Test signal recovery under different levels of interference.</p></a>
      </div>`
    + `<div class="stats">
        <a class="stat" href="#library"><span>Saved records</span><strong>${p.papers.length}</strong><small>Literature and trials</small></a>
        <a class="stat" href="#screening"><span>Screened</span><strong>${screened.length}</strong><small>${included} included</small></a>
        <a class="stat" href="#protocols"><span>Protocols</span><strong>${p.protocols.length}</strong><small>Structured drafts</small></a>
        <a class="stat" href="#library/runs"><span>Analysis runs</span><strong>${p.runs.length}</strong><small>With SHA-256 provenance</small></a>
      </div>`
    + projectReview(p, hasSleep)
    + `<div class="section-head"><h2>Toolkit</h2><a href="#lab">Open the analysis lab →</a></div>
      <div class="grid3 tools">${TOOLS.map(([h, t, href], i) => `<a class="tool" href="#${href}"><span class="num-label">${String(i + 1).padStart(2, '0')}</span><h3>${h}</h3><p>${t}</p></a>`).join('')}</div>`
    + `<div class="grid2" style="margin-top:36px">
        <section><div class="section-head" style="margin-top:0"><h2>Recent activity</h2></div>
          ${lastSearch ? `<a class="list-row" href="#evidence/${encodeURIComponent(lastSearch.query)}"><div><h3>${esc(lastSearch.query)}</h3><p>Search · ${new Date(lastSearch.lastRun).toLocaleString()} · ${lastSearch.lastCount ?? 0} records</p></div>${icon('external', 15)}</a>` : ''}
          ${lastRun ? `<a class="list-row" href="#library/runs"><div><h3>${esc(lastRun.tool)}</h3><p>Analysis · ${new Date(lastRun.at).toLocaleString()} · <span class="mono">${recentHash}</span></p></div>${icon('external', 15)}</a>` : ''}
          ${!lastSearch && !lastRun ? '<p class="muted">Nothing yet. Start with a search, or load the synthetic cohort in the analysis lab.</p>' : ''}
          <div class="section-head"><h2>Starting points</h2></div>
          ${[['Neurodegeneration', 'Alzheimer disease plasma p-tau217 biomarker'], ['Neurophysiology', 'EEG aperiodic exponent aging'], ['Neurovascular', 'stroke rehabilitation brain-computer interface'], ['Movement disorders', 'Parkinson disease digital biomarkers wearable']].map(([h, q]) => `<a class="list-row" href="#evidence/${encodeURIComponent(q)}"><div><h3>${h}</h3><p>${esc(q)}</p></div>${icon('search', 15)}</a>`).join('')}
        </section>
        <section><div class="section-head" style="margin-top:0"><h2>From question to study</h2></div><ol class="steps">
          <li><div><strong>Map the evidence</strong><span>Federated search, saved queries and alerts for new records.</span></div></li>
          <li><div><strong>Screen transparently</strong><span>Recorded decisions and reasons feed the PRISMA diagram.</span></div></li>
          <li><div><strong>Find the data</strong><span>Versioned open datasets; licences checked at source.</span></div></li>
          <li><div><strong>Analyze with verified methods</strong><span>Engines tested against SciPy reference values.</span></div></li>
          <li><div><strong>Write the protocol</strong><span>SPIRIT-, STROBE- and PRISMA-P-style templates.</span></div></li>
          <li><div><strong>Reproduce</strong><span>Every run carries its method version and input fingerprint.</span></div></li>
        </ol></section>
      </div>`;
  const planTarget=main.querySelector('#overview-study-queue');
  if (planTarget) {
    const stamp=p.updatedAt;
    try {
      const {homePlanReview}=await import('./study-plan.mjs');
      const content=await homePlanReview(p);
      if (store.project!==p || stamp!==p.updatedAt) throw Error();
      if (planTarget.isConnected) planTarget.innerHTML=content;
    } catch {
      if (planTarget.isConnected) planTarget.textContent='Unable to check this queue. Open the saved study plans to check the records.';
    }
    if (!planTarget.isConnected || store.project!==p) return;
  }
  if (hasSleep) {
    const target = main.querySelector('#overview-sleep'), stamp = p.updatedAt;
    try {
      const { inspectSleepQueue } = await import('../../../lib/sleep-plan-checks.mjs');
      const queue = await inspectSleepQueue(p);
      if (store.project !== p || stamp !== p.updatedAt) throw Error();
      if (target.isConnected) target.innerHTML = sleepAssignments(queue);
    } catch {
      if (target.isConnected) target.textContent = 'Sleep reviews could not be checked. Reopen this project and check the run history.';
    }
  }
}
