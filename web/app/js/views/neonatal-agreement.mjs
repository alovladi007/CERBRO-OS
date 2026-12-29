import {renderThirdReader} from './neonatal-review.mjs';
import {$,esc,notice,metric,pageHead,download} from '../ui.mjs';
import {agreementWindow,neonatalAgreementDigest,verifiedNeonatalAgreement} from '../../../lib/neonatal-agreement.mjs';
import {intervalRules,intervalSelection,neonatalIntervalDigest,neonatalIntervalLinks,neonatalIntervalsText,
  verifiedNeonatalIntervals} from '../../../lib/neonatal-intervals.mjs';

const n=x=>x.toLocaleString('en-US');
const pct=x=>x===null?'Undefined':(100*x).toFixed(2)+'%';
const pp=x=>x===null?'Undefined':(x>0?'+':'')+(100*x).toFixed(2)+' pp';
const interval=(x,fmt=pct)=>x.bootstrap95?x.bootstrap95.map(fmt).join(' to '):'Unavailable';
const pairNames={all:'All three pairs',AB:'Observers A and B',AC:'Observers A and C',BC:'Observers B and C'};

function table(label,columns,rows) {
  return '<div role="region" class="table-wrap" aria-label="'+label+'" tabindex="0"><table aria-label="'+label+'">'+
    '<thead><tr>'+columns.map((key,i)=>'<th scope="col"'+(i?' class="num"':'')+'>'+key+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(([title,...cells])=>'<tr><th scope="row" style="white-space:normal;border-color:var(--line)">'+
      title+'</th>'+cells.map(value=>'<td class="num">'+value+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

function plot(report) {
  const measures=[['agreement','All ratings'],['positiveAgreement','Positive-specific agreement'],
    ['negativeAgreement','Negative-specific agreement']];
  return '<figure id="na-plot" style="max-width:780px;margin:18px 0">'+
    '<figcaption>Agreement by weighting method. Bars run from 0 to 100%.</figcaption>'+
    measures.map(([key,title])=>{
      const a=report.means[key], b=report.all.pooled[key];
      return '<div style="margin:20px 0"><h3>'+title+'</h3>'+
        [['Equal recordings',a.value,'var(--accent)'],['Pooled pair comparisons',b,'var(--muted)']].map(
          ([label,value,color])=>'<div style="display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-top:8px">'+
            '<span>'+label+'</span><strong>'+pct(value)+'</strong></div>'+
            '<svg width="100%" height="9" aria-hidden="true" style="display:block">'+
            '<rect width="100%" height="8" rx="2" fill="currentColor" opacity=".09"/>'+
            '<rect width="'+pct(value)+'" height="8" rx="2" fill="'+color+'"/></svg>').join('')+
        '<p class="small muted">Recording mean · 95% interval '+interval(a)+' · '+a.defined+' contributing · '+a.undefined+
        ' undefined</p></div>';
    }).join('')+'</figure>';
}

function countDetails(r,pair,radius) {
  const x=agreementWindow(r,pair,radius);
  const [[nn,np],[pn,ppos]]=(pair==='all'?r.all:r.pairs[pair]).cells;
  const mean=x.recordingMean;
  return '<h3>'+pairNames[pair]+' · ±'+radius+' s</h3>'+
    '<p><strong>'+n(x.close)+' of '+n(x.disagreements)+' disagreements ('+pct(x.fraction)+')</strong> had a nearby positive '+
    'from the observer who marked zero at that second. '+n(x.far)+' had none within the selected window.</p>'+
    (mean?'<p>Weighting recordings equally gives <strong>'+pct(mean.value)+'</strong> (95% interval '+interval(mean)+
      ') among '+mean.defined+' contributing recordings. '+mean.undefined+' had no disagreements.</p>':
      '<p>Only pooled counts are available for an individual pair. The recording-level intervals combine all three pairs.</p>')+
    '<div class="metrics">'+metric('All ratings',pct(x.agreement),n(x.seconds)+' pair comparisons')+
      metric('Positive-specific',pct(x.positiveAgreement),'Pooled')+
      metric('Negative-specific',pct(x.negativeAgreement),'Pooled')+'</div>'+
    table('Simultaneous ratings',['First observer','Second 0','Second 1','Total'],[
      ['0',n(nn),n(np),n(nn+np)],['1',n(pn),n(ppos),n(pn+ppos)],['Total',n(nn+pn),n(np+ppos),n(x.seconds)]])+
    '<p class="small muted">Pairs are ordered A–B, A–C or B–C. This table counts the original one-second ratings. '+
    'Widening the time window changes proximity only. It never changes a rating or the agreement totals.</p>';
}

function sensitivity(r) {
  const m=r.means,p=r.all.pooled;
  return '<section class="card"><h2>How much does timing explain?</h2>'+
    '<p>For a timing control we held the original disagreement times fixed, then shifted the other observer’s labels '+
    'half a recording forward, wrapping the end to the start. This artificial shift can place a positive exactly at the center, '+
    'where the original rating was zero by definition.</p>'+
    table('Five-second timing control',['Comparison','Recording mean','95% interval','Pooled'],[
      ['Original labels',pct(m.controlObserved.value),interval(m.controlObserved),pct(p.controlObserved)],
      ['Shifted labels',pct(m.controlDisplaced.value),interval(m.controlDisplaced),pct(p.controlDisplaced)],
      ['Original minus shifted',pp(m.controlDifference.value),interval(m.controlDifference,pp),pp(p.controlDifference)]])+
    '<p id="na-control">The direction reverses with weighting. Equal recording weights give '+pp(m.controlDifference.value)+
    ', with an interval spanning zero. Pooling all disagreements gives '+pp(p.controlDifference)+
    ' because recordings with more disagreements carry more weight.</p>'+
    '<p class="small muted">The control covers all '+n(r.all.control.eligible)+' disagreements. '+
    'It is a diagnostic comparison. It cannot establish that disagreements arose from small boundary shifts. '+
    'A nearby mark can contribute to several seconds and may concern another event.</p></section>';
}

const points=x=>(x>0?'+':'')+x.toFixed(2)+' pp';

function matchPlot(report,rule) {
  return '<figure style="margin:0"><figcaption><strong>Mean matched per recording</strong></figcaption>'+
    Object.entries(intervalRules).map(([key,{name}])=>{
      const mean=report.rules[key].recordingMean, [low,high]=mean.bootstrap95;
      const color=key===rule?'var(--accent)':'var(--muted)';
      return '<div style="margin-top:12px" data-rule="'+key+'"'+(key===rule?' aria-current="true"':'')+'>'+
        '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px">'+
        '<span>'+(key===rule?'<strong>'+name+'</strong>':name)+'</span><strong>'+pct(mean.value)+'</strong></div>'+
        '<svg width="100%" height="18" aria-hidden="true" style="display:block">'+
        '<line x1="0" x2="100%" y1="9" y2="9" stroke="var(--line-strong)"/>'+
        '<line x1="'+pct(low)+'" x2="'+pct(high)+'" y1="9" y2="9" stroke="'+color+'" stroke-width="4"/>'+
        '<circle cx="'+pct(mean.value)+'" cy="9" r="6" fill="'+color+'" stroke="var(--bg-elev)" stroke-width="2"/></svg>'+
        '<div class="small muted">95% interval '+interval(mean)+'</div></div>';
    }).join('')+
    '<p class="small muted">Each scale runs from 0 to 100%. Dots show means and lines show 95% recording bootstrap intervals.</p></figure>';
}

function matchResults(report,selection) {
  const {rule,name,fraction,result:x}=selection;
  return '<div class="grid2"><div><h3>'+name+'</h3><p>'+fraction+'</p>'+
    '<div class="result-big">'+pct(x.recordingMean.value)+' <small>equal recordings</small></div>'+
    '<p>Each of the '+x.recordingMean.defined+' recordings contributes its own fraction of matched intervals, including zero matches.</p>'+
    '<p><strong>'+pct(x.pooledFraction)+' pooled</strong> · '+n(x.matchedIntervals)+' of '+n(x.positiveIntervals)+
    ' intervals matched. Here recordings with more marks carry more weight.</p></div>'+matchPlot(report,rule)+'</div>'+
    '<div class="metrics">'+metric('Eligible trios',n(x.eligibleCandidates),'Before assignment')+
    metric('Selected trios',n(x.matchedTrios),'No interval reused')+
    metric('Matched intervals',n(x.matchedIntervals),'Three per trio')+
    metric('Unmatched intervals',n(x.unmatchedIntervals),'Across all observers')+'</div>';
}

function tieExample({example:e,name}) {
  const color=e.trios?'var(--accent)':'var(--muted)';
  const rect=(x,y,w,fill)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="12" fill="'+fill+'" rx="2"/>';
  return '<div class="grid2"><figure style="margin:0;max-width:450px"><figcaption><strong>Generated example · nine seconds</strong></figcaption>'+
    '<svg aria-hidden="true" width="100%" viewBox="0 0 302 105" fill="currentColor" font-size="13">'+
    '<text x="3" y="22">A</text><text x="3" y="48">B</text><text x="3" y="74">C</text>'+
    rect(22,11,270,color)+[37,63].map(y=>rect(22,y,120,color)+rect(172,y,120,'var(--muted)')).join('')+
    '<path d="M22 84H292 M22 81V87 M142 81V87 M172 81V87 M292 81V87" stroke="currentColor"/>'+
    '<g text-anchor="middle"><text x="22" y="101">0</text><text x="142" y="101">4</text>'+
    '<text x="172" y="101">5</text><text x="292" y="101">9</text></g></svg></figure>'+
    '<div><h3>'+name+' · '+e.matched+' of '+e.total+' matched</h3>'+
    '<p>A marks all nine seconds. B and C each mark the first four and last four, with a one-second gap. '+
    'Each possible trio shares four of nine seconds.</p><p>'+(e.trios?
      'Both trios qualify but share A’s mark. The earlier trio wins the tie, leaving the two later marks unmatched.':
      'Neither trio reaches half of nine seconds. All five marks remain unmatched.')+
    '</p></div></div>';
}

function intervalPanel(report) {
  if(!report) return notice('The interval follow-up failed verification. Its results and export are unavailable.','warn');
  const c=report.coverage, primary=report.rules.third, ctrl=report.control, delta=ctrl.differencePoints;
  const link=(key,label)=>'<a href="'+neonatalIntervalLinks[key]+'" target="_blank" rel="noopener noreferrer">'+label+'</a>';
  return '<section class="card" id="na-intervals" aria-labelledby="na-interval-heading">'+
    '<div class="eyebrow">Follow-up · the same '+c.recordings+' recordings</div>'+
    '<h2 id="na-interval-heading">How often did all three observers mark the same interval?</h2>'+
    '<p>Each uninterrupted positive mark counts once, however long it lasts. A matched trio uses one mark from each observer. '+
    'The match rate is undefined for the '+c.emptyRecordings+' recordings with no positive marks.</p>'+
    '<label class="field" style="max-width:380px;grid-template-columns:minmax(0,1fr);margin-top:16px">Minimum shared time'+
    '<select id="na-interval-rule" aria-controls="na-interval-results na-interval-example">'+
    Object.entries(intervalRules).map(([key,x])=>'<option value="'+key+'"'+(key==='third'?' selected':'')+'>'+x.name+'</option>').join('')+
    '</select></label><div id="na-interval-results"></div>'+
    '<p class="small muted" id="na-interval-status" role="status"></p>'+
    '<button type="button" class="btn" id="na-interval-demo" aria-expanded="false" aria-controls="na-interval-example">'+
    'Show generated example</button><div class="verdict" id="na-interval-example" hidden></div>'+
    '<hr class="divider"/><div id="na-interval-control"><h3>Timing control · one-third rule only</h3>'+
    '<p>We reversed one observer’s timeline at a time, leaving the other two aligned. We repeated the matching '+
    'and averaged all three reversals within each recording.</p>'+
    '<div class="metrics">'+metric('Original timing',pct(primary.recordingMean.value),'95% interval '+interval(primary.recordingMean))+
    metric('One observer reversed',pct(ctrl.recordingMean.value),'95% interval '+interval(ctrl.recordingMean))+
    metric('Original minus reversed',points(delta.value),'95% interval '+interval(delta,points))+'</div>'+
    '<p>The difference is in percentage points. '+n(report.bootstrap.draws)+' paired resamples kept all marks and reversals from each '+
    'recording together. Reversing time can also reverse trends. This control cannot estimate chance agreement.</p></div>'+
    '<h3 style="margin-top:16px">What the primary matches cover</h3>'+
    '<p>The selected trios shared '+n(primary.selectedCommonSeconds)+' of '+n(c.unanimousPositiveSeconds)+
    ' unanimously positive seconds ('+pct(primary.fractionOfUnanimousTime)+'). We maximized the number of trios in time order, '+
    'then shared time, then preferred the earliest shared starts. The tie rule favors longer coverage.</p>'+
    '<p>'+n(report.fragmentedIntervals)+' intervals crossed multiple marks from at least one other observer. '+
    'The reasons for the '+n(primary.unmatchedIntervals)+' unmatched intervals are withheld because at least one category '+
    'involved fewer than five recordings.</p>'+
    '<p class="small muted">Trio counts cannot establish how many biological events occurred. These estimates describe this '+
    'team’s annotations. Independence of people and transfer to other sites or teams remain unverified.</p>'+
    '<div class="actions"><button class="btn primary" type="button" id="na-interval-export">Export interval JSON</button>'+
    link('plan','Interval plan')+link('paper','Study report')+link('aggregate','Published JSON')+'</div>'+
    '<p class="small muted">Interval export SHA-256 <code class="review-digest">'+neonatalIntervalDigest+'</code></p></section>';
}

function wireIntervalPanel(root,report) {
  const selector=$('#na-interval-rule',root), demo=$('#na-interval-demo',root), example=$('#na-interval-example',root);
  function refresh() {
    const selected=intervalSelection(report,selector.value);
    $('#na-interval-results',root).innerHTML=matchResults(report,selected);
    example.innerHTML=tieExample(selected);
    $('#na-interval-status',root).textContent=selected.name+' · '+pct(selected.result.recordingMean.value)+
      ' mean · '+n(selected.result.matchedTrios)+' trios. The timing control stays at one third.';
  }
  demo.onclick=()=>{
    example.hidden=!example.hidden;
    demo.setAttribute('aria-expanded',String(!example.hidden));
    demo.textContent=example.hidden?'Show generated example':'Hide generated example';
  };
  selector.onchange=refresh;
  $('#na-interval-export',root).onclick=()=>download('Cerebro-Neonatal-Intervals.json',neonatalIntervalsText);
  refresh();
}

function source(r) {
  const c=r.coverage;
  return '<section class="card"><h2>What the release covers</h2>'+
    '<p>All '+n(c.seconds)+' annotated seconds had three binary ratings. The original durations were checked against the MATLAB copy. '+
    'The corrected version 4 CSVs contained '+n(c.csvPaddingCells)+' empty cells beyond recording ends. '+
    'They were excluded. All zero ratings within recordings were retained.</p>'+
    '<p>The analysis used '+n(c.ratings)+' individual ratings. Comparing three observers also produces three pairs each second. '+
    'These describe the same observations. This work used only annotations, with no EEG signals or clinical records.</p>'+
    '<p>The 95% intervals use 10,000 whole-recording resamples. All observers and times from a recording stay together. '+
    'The estimates describe these three observers and recordings. There is no independent reference standard or basis for individual decisions.</p>'+
    '<p>'+esc(r.source)+' <a href="https://doi.org/'+esc(r.doi)+'" target="_blank" rel="noopener noreferrer">Version 4</a> · '+
    '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · '+
    '<a href="https://doi.org/'+esc(r.descriptor)+'" target="_blank" rel="noopener noreferrer">Data descriptor</a>. '+
    'Derived agreement statistics, interval matching and timing comparisons.</p>'+
    '<details><summary>Verification and fingerprints</summary>'+
    '<p>Every rating matched between the published CSV and MATLAB files. The browser checks the aggregate fingerprint, '+
    'vote identities, pair totals and rates. Recreating the intervals requires the original annotation files.</p>'+
    '<p>Study plan <code class="review-digest">'+esc(r.protocol)+'</code></p>'+
    '<p>Export SHA-256 <code class="review-digest">'+neonatalAgreementDigest+'</code></p></details>'+
    '<div class="actions"><button class="btn primary" type="button" id="na-export">Export pairwise JSON</button>'+
    '<a class="btn" href="#research-labs/pediatric-review">Pediatric coverage</a></div></section>';
}

export async function renderNeonatalAgreement(main) {
  let r;
  try {r=await verifiedNeonatalAgreement();}
  catch {
    main.innerHTML=notice('Neonatal annotation counts failed verification. Reopen the complete release.','warn');
    return;
  }
  const primary=r.means.within5;
  const followup=await verifiedNeonatalIntervals(r).catch(()=>null);
  main.innerHTML=pageHead('Pediatric neuroscience · Helsinki','Neonatal EEG observer agreement',
    'Three experts independently marked the same 79 recordings. How often were differing marks close in time?',
    '<div class="actions"><button type="button" class="btn small" id="nr-jump" disabled>Compare review budgets</button>'+
    '<a class="btn" href="#research-labs">Research labs</a></div>')+
    '<div class="stack" id="na-review"><section class="card"><h2>Where observers differed</h2>'+
    '<p>On average, <strong>'+pct(primary.value)+'</strong> of disagreements were within five seconds of a positive mark '+
    'from the other expert (95% interval '+interval(primary)+'). Each of the '+primary.defined+' recordings with disagreements counts equally.</p>'+
    '<div class="metrics">'+metric('Recordings',n(r.coverage.recordings),'Three experts')+
    metric('Annotated seconds',n(r.coverage.complete),'1 Hz rating grid')+
    metric('Non-unanimous seconds',n(r.votes[1]+r.votes[2]),'One or two positive ratings')+
    metric('Pair disagreements',n(r.all.disagreements),'Two per split vote')+'</div>'+
    '<p>A one indicates that an expert marked seizure activity that second. A zero indicates no such mark. '+
    'These are retrospective judgments. No observer or majority vote defines the correct label.</p>'+
    table('Simultaneous positive ratings',['Positive ratings','Seconds'],r.votes.map((v,i)=>[i+' of 3',n(v)]))+'</section>'+
    '<section class="card"><h2>Overall agreement hides variation</h2>'+
    '<p>Most seconds had three zeros. Positive-specific agreement asks how often a positive rating was paired with another positive. '+
    'Negative-specific agreement uses the same calculation for zeros.</p>'+plot(r)+
    '<p>Pooling gives recordings with more positive marks more influence over positive-specific agreement. '+
    'The recording mean gives each eligible recording equal weight. With no positive ratings, positive-specific agreement is undefined. '+
    'Those '+r.means.positiveAgreement.undefined+' recordings still contribute to overall agreement.</p></section>'+
    '<section class="card"><h2>Inspect a pair and a time window</h2><p>At each disagreement, look for a positive mark '+
    'from the observer who marked zero. The window extends equally before and after the disagreement. '+
    'The primary window is five seconds in each direction.</p>'+
    '<div class="grid2"><label class="field">Observers<select id="na-pair" aria-controls="na-counts">'+
    Object.entries(pairNames).map(([k,text])=>'<option value="'+k+'">'+text+'</option>').join('')+'</select></label>'+
    '<label class="field">Window on each side<select id="na-radius" aria-controls="na-counts">'+
    '<option value="5">5 seconds · primary</option><option value="1">1 second</option><option value="10">10 seconds</option>'+
    '</select></label></div><div id="na-counts"></div><p id="na-status" role="status" class="small muted"></p></section>'+
    sensitivity(r)+intervalPanel(followup)+source(r)+'</div><div id="nr-panel" style="margin-top:1rem;min-width:0"></div>';
  const root=$('#na-review',main), pair=$('#na-pair',root), radius=$('#na-radius',root);
  if(followup) wireIntervalPanel(root,followup);
  function refresh() {
    const seconds=Number(radius.value);
    const x=agreementWindow(r,pair.value,seconds);
    $('#na-counts',root).innerHTML=countDetails(r,pair.value,seconds);
    $('#na-status',root).textContent=pairNames[pair.value]+' · '+pct(x.fraction)+' pooled within ±'+seconds+' s.';
  }
  pair.onchange=radius.onchange=refresh;
  $('#na-export',root).onclick=()=>download('Cerebro-Neonatal-Agreement.json',JSON.stringify(r));
  refresh();
  const host=$('#nr-panel',main),jump=$('#nr-jump',main);
  await renderThirdReader(host);
  if(!host.isConnected)return;
  const title=$('#nr-title',host);
  if(!title){jump.hidden=true;return;}
  jump.disabled=false;
  jump.onclick=()=>{title.focus({preventScroll:true});title.scrollIntoView({block:'start'});};
}
