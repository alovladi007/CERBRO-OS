import { $, pageHead, icon, metric, download, notice, table } from '../ui.mjs';
import { verifiedAneurysm, cohorts, stages, aneurysmLinks, aneurysmDigests } from '../../../lib/aneurysm-review.mjs';
import { mountAneurysmBoundary } from './aneurysm-boundary.mjs';

const fixed=x=>x.toFixed(6).replace('-','−');
const count=x=>x.toLocaleString('en-US');
const pct=x=>fixed(x*100)+'%';
const link=(key,name)=>`<a href="${aneurysmLinks[key]}" target="_blank" rel="noopener noreferrer">${name}</a>`;
const options=choices=>Object.entries(choices).map(([key,name])=>`<option value="${key}">${name}</option>`).join('');

// Numeric text is always present. All overlap and registration bars share the full 0–1 range.
function pairedBars(rows) {
  return rows.map(([label,value],i)=>`<div class="fc-key"><span>${label}</span><b>${fixed(value)}</b></div>
    <svg aria-hidden="true" focusable="false" width="100%" height="14" viewBox="0 0 100 14" preserveAspectRatio="none">
      <rect width="100" height="11" fill="var(--bg-sunken)"/>
      <rect width="${100*value}" height="11" fill="var(--${i?'accent':'chart-2'})"/>
    </svg>`).join('')+'<div class="fc-key muted" aria-hidden="true"><span>0</span><span>0.5</span><span>1</span></div>';
}

function intervalPlot({means:{gap},gap95:[lo,hi]}) {
  const x=v=>12+v/.2*296;
  return `<svg aria-hidden="true" focusable="false" width="100%" viewBox="0 0 320 47">
    <path d="M12 12H308" stroke="var(--line-strong)"/>
    <path d="M${x(lo)} 12H${x(hi)}" stroke="var(--accent)" stroke-width="4"/>
    <path d="M${x(lo)} 5v14 M${x(hi)} 5v14" stroke="var(--accent)" stroke-width="1.8"/>
    <circle cx="${x(gap)}" cy="12" r="5.5" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="1.5"/>
    <g fill="var(--muted)" font-size="12"><text x="12" y="39">0</text>
      <text x="160" text-anchor="middle" y="39">0.10</text><text x="308" text-anchor="end" y="39">0.20</text></g>
  </svg>`;
}

function eligibility({original,followup,included}) {
  const {inventory:v,maskAudit:m}=original;
  const {headers:h}=followup;
  return `<section class="card">
    <div class="eyebrow">One public release · ${v.maskIdentifiers} identifiers · ${v.maskSessions} annotated visits</div>
    <h2>Why did the eligible count change?</h2>
    <div class="grid2 fc-grid">
      <div id="an-strict">
        <h3>Original protocol</h3>
        <div class="result-big">${m.eligibleMasks} <small>of ${v.masks} masks eligible</small></div>
        <p>The reader rejected ${h.candidates} masks with extra header blocks and ${h.excludedNoUnits} without spatial units.
          Overlap and repeat volume were withheld. No zero score was assigned.</p>
      </div>
      <div id="an-followup">
        <h3>Separately planned follow-up</h3>
        <div class="result-big">${included.masks} <small>of ${v.masks} masks included</small></div>
        <p>The new reader checked the length of each extra block and skipped its contents.
          All ${h.candidates} candidates passed. Requiring every mask and visit for each identifier excluded one more mask.</p>
      </div>
    </div>
    <svg width="100%" height="18" viewBox="0 0 ${v.masks} 18" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect width="${included.masks}" height="16" fill="var(--accent)"/>
      <rect x="${included.masks}" width="${h.candidates-included.masks}" height="16" fill="var(--ink)"/>
      <rect x="${h.candidates}" width="${h.excludedNoUnits}" height="16" fill="var(--line-strong)"/>
    </svg>
    <div class="small">${included.masks} included · ${h.candidates-included.masks} excluded by the complete-record rule · ${h.excludedNoUnits} excluded for missing units</div>
    <p class="method-note">Both analyses used the same masks. The follow-up includes ${included.identifiers} distinct release identifiers and
      ${included.visits} visits. We treated each identifier as one person for averaging. Identity was not independently verified. The original private reader still rejects files with header extensions.</p>
    <details id="mask-reader-check"><summary>How the independent mask readers compared</summary>
      <p>Both readers made the same eligibility decision for all 198 files. They excluded 47 files without spatial units and matched the grids and every foreground voxel in all 151 eligible masks. The complete-record analysis above separately required matching identifiers.</p>
      <p>Python and Node ran the comparison offline on the original compressed files. Chromium checked generated examples. This verifies file reading only. It does not establish anatomical accuracy.</p>
      <p class="small">The first attempt stopped because of three unlisted files. The retry used the entire verified inventory in a separate directory.
      <a href="https://github.com/alovladi007/CERBRO-OS/blob/227d8bc5d9f4fa318591304dc91800c96aac5b2e/docs/ANEURYSM-READER-RESULTS.md" target="_blank" rel="noopener noreferrer">Read the comparison and limits</a></p>
    </details>
  </section>`;
}

function groupPanel({cohort,group:g}) {
  const x=g.means;
  return `<div class="eyebrow">${cohorts[cohort]} · ${g.identifiers} of ${g.expectedIdentifiers} identifiers · ${g.visits} visits · ${g.masks} masks · ${g.directions} shifts</div>
    <div class="grid2 fc-grid">
      <div>
        <h3>Agreement on a 0 to 1 scale</h3>
        ${pairedBars([['Volume ceiling',x.ceiling],['Spatial Dice',x.dice]])}
        <p class="small">The ceiling is the best Dice score possible given the two label counts.
          Spatial Dice measures the overlap at the actual locations. A score of 1 means complete agreement.</p>
      </div>
      <div>
        <h3>Mean gap in Dice</h3>
        <div class="result-big" id="an-gap">${fixed(x.gap)}</div>
        ${intervalPlot(g)}
        <p class="small">95% interval ${g.gap95.map(fixed).join(' to ')}</p>
        <p class="small muted">The dot marks the average gap. The line spans the interval from 10,000 resamples of whole identifiers.
          This chart uses a narrower scale of 0 to 0.20.</p>
      </div>
    </div>
    <div class="metrics">
      ${metric('Jaccard overlap',fixed(x.jaccard),'Intersection over union')}
      ${metric('Clipping frequency',pct(x.clipped),'Any loss at a field edge')}
      ${metric('Mean i step',x.iStepMm.toFixed(4)+' mm','First stored axis')}
      ${metric('Mean j step',x.jStepMm.toFixed(4)+' mm','Second stored axis')}
      ${metric('Mean k step',x.kStepMm.toFixed(4)+' mm','Third stored axis')}
    </div>`;
}

function repeatPanel({stage,registration:r,exactTail:t}) {
  return `<div class="grid2 fc-grid">
      <div><h3>Mean rank distance</h3>
        ${pairedBars([['Same identifier',r.within],['Different identifiers',r.between]])}
        <p class="small muted">Smaller distances mean more similar rankings. They cannot verify alignment at an aneurysm boundary.</p>
      </div>
      <div><h3>Difference in distance</h3>
        <div class="result-big" id="an-distance">${fixed(r.betweenMinusWithin)}</div>
        <p class="small">Distances between different identifiers minus distances within the same identifier.</p>
        <p class="small" id="an-tail">${t?`Across both steps, <strong>${count(t.noLarger)} of ${count(t.permutations)}</strong>
          reassignments of return visits gave the observed distance or less. The exact fraction was ${fixed(t.fraction)}.`
          :'Only the combined analysis tested every reassignment of return visits. This step has no separate permutation result.'}</p>
      </div>
    </div>`;
}

export function aneurysmPanels(selection) {
  const {cohort,stage,group:g,registration:r}=selection;
  return {shift:groupPanel(selection),repeat:repeatPanel(selection),
    status:`${cohorts[cohort]}. Mean gap ${fixed(g.means.gap)}, 95% interval ${g.gap95.map(fixed).join(' to ')}.`,
    repeatStatus:`${stages[stage]}. Mean distance ${fixed(r.within)} within identifiers and ${fixed(r.between)} between identifiers.`};
}

function measurements({followup:{groups:g,checks:c},included}) {
  const rows=Object.keys(cohorts).map(key=>{
    const {identifiers,visits,masks,directions,means:m,gap95}=g[key];
    return [cohorts[key],identifiers,visits,masks,directions,fixed(m.ceiling),fixed(m.dice),fixed(m.gap),...gap95.map(fixed)];
  });
  return `<details id="an-table"><summary>Both groups and numerical checks</summary>
    ${table(['Group','Identifiers','Visits','Masks','Shifts','Ceiling','Dice','Gap','Lower 95%','Upper 95%'],rows,
      {numeric:[1,2,3,4,5,6,7,8,9]})}
    <p class="small">Each group averages the six shifts per mask, then masks within visits, visits within identifiers and finally identifiers.
      The gap uses full precision before rounding. Shifts and multiple masks from one identifier never count as separate people.</p>
    <p class="small">Independent measurements on bounded slices and exact binary crops agreed on all ${c.shiftedPairs} comparisons.
      All ${c.rejectedAffineControls} deliberate geometry mismatches were rejected. This covered ${c.checkedCrops} candidate masks.
      The complete-record rule left ${included.directions} shifts in the analysis.</p>
  </details>`;
}

function limits({original}) {
  return `<section class="card">
    <h2>How to interpret the results</h2>
    <p>The source study used hand-drawn contours and enclosing spheres. The assignment lists did not match all released visits.
      <strong>Annotation method is unknown.</strong> The file exclusions may favor one labeling method. Spheres may include tissue outside an aneurysm.</p>
    <p>The study has no independent second tracing. It measures sensitivity to synthetic indexing errors.
      It cannot estimate how often these errors occur, establish clinical performance or verify a diagnosis.</p>
    <details id="an-source"><summary>Sources, sampling and verification</summary>
      <p>Di Noto and colleagues describe 157 people with aneurysms. The public inventory contains 156 identifiers with masks.
        The discrepancy is unresolved. We kept visits for each identifier together in a fixed split before opening outcomes.
        Both groups come from the same release. Their intervals cannot describe generalization to other hospitals.</p>
      <p>The follow-up plan was published after the initial header rejection and before scoring any voxels.
        No units or orientations were inferred. The private reader’s geometry checks were left intact.
        The follow-up required at least 50 primary and 25 replication identifiers, plus 100 masks overall.</p>
      <p>The browser verifies both published SHA-256 digests and reconciles the counts and means.
        The original ${link('source','source reader')} and the ${link('followCode','follow-up calculations')} run offline.
        Neither a source image nor a participant record enters this view.</p>
      <p class="small">Original report SHA-256<br><code>${aneurysmDigests.original}</code></p>
      <p class="small">Follow-up report SHA-256<br><code>${aneurysmDigests.followup}</code></p>
      <div class="actions">
        <button type="button" class="btn small" id="an-original-json">Original report JSON</button>
        <button type="button" class="btn small" id="an-followup-json">Follow-up report JSON</button>
      </div>
    </details>
    <p class="method-note">${link('paper','Di Noto et al., Lausanne University Hospital')} ·
      ${link('dataset','OpenNeuro ds003949 v'+original.release)} · ${link('license','CC0')}.
      The authors report regional ethics approval and a waiver of written informed consent for the retrospective study.</p>
    <p class="small">${link('originalPlan','Original plan')} · ${link('originalResults','Original results')} ·
      ${link('followPlan','Follow-up plan')} · ${link('followResults','Follow-up results')}</p>
    <div class="actions">
      <a class="btn small" href="#research-labs/vascular-review">Private vascular review</a>
      <a class="btn small" href="#research-labs/epi-phantom">Water phantom MRI</a>
      <a class="btn small" href="#research-labs/study-inventory">Study inventory</a>
    </div>
  </section>`;
}

export async function renderAneurysmReview(main) {
  main.innerHTML='<p id="an-loading" role="status">Checking the two aneurysm reports…</p>';
  const get=key=>$('#an-'+key,main);
  const marker=get('loading');
  let evidence;
  try { evidence=await verifiedAneurysm(); }
  catch {
    if(main.contains(marker)) main.innerHTML=notice('The two study reports could not be verified. Reopen the complete release in a secure browser context.','warn');
    return;
  }
  if(!main.contains(marker)) return;
  main.innerHTML=pageHead('Research / Vascular imaging','Aneurysm mask review',
    'A one-voxel shift can leave a label almost unchanged in volume while reducing its spatial overlap. Compare controlled shifts of public aneurysm annotations and a separate check of repeat MRI visits.',
    `<button class="btn primary" type="button" id="an-export" disabled>${icon('download',16)} Export review JSON</button>`)+
    `<div class="stack">
      ${eligibility(evidence)}
      <section class="card">
        <div class="eyebrow">Follow-up · Synthetic shifts of real annotations</div>
        <h2>How much disagreement can volume hide?</h2>
        <div class="grid2 fc-grid">
          <label class="field">Compare a participant group
            <select id="an-cohort" aria-controls="an-shift an-boundary-results">${options(cohorts)}</select>
          </label>
          <p class="small muted">Each label moved one index in both directions along all three axes.
            Anything outside the image was discarded. The step length depends on the axis.</p>
        </div>
        <div id="an-shift"></div>
        <span class="sr-only" role="status" id="an-status"></span>
        ${measurements(evidence)}
      </section>
      <section class="card" id="an-boundary">
        <p role="status" id="an-boundary-loading">Checking the separate boundary report…</p>
      </section>
      <section class="card">
        <div class="eyebrow">Original protocol · Secondary check · Real repeat visits</div>
        <h2>How similar were the registration rankings?</h2>
        <p>Ten identifiers had multiple annotated visits. We compared each first visit with its own last visit
          and with the other nine last visits. All 90 cross-person comparisons share those same 20 visits.</p>
        <div class="grid2 fc-grid">
          <label class="field">Registration step
            <select id="an-stage" aria-controls="an-repeat">${options(stages)}</select>
          </label>
          <p class="small muted">This check uses published quality measurements and the same release as the mask study.
            It does not depend on mask eligibility or the selected participant group.</p>
        </div>
        <div id="an-repeat"></div>
        <span class="sr-only" role="status" id="an-repeat-status"></span>
        <details id="an-ranks"><summary>How the comparison works</summary>
          <p>For each step we ranked the ten first and ten last visits separately on neighborhood correlation
            and Mattes mutual information, using average ranks for ties. One place is 1/9 of the rank range.
            Each distance averages absolute changes in rank on this scale.</p>
          <p>The combined test reassigned each last visit as a unit, keeping all four measurements together.
            It assumes return visits are exchangeable under the null. Anatomy, scanner settings or acquisition
            conditions can persist between visits. These measurements describe global image registration only.</p>
        </details>
        <div class="actions"><button class="btn small" type="button" id="an-reset">Reset both comparisons</button></div>
      </section>
      ${limits(evidence)}
    </div>`;
  const wrap=$('.table-wrap',get('table'));
  wrap.tabIndex=0;
  wrap.setAttribute('role','region');
  wrap.setAttribute('aria-label','Both mask groups and conditional intervals');
  const boundary=get('boundary');
  const refreshBoundary=await mountAneurysmBoundary(boundary,evidence,cohort=>{
    get('cohort').value=cohort;
    update();
  });
  if(!main.contains(boundary))return;
  let current;
  function update() {
    const previous=current;
    current=null;
    get('export').disabled=true;
    try {
      const selection=evidence.select(get('cohort').value,get('stage').value);
      const html=aneurysmPanels(selection);
      if(selection.cohort!==previous?.cohort) {
        get('shift').innerHTML=html.shift;
        get('status').textContent=html.status;
        refreshBoundary(selection.cohort);
      }
      if(selection.stage!==previous?.stage) {
        get('repeat').innerHTML=html.repeat;
        get('repeat-status').textContent=html.repeatStatus;
      }
      current=selection;
      get('export').disabled=false;
    } catch {
      get('shift').innerHTML=notice('Unavailable selection. Reset both comparisons.','warn');
      get('repeat').replaceChildren();
      get('status').textContent='Unavailable selection. Reset both comparisons.';
      get('repeat-status').textContent='';
      refreshBoundary(null);
    }
  }
  get('cohort').onchange=get('stage').onchange=update;
  get('reset').onclick=()=>{
    get('cohort').value='primary';
    get('stage').value='combined';
    update();
    get('cohort').focus();
  };
  get('export').onclick=()=>{
    if(current) download('Cerebro-Aneurysm-Review.json',JSON.stringify(evidence.snapshot(current.cohort,current.stage),null,2));
  };
  get('original-json').onclick=()=>download('ANEURYSM-INDEX-RESULTS.json',evidence.originalText);
  get('followup-json').onclick=()=>download('ANEURYSM-EXTENSIONS-RESULTS.json',evidence.followupText);
  update();
}
