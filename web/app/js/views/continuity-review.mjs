import { $, pageHead, metric, notice, table, download } from '../ui.mjs';
import { reviewContinuity, MAX_CONTINUITY_BYTES } from '../../../lib/continuity-review.mjs';

const count=n=>n.toLocaleString('en-US');
const pct=n=>n==null ? 'Undefined' : (100*n).toFixed(1)+'%';
const pp=n=>(100*n).toFixed(1)+' pp';
const seconds=n=>n==null ? 'Undefined' : n.toLocaleString('en-US',{maximumFractionDigits:3})+' s';
const insufficient='Withheld or unavailable. At least five people must contribute to this comparison.';

function siteOverview(report) {
  return '<h2>Held-out sites</h2><p>Windows last ' + seconds(report.windowSeconds) +
    '. An observed peak-to-peak amplitude below '+report.thresholdUv+' µV meets the operator’s criterion. Equality falls in the upper group.</p>' +
    (report.sitesWithheld ? notice('One or more sites have fewer than five people. Their counts and results are withheld.', 'warn') : '') +
    table(['Site','People','Observed','Low burden','Availability error','Paired coverage','Mean absolute error¹'],
      report.sites.map(s=>['Site '+s.site,count(s.people),pct(s.coverage),s.burden ? pct(s.burden.lowFraction) : '—',
        s.availability ? pct(s.availability.errorFraction) : '—', s.agreement ? pct(s.agreement.pairedFraction) : '—',
        s.agreement ? pp(s.agreement.meanPersonAbsoluteDifference) : '—']),{numeric:[1,2,3,4,5,6]}) +
    '<p class="small muted">¹ Average absolute difference in low burden across people with paired windows, in percentage points. ' +
    'Dashes mean unavailable or withheld. Site numbers are local to this file.</p>';
}

function siteDetail(s) {
  const b=s.burden,a=s.availability,g=s.agreement;
  return '<h3>Signal availability</h3><div class="metrics">'+
    metric('Observed coverage',pct(s.coverage),seconds(s.observedSeconds)+' of '+seconds(s.plannedSeconds))+
    metric('Acquisition gaps',count(s.acquisitionGaps),'Windows without a measurement')+
    metric('Rejected windows',count(s.rejectedWindows),'Operator-marked artifacts')+
    metric('Mean observed run',seconds(s.meanObservedRunSeconds),count(s.observedRuns)+' continuous runs')+
    '</div><p>'+count(s.recordings)+' recordings contain '+count(s.windows)+' planned windows. '+
    count(s.observedEdges)+' of '+count(s.possibleEdges)+' within-file adjacent pairs have signal at both ends. '+
    'Mean unavailable run length is '+seconds(s.meanUnavailableRunSeconds)+'.</p>'+
    '<h3>Low-amplitude burden</h3>'+(b ?
    '<div class="metrics">'+metric('Observed low fraction',pct(b.lowFraction),count(b.lowWindows)+' of '+count(s.observedWindows)+' observed windows')+
    metric('All-window bounds',b.allWindowBounds.map(pct).join(' – '),'Limits from missing signal')+
    metric('Mean low run',seconds(b.meanLowRunSeconds),count(b.lowRuns)+' low runs')+'</div>'+
    '<p>The bounds treat every unavailable window as above the criterion at one extreme and below it at the other. '+
    'They show how much missing signal could change the estimate. File boundaries and unavailable windows end a run.</p>'
    : '<p>'+insufficient+'</p>') +
    '<h3>Independent availability review</h3>'+(a ?
      table(['Availability check','Windows'],[
        ['Reviewed',count(a.reviewed)+' ('+pct(a.reviewedFraction)+')'],
        ['Unrated',count(a.unrated)],
        ['Reviewer marked missing',count(a.referenceMissing)],
        ['Both marked missing',count(a.agreedMissing)],
        ['Signal unavailable despite usable reference',count(a.markedMissingDespiteReference)],
        ['Amplitude present despite missing reference',count(a.measuredDespiteReferenceMissing)],
        ['Disagreement across reviewed windows',pct(a.errorFraction)],
      ],{numeric:[1]})
      : '<p>'+insufficient+'</p>')+
    '<h3>Agreement on jointly observed windows</h3>'+(g ?
    '<p>'+count(g.people)+' people contributed '+count(g.windows)+' paired windows ('+pct(g.pairedFraction)+' of the plan). '+
    count(g.lowWithNoMeasurement)+' additional reference-low windows had no usable measurement. These stay outside the table.</p>'+
    table(['Reviewer ↓ / Measured →','Below','At or above'],[
      ['Below',count(g.bothLow),count(g.missedLow)],['At or above',count(g.falseLow),count(g.bothAbove)]],{numeric:[1,2]})+
    table(['Paired comparison','Result'],[
      ['Measured low burden',pct(g.measuredFraction)],['Reviewer low burden',pct(g.referenceFraction)],
      ['Measured minus reviewer',pp(g.signedDifference)],['All disagreements',pct(g.disagreement)],
      ['Missed among reviewer-low windows',pct(g.missedLowFraction)],
      ['False low among reviewer-upper windows',pct(g.falseLowFraction)],
    ],{numeric:[1]})+
    '<h3>Did low amplitude continue into the next window?</h3>'+(g.continuity ?
      '<p>Only '+count(g.continuity.pairedEdges)+' consecutive pairs are jointly observed and rated at both ends. '+
      'Each row conditions on its own low starting windows.</p>'+
      table(['Source','Low starts','Stayed low','Continuation'],['measured','reference'].map((k,i)=>[
        i ? 'Reviewer' : 'Measured',count(g.continuity[k+'LowStarts']),count(g.continuity[k+'LowContinuations']),
        pct(g.continuity[k+'Fraction'])]),{numeric:[1,2,3]})
      : '<p>'+insufficient+'</p>') : '<p>'+insufficient+'</p>')+
    '<p class="small muted">Undefined means the denominator is zero. Adjacent windows from the same person are dependent. These results describe the supplied records.</p>';
}

function guide() {
  return '<details><summary>Input format and review requirements</summary>' +
    '<p>Prepare a UTF-8 JSON object containing just these fields. Freeze the montage, signal units, artifact rules, threshold and window duration before evaluation. Use independent labels made without access to the measured classifications.</p>'+
    table(['Field','Requirement'],[
      ['schema','<code>cerbro-continuity-input-v1</code>'],
      ['sourceSha256, protocolSha256, annotationSha256','Three different lowercase SHA-256 digests for the source manifest, frozen protocol and annotations.'],
      ['blindedIndependentReview','Set to true only when the annotation procedure meets this requirement.'],
      ['thresholdUv','Positive peak-to-peak criterion in microvolts, set by the study.'],
      ['windowSeconds','Fixed length in seconds for all non-overlapping windows.'],
      ['development','Array of person and site code pairs as objects. Include all development and tuning participants.'],
      ['recordings','Each object needs a unique key, person, site, expectedWindows and windows. Use new people at sites excluded from development.'],
    ])+
    '<p>Use stable pseudonyms of up to 64 letters, digits, dashes or underscores. '+
    'For every planned window, supply a two-element array in chronological order. '+
    'The first value is peak-to-peak microvolts, null for missing acquisition or “artifact” for rejected signal. '+
    'The second value is the independent label “low”, “above”, “missing” or null for unrated. Use plain JSON quotation marks. '+
    'Keep each gap in place. The file can contain up to 250,000 windows.</p>'+
    '<p>Availability compares measured and independently marked missingness. Low-burden agreement uses only measurements with a low or upper reference label. '+
    'Five people must contribute before the corresponding site summary is displayed.</p></details>';
}

export function renderContinuityReview(main) {
  main.innerHTML=pageHead('Research / Neurocritical care','Review signal continuity',
    'Audit low-amplitude windows, missing measurements and independent annotations at held-out sites.',
    '<a class="btn" href="#research-labs/cork-continuity">Review Cork EEG</a> <a class="btn" href="#research-labs/critical-care">Epoch exercise</a>')+
    '<div id="ct-review" class="stack">'+notice('Retrospective research only. No clinical monitoring, alarms, diagnosis or treatment guidance.','warn')+
    '<section class="card"><h2>Review local annotations</h2>'+
    '<p>Use authorized, de-identified window summaries only. The app reads them in this tab and does not add them to your project or sync service.</p>'+
    '<label class="field">Window JSON · up to 8 MiB<input id="ct-file" type="file" accept=".json,application/json"></label>'+
    '<div class="actions"><button class="btn primary" id="ct-export" disabled>Export aggregate review</button>'+
    '<button class="btn" id="ct-clear">Clear local review</button></div>'+
    '<p class="small muted">The export omits individual and site codes. It retains source, protocol and annotation digests. Review disclosure risk before sharing.</p>'+
    '<p id="ct-status" role="status"></p>'+guide()+'</section>'+
    '<div class="stack" id="ct-result" hidden><section class="card" id="ct-overview"></section>'+
    '<section class="card" id="ct-inspection"><label class="field">Inspect a site<select id="ct-site"></select></label>'+
    '<div id="ct-detail" aria-live="polite"></div></section></div></div>';
  const scope=$('#ct-review',main), el=id=>$('#ct-'+id,scope);
  let current=null,revision=0;
  function reset() {
    ++revision;
    current=null;
    el('export').disabled=true;
    el('result').hidden=true;
    for (const id of ['overview','detail','site','status']) el(id).replaceChildren();
  }
  function regions() {
    for (const box of scope.querySelectorAll('.table-wrap')) {
      box.tabIndex=0;
      box.setAttribute('role','region');
      box.setAttribute('aria-label',Array.from(box.querySelectorAll('th'),th=>th.textContent).join(', '));
    }
  }
  regions();
  el('site').onchange=()=>{
    if (!current) return;
    el('detail').innerHTML=siteDetail(current.sites[Number(el('site').value)]);
    regions();
  };
  el('clear').onclick=()=>{reset(); el('file').value=''; el('status').textContent='Local review cleared.';};
  el('file').onchange=async()=>{
    reset();
    const generation=revision, file=el('file').files[0];
    if (!file) return;
    el('file').value='';
    el('status').textContent='Checking planned windows, participants and sites…';
    try {
      if (!file.size || file.size>MAX_CONTINUITY_BYTES) throw Error('Choose a nonempty JSON file of at most 8 MiB.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      if (generation!==revision) return;
      const report=reviewContinuity(bytes);
      if (!report.sites.length) {
        el('status').textContent='All sites are withheld. Each needs at least five participants.';
        return;
      }
      current=report;
      el('overview').innerHTML=siteOverview(report);
      el('site').replaceChildren(...report.sites.map((s,i)=>new Option('Site '+s.site,String(i))));
      el('site').onchange();
      el('result').hidden=false;
      el('export').disabled=false;
      el('status').textContent='Declared groups are disjoint. Blinding, identities, authorization and source digests are unverified.';
    } catch (err) {
      if (generation!==revision) return;
      reset();
      el('status').textContent=err.message || 'Invalid window file.';
    }
  };
  el('export').onclick=()=>{if(current) download('continuity-review.json',JSON.stringify(current,null,2));};
}
