import {$,esc,metric,notice,pageHead,download} from '../ui.mjs';
import {verifiedReviewBudget,pooledReviewRows,reviewBudgetDigest} from '../../../lib/sleep-review-budget.mjs';
import {loadContext,wireContext} from './sleep-context-budget.mjs';

const rules={margin:'Small margin',disagreement:'Model disagreement first',uniform:'Uniform expectation'};
const number=x=>x.toLocaleString('en-US');
const expected=x=>x.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
const pct=x=>x===null?'Unavailable':(x*100).toFixed(2)+'%';
const pp=x=>(x>0?'+':'')+(x*100).toFixed(2)+' pp';
const signed=x=>(x>0?'+':'')+number(x);
const range=c=>c.interval.map(pp).join(' to ');

function table(title,headers,rows) {
  return '<div role="region" class="table-wrap" tabindex="0" aria-label="'+title+'"><table aria-label="'+title+'">'+
    '<thead><tr>'+headers.map((h,i)=>'<th scope="col"'+(i?' class="num"':'')+'>'+h+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(([row,...values])=>'<tr><th scope="row" style="white-space:normal;font-weight:500">'+row+
      '</th>'+values.map(x=>'<td class="num">'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

function participantSummary(r) {
  const primary=r.comparisons.marginUniform, secondary=r.comparisons.disagreementMargin, supported=primary.interval[0]>0;
  const chart=Object.entries(rules).map(([key,label])=>{
    const {coverage,yield:precision}=r.means[key];
    return '<div style="margin:14px 0"><div class="inline" style="justify-content:space-between">'+
      '<strong>'+label+'</strong><span class="small">'+pct(coverage)+' coverage · '+pct(precision)+' yield</span></div>'+
      '<svg width="100%" height="16" style="display:block" aria-hidden="true">'+
      '<rect y="4" width="100%" height="8" rx="3" fill="var(--line)"/>'+
      '<rect y="4" width="'+(coverage*100)+'%" height="8" rx="3" fill="'+(key==='uniform'?'var(--muted)':'var(--accent)')+'"/>'+
      '<rect x="'+(r.means.uniform.coverage*100)+'%" y="1" width="2" height="14" fill="currentColor"/></svg></div>';
  }).join('');
  const labels={marginUniform:'Small margin vs uniform',disagreementUniform:'Disagreement first vs uniform',
    disagreementMargin:'Disagreement first vs small margin'};
  const rows=Object.entries(labels).map(([k,label])=>{
    const c=r.comparisons[k];
    return [label,pp(c.difference),range(c),c.improved,c.worsened,c.tied];
  });
  return '<section class="card" id="budget-primary"><h2>Average across '+r.people+' people</h2>'+
    '<p>Small margin covered <strong>'+pct(r.means.margin.coverage)+'</strong> of the model’s disagreements with technician ratings. '+
    'Uniform selection would cover '+pct(r.means.uniform.coverage)+' on average. The paired difference was <strong>'+
    pp(primary.difference)+'</strong> (95% interval '+range(primary)+').</p>'+
    '<p class="small">Combine both nights for each person, then give each person equal weight. '+
    '<strong>Coverage</strong> is the share of disagreements selected. <strong>Yield</strong> is the share of selected epochs with a disagreement.</p>'+
    '<figure id="budget-chart" style="margin:16px 0">'+chart+
    '<figcaption class="small muted">Bars show coverage from 0% to 100%. The tick marks the exact uniform expectation.</figcaption></figure>'+
    '<p>Putting model disagreement first changed coverage by '+pp(secondary.difference)+' versus small margin (95% interval '+
    range(secondary)+'). The interval includes zero, so these nights do not clearly favor one ranking rule.</p>'+
    '<details id="budget-contrasts"><summary>Paired coverage changes across people</summary>'+
    table('Participant-level coverage contrasts',['Comparison','Change','95% interval','Improved','Worse','Tied'],rows)+
    '<p class="small">Changes are first minus second in percentage points (pp). '+(supported?
      'The primary interval lies above zero, supporting increased coverage on these nights.':
      'The primary interval does not establish increased coverage on these nights.')+
    ' The 10,000 bootstrap draws resample whole people with both nights and all rules together. '+
    'Intervals condition on this cohort and the fixed model.</p></details></section>';
}

function workload(r,rule,partition) {
  const t=r.total, c=t[rule], other=rule==='margin'?'disagreement':'margin';
  const rows=pooledReviewRows(r,rule,partition);
  const label=partition==='position'?'Previous epoch':'Current rating';
  return '<h3>'+rules[rule]+' · all '+number(t.epochs)+' retained epochs</h3>'+
    '<div class="metrics">'+metric('Selected',number(c.selected),pct(c.selected/t.epochs)+' of retained epochs')+
    metric('Found',number(c.found),'Of '+number(t.errors)+' disagreements')+
    metric('Missed',number(c.missed),pct(c.missed/t.errors)+' outside the queue')+
    metric('Pooled coverage',pct(c.found/t.errors),pct(c.found/c.selected)+' pooled yield')+'</div>'+
    '<p>Both rules selected '+number(t.common.selected)+' of the same epochs, containing '+number(t.common.found)+
    ' disagreements. '+number(c.selected-t.common.selected)+' epochs were unique to each rule. '+
    'The '+rules[rule].toLowerCase()+' queue found '+number(c.found-t.common.found)+' disagreements in its unique epochs, versus '+
    number(t[other].found-t.common.found)+' in the other queue’s unique epochs.</p>'+
    '<p>Compared with small margin, model disagreement first found '+
    (r.byPosition.change.disagreement.found-r.byPosition.change.margin.found)+' more disagreements at changes, '+
    (r.byPosition.stable.margin.found-r.byPosition.stable.disagreement.found)+' fewer at stable epochs and '+
    (r.byPosition.unpaired.disagreement.found-r.byPosition.unpaired.margin.found)+' more without a usable predecessor.</p>'+
    '<p>Uniform sampling would find an expected '+expected(t.uniform.expectedFound)+' of '+number(t.errors)+
    ' disagreements in total. Fractional counts are expectations.</p>'+
    table('Pooled selections and missed disagreements',[label,'Epochs','Selected','Disagreements','Found','Missed','Coverage','Uniform found'],
      rows.map(x=>[x.label,number(x.epochs),number(x.selected),number(x.errors),number(x.found),number(x.missed),pct(x.coverage),
        expected(x.expectedFound)]))+
    '<p class="small">'+(partition==='position'?
      'Changed or stable compares the current rating with the immediately preceding retained rating. A recording start or an excluded epoch leaves no usable predecessor.':
      'The current technician rating defines each group. Stages 3 and 4 count as deep sleep.')+
    ' These groups describe the workload after ranking. They do not receive separate budgets.</p>'+
    '<details id="budget-swaps"><summary>How the two queues differ across groups</summary>'+
    '<p>Changes compare '+rules[rule].toLowerCase()+' minus '+rules[other].toLowerCase()+
    '. The total number selected stays fixed. A positive value means more epochs or disagreements in this group.</p>'+
    table('Redistribution across groups',[label,'Shared selections','Change in selected','Change in found','Uniform selected','Yield'],
      rows.map(x=>[x.label,number(x.common),signed(x.selectedChange),signed(x.foundChange),expected(x.expectedSelected),pct(x.yield)]))+
    '</details>';
}

function method(r) {
  const a=r.audit;
  return '<section class="card"><h2>How the queues were built</h2>'+
    '<p>The fixed EEG and eye-movement model trained on 153 Sleep Cassette nights from 78 people. '+
    'This analysis reuses 44 Sleep Telemetry nights. For each complete recording the budget was one tenth of its retained 30-second epochs, rounded down. '+
    'No night could borrow from another.</p>'+
    '<p><strong>Small margin</strong> ranks the smallest gaps between the model’s two highest stage scores first. '+
    'These scores are uncalibrated. <strong>Model disagreement first</strong> prioritizes differences between the EEG-only and combined stage predictions, '+
    'then uses the same margin. Earlier epochs break exact ties. <strong>Uniform expectation</strong> uses each night’s actual budget divided by its retained count.</p>'+
    '<p>Rankings use no technician labels, although reference exclusions affect eligibility. No second reader checked these selections. '+
    'The comparison cannot show technician error, time saved, corrected accuracy or clinical benefit.</p>'+
    '<details id="budget-checks"><summary>Exclusions and verification</summary>'+
    '<p>Of '+number(a.epochs)+' complete epochs, '+number(a.unknown)+' unknown, '+number(a.movement)+' movement and '+
    number(a.amplitude)+' amplitude exclusions left '+number(r.epochs)+' retained. Another '+number(r.trailingSeconds)+
    ' trailing seconds did not form complete epochs.</p>'+
    '<p>This page checks the aggregate fingerprint, pooled counts, prior stage and transition totals, and coverage arithmetic. '+
    'Checking individual rankings, person-level means and resampling requires the private recordings and offline replay.</p>'+
    '<p>Frozen plan <code class="review-digest">'+esc(r.protocol)+'</code></p>'+
    '<p>Export SHA-256 <code class="review-digest">'+reviewBudgetDigest+'</code></p></details>'+
    '<p class="small muted">'+esc(r.attribution)+' <a href="https://doi.org/'+esc(r.doi)+
    '" target="_blank" rel="noopener noreferrer">Dataset DOI</a> · '+esc(r.license)+'</p>'+
    '<div class="actions"><button class="btn primary" type="button" id="budget-export">Export original queue JSON</button>'+
    '<a class="btn" href="#research-labs/sleep-stage-mix">Compare stage-matched errors</a></div></section>';
}

export async function renderSleepReviewBudget(main) {
  let r;
  try {r=await verifiedReviewBudget();}
  catch {
    main.innerHTML=notice('The sleep review evidence failed a consistency check. Reload a complete release to compare queues.','warn');
    return;
  }
  const context=await loadContext();
  main.innerHTML=pageHead('Sleep Telemetry · Secondary analysis','A 10% sleep review budget',
    'If we set aside one in ten retained epochs each night, how often would the queue include model disagreements with the technician?',
    '<a class="btn" href="#research-labs/sleep-transitions">Explore transitions</a>')+
    '<div id="budget-results" class="stack">'+participantSummary(r)+
    '<section class="card"><h2>Which disagreements would be missed?</h2>'+
    '<p>Pooled counts give every epoch equal weight, so longer nights contribute more. These controls change only the pooled breakdown.</p>'+
    '<div class="form-grid"><label class="field">Ranking rule<select id="budget-rule" aria-controls="budget-pool">'+
    '<option value="margin">Small margin</option><option value="disagreement">Model disagreement first</option></select></label>'+
    '<label class="field">Group by<select id="budget-partition" aria-controls="budget-pool">'+
    '<option value="position">Stage change</option><option value="stage">Current stage</option></select></label></div>'+
    '<p role="status" id="budget-status" class="small muted"></p><div id="budget-pool"></div></section>'+method(r)+context.html+'</div>';
  wireContext(main,context.report);
  const el=id=>$('#budget-'+id,main);
  const rule=el('rule'), partition=el('partition');
  function refresh() {
    const open=el('swaps')?.open;
    el('pool').innerHTML=workload(r,rule.value,partition.value);
    el('swaps').open=!!open;
    const c=r.total[rule.value];
    el('status').textContent=rules[rule.value]+' by '+partition.selectedOptions[0].textContent.toLowerCase()+
      ' · '+number(c.found)+' disagreements found and '+number(c.missed)+' missed.';
  }
  rule.onchange=refresh;
  partition.onchange=refresh;
  el('export').onclick=()=>download('Cerebro-Sleep-Review-Budget.json',JSON.stringify(r));
  refresh();
}
