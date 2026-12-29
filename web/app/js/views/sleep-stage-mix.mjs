import {$,esc,notice,pageHead,metric,download} from '../ui.mjs';
import {verifiedStageMix,stageMixCounts,stageMixDigest} from '../../../lib/sleep-stage-mix.mjs';

const n=x=>x.toLocaleString('en-US');
const pct=x=>x===null?'Unavailable':(100*x).toFixed(2)+'%';
const pp=x=>(x>0?'+':'')+(100*x).toFixed(2)+' pp';
const interval=(e,fmt=pp)=>e.bootstrap95.map(fmt).join(' to ');
const stages=['Wake','Stage 1','Stage 2','Deep (3 + 4)','REM'];
const designs={stage:'Stage and night',stageQuarter:'Stage, night and quarter'};

function figure(r) {
  // Keep labels in HTML at native font sizes. Each interval uses the same zero-based scale.
  const rows=[['Before matching',r.crude.crudeExcess],['Stage and night',r.stage.estimates.adjustedExcess],
    ['Stage, night and quarter',r.stageQuarter.estimates.adjustedExcess]];
  const position=value=>(value*400)+'%';
  return '<figure id="sm-figure" style="max-width:760px;margin:20px 0">'+
    '<figcaption>Excess error at changes, in percentage points (pp). Each line spans a 95% paired bootstrap interval.</figcaption>'+
    rows.map(([title,e])=>{
      const [lo,hi]=e.bootstrap95;
      return '<div style="margin-top:18px"><strong>'+title+' · '+pp(e.value)+'</strong>'+
        '<span class="small muted"> ('+interval(e)+')</span>'+
        '<svg aria-hidden="true" width="100%" height="24" style="display:block">'+
        '<line x1="0%" x2="100%" y1="12" y2="12" stroke="currentColor" opacity=".18"/>'+
        [0,5,10,15,20,25].map(v=>'<line x1="'+v*4+'%" x2="'+v*4+'%" y1="5" y2="19" stroke="currentColor" opacity=".3"/>').join('')+
        '<line x1="'+position(lo)+'" x2="'+position(hi)+'" y1="12" y2="12" stroke="var(--accent)" stroke-width="4"/>'+
        '<circle cx="'+position(e.value)+'" cy="12" r="6" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="1.5"/></svg></div>';
    }).join('')+'<div class="small muted" aria-hidden="true" style="display:flex;justify-content:space-between">'+
    [0,5,10,15,20,25].map(x=>'<span>'+x+'</span>').join('')+'</div></figure>';
}

function dataTable(title,headers,rows) {
  return '<div class="table-wrap" tabindex="0" role="region" aria-label="'+title+'"><table aria-label="'+title+'">'+
    '<thead><tr>'+headers.map((label,i)=>'<th scope="col"'+(i?' class="num"':'')+'>'+label+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(([label,...cells])=>'<tr><th scope="row" style="font-weight:500;white-space:normal;border-color:var(--line)">'+
      label+'</th>'+cells.map(value=>'<td class="num">'+value+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function estimatesTable(title,rows) {
  return dataTable(title,['Measure','Estimate','95% interval'],rows.map(([label,e,fmt=pp])=>[label,fmt(e.value),interval(e,fmt)]));
}

function details(r,key) {
  const {total:c,estimates:e}=r[key], sensitivity=key==='stageQuarter';
  return '<h3>'+designs[key]+(sensitivity?' · sensitivity comparison':' · primary comparison')+'</h3>'+
    '<p>For each change, average the errors of stable epochs with the same current rating that night'+
    (sensitivity?' and in the same quarter of the original recording':'')+
    '. A change has support when at least one such epoch exists.</p>'+
    '<p>Of '+n(c.changes)+' changes, '+n(c.supported)+' had a comparison across '+n(c.supportedNights)+' nights. '+
    'The stable error rate rose from '+pct(r.crude.stableError.value)+' to '+pct(e.standardizedStableError.value)+
    ' after weighting stable ratings to match the changes.</p>'+
    estimatesTable('Error rates and paired differences',[
      ['All changes',r.crude.changeError,pct],['All stable epochs',r.crude.stableError,pct],
      ['Gap before matching',r.crude.crudeExcess],['Changes with support',e.support,pct],
      ['Error at supported changes',e.supportedChangeError,pct],
      ['Supported changes vs all stable',e.supportedVsAllStable],
      ['Shift from excluding unsupported changes',e.supportShift],
      ['Weighted stable error',e.standardizedStableError,pct],['Shift from reweighting',e.weightingShift],
      ['Gap after matching',e.adjustedExcess]
    ])+'<p class="small muted">Each person has equal weight, with two equally weighted nights. '+
    'Intervals come from 10,000 paired draws of 22 whole people. Small differences in sums reflect rounding.</p>';
}

function bounds(r,key) {
  const {total:c,estimates:e}=r[key];
  return '<h2>What if every change had a comparator?</h2>'+
    '<p>'+n(c.unsupported)+' changes had no matching stable epoch. Keeping all '+n(c.changes)+
    ' changes gives a range of <strong>'+pp(e.lowerBound.value)+' to '+pp(e.upperBound.value)+'</strong>. '+
    'The low end assumes an error for every missing comparator. The high end assumes none.</p>'+
    estimatesTable('Bounds across all changes',[['Lower bound',e.lowerBound],['Upper bound',e.upperBound]])+
    '<p class="small">These limits use all changes, while the matched gap uses supported changes only. '+
    (key==='stage'?'The model got all three unsupported changes right, so even the high end falls just below the matched gap. ':'')+
    'Each interval describes uncertainty in one endpoint. The range itself describes missing comparisons.</p>';
}

function counts(r,key,stage) {
  const c=stageMixCounts(r,key,stage), label=stage==='all'?'All stages':stages[Number(stage)];
  return '<h3>'+label+' · '+designs[key]+'</h3><p>'+n(c.supported)+' of '+n(c.changes)+' changes had support ('+
    pct(c.pooledSupport)+' pooled). '+n(c.unsupported)+' lacked a comparison.</p>'+
    dataTable('Counts for '+label,['Group','Epochs','Errors'],[
      ['All changes',n(c.changes),n(c.changeErrors)],['With support',n(c.supported),n(c.supportedErrors)],
      ['Without support',n(c.unsupported),n(c.changeErrors-c.supportedErrors)],
      ['All stable epochs',n(c.stable),n(c.stableErrors)],['Eligible stable comparisons',n(c.comparators),n(c.comparatorErrors)],
      ['No usable predecessor',n(c.unpaired),n(c.unpairedErrors)]
    ])+'<p>'+n(c.supportedStrata)+' matched groups across '+n(c.supportedNights)+
    ' nights. Each eligible stable epoch appears once in this table, even if it helps compare several changes.</p>';
}

export async function renderSleepStageMix(main) {
  let r;
  try {r=await verifiedStageMix();}
  catch {
    main.innerHTML=notice('The sleep studies failed a consistency check. Reload a complete release before using these estimates.','warn');
    return;
  }
  main.innerHTML=pageHead('Sleep Telemetry · Secondary analysis','Errors at sleep stage changes',
    'Does the model still make more errors just after the technician’s rating changes when we compare the same stage on the same night?',
    '<a class="btn" href="#research-labs/sleep-transitions">Explore transitions</a>')+
    '<div id="sm-review" class="stack"><section class="card"><h2>Matching narrows the gap</h2>'+
    '<p>The EEG and eye-movement model disagreed with the technician more often after a change. '+
    'Matching the current stage and night reduced the gap from '+pp(r.crude.crudeExcess.value)+
    ' to <strong>'+pp(r.stage.estimates.adjustedExcess.value)+'</strong>.</p>'+
    figure(r)+'<div class="metrics">'+metric('People',n(r.people),r.nights+' nights')+
    metric('Stage changes',n(r.stage.total.changes),'30-second epochs')+
    metric('Stable',n(r.stage.total.stable),'Same rating as before')+
    metric('Unpaired',n(r.stage.total.unpaired),'Start or after a gap')+'</div>'+
    '<p class="small muted">This descriptive comparison uses the same nights as the earlier transition study. '+
    'Technician ratings identify changes after prediction. The comparison cannot explain their cause or predict an upcoming change.</p></section>'+
    '<section class="card"><h2>Compare like stages</h2><p>Choose how closely the stable epochs must match. The first method uses the night and stage. '+
    'The second also matches time within the recording.</p>'+
    '<label class="field">Match on<select id="sm-design" aria-controls="sm-estimates sm-bounds sm-counts">'+
    Object.entries(designs).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')+
    '</select></label><p role="status" id="sm-status"></p><div id="sm-estimates"></div></section>'+
    '<section class="card" id="sm-bounds"></section>'+
    '<section class="card"><h2>Which changes had a comparison?</h2><p>These pooled counts weight every epoch equally. '+
    'Longer recordings can contribute more observations. Choosing a stage filters this table only. The paired results above cover all stages.</p>'+
    '<label class="field">Current rating<select id="sm-stage" aria-controls="sm-counts"><option value="all">All stages</option>'+
    stages.map((label,i)=>'<option value="'+i+'">'+label+'</option>').join('')+'</select></label>'+
    '<div id="sm-counts"></div><p id="sm-count-status" role="status" class="small muted"></p></section>'+
    '<section class="card"><h2>Evidence and limits</h2>'+
    '<p>The fixed model used 153 Sleep Cassette nights for training. This study reused the '+n(r.epochs)+
    ' retained Sleep Telemetry epochs for evaluation only. An error means disagreement with the current rating. '+
    'Stage 3 and stage 4 were grouped as deep sleep. An excluded epoch breaks the sequence.</p>'+
    '<p>Ratings, segment duration and signal quality can all affect this comparison. The results do not establish clinical performance. '+
    'The app checks the published counts and arithmetic against the earlier study. Recreating the paired estimates and intervals requires the offline night records.</p>'+
    '<p>'+esc(r.attribution)+' <a href="https://doi.org/'+esc(r.doi)+'" target="_blank" rel="noopener noreferrer">Dataset DOI</a> · '+esc(r.license)+'</p>'+
    '<details><summary>Study fingerprints</summary><p>Analysis plan <code class="review-digest">'+esc(r.protocol)+'</code></p>'+
    '<p>Export SHA-256 <code class="review-digest">'+stageMixDigest+'</code></p></details>'+
    '<div class="actions"><button type="button" class="btn primary" id="sm-export">Export full aggregate JSON</button>'+
    '<a class="btn" href="#research-labs/sleep-review">Review sleep results</a></div></section></div>';
  const root=$('#sm-review',main), el=id=>$('#sm-'+id,root);
  const design=el('design'), stage=el('stage');
  function updateCounts() {
    el('counts').innerHTML=counts(r,design.value,stage.value);
    const c=stageMixCounts(r,design.value,stage.value);
    el('count-status').textContent=stage.selectedOptions[0].textContent+' · '+n(c.comparators)+
      ' eligible stable epochs for '+n(c.supported)+' changes.';
  }
  function refresh() {
    const key=design.value;
    el('estimates').innerHTML=details(r,key);
    el('bounds').innerHTML=bounds(r,key);
    updateCounts();
    el('status').textContent='Matched error gap '+pp(r[key].estimates.adjustedExcess.value)+
      ' with '+n(r[key].total.unsupported)+' changes excluded.';
  }
  stage.onchange=updateCounts;
  design.onchange=refresh;
  el('export').onclick=()=>download('Cerebro-Sleep-Stage-Mix.json',JSON.stringify(r));
  refresh();
}
