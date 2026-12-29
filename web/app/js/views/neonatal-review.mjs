import { $, esc, download, notice } from '../ui.mjs';
import { verifiedNeonatalReview, neonatalReviewText, neonatalReviewDigest,
  neonatalReviewLinks } from '../../../lib/neonatal-review.mjs';

const number=x=>x.toLocaleString('en-US',{maximumFractionDigits:2});
const rate=x=>(100*x).toFixed(2)+'%';
const points=x=>(x>0?'+':'')+(100*x).toFixed(2)+' pp';
const comparisons={
  matched:['Same label mix','gainOverMatched',
    'Sample at random within each agreed label. Keep the same expected amount of positive and negative review time for every recording and reader pair.'],
  uniform:['Unrestricted random review','gainOverUniform',
    'Give every eligible decision in a recording and pair the same chance of selection. The agreed label mix can change.'],
  reverse:['Reversed timing','gainOverReverse',
    'Within each agreed label, reverse the selection probabilities in time. This keeps the mix of agreed labels and disrupts the timing of review.']
};

function bar(label,fraction,color) {
  return '<div style="margin-block:.8rem;min-width:0">'+
    '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:.25rem 1rem">'+
    '<span>'+esc(label)+'</span><strong style="font-variant-numeric:tabular-nums">'+rate(fraction)+'</strong></div>'+
    '<div aria-hidden="true" style="margin-top:.35rem;height:10px;background:var(--bg-sunken);border-radius:3px;overflow:hidden">'+
    '<div style="height:100%;width:'+(fraction*100)+'%;background:var('+color+')"></div></div></div>';
}

function breakdown(row,method) {
  const labels=['Both readers marked zero','Both readers marked one'];
  return '<div class="grid2">'+row.byAgreedLabel.map((r,i)=>
    '<div><strong>'+labels[i]+'</strong><p>'+number(r.eligible)+' eligible decisions. The third reader differed on '+
    number(r.dissent)+'.</p><p>Of '+number(r.reviewed)+' expected near a disagreement, '+
    number(r.proximity)+' would show a different third mark. The comparison would find '+number(r[method])+'.</p></div>').join('')+'</div>';
}

function comparison(row,method) {
  const [name,gain,description]=comparisons[method];
  const diff=row.recording[gain];
  const primary=row.primary && method==='matched';
  const a=row.pooledCoverage.proximity, b=row.pooledCoverage[method];
  return '<p class="muted">'+esc(description)+'</p>'+
    '<div class="grid2"><div>'+
    '<h3>How often did the third reader differ in the sample?</h3>'+
    '<p class="small muted">Each of the 79 recordings counts equally.</p>'+
    bar('Near a disagreement',row.recording.proximity.mean,'--accent')+
    bar(name,row.recording[method].mean,'--accent-2')+
    '<p><strong id="nr-gain">'+points(diff.mean)+'</strong> · '+
    (primary?'Primary comparison':'Sensitivity check')+'</p>'+
    '<p class="small">95% interval from '+points(diff.interval[0])+' to '+points(diff.interval[1])+
    '. One percentage point (pp) means one additional difference per 100 reviewed decisions.</p></div>'+
    '<div><h3>How many differences would this reach?</h3>'+
    '<p class="small muted">All '+number(row.totals.dissent)+' differences count equally.</p>'+
    bar('Near a disagreement',a,'--accent')+bar(name,b,'--accent-2')+
    '<p id="nr-missed"><strong>'+rate(1-a)+'</strong> would remain outside the proximity sample.</p>'+
    '<p class="small">'+number(row.totals.proximity)+' expected findings across '+number(row.totals.reviewed)+
    ' reviewed decisions. The comparison would find '+number(row.totals[method])+'.</p></div></div>'+
    '<p id="nr-coverage-note">Pooling all reviewed decisions instead of giving each recording one vote changes the proximity yield to '+
    '<strong>'+rate(row.pooledYield.proximity)+'</strong>.</p>';
}

export async function renderThirdReader(host) {
  let report;
  try {
    report=await verifiedNeonatalReview();
  } catch {
    if(host.isConnected)host.innerHTML=notice('The third-reader comparison failed verification. Its results and export are unavailable.','warn');
    return;
  }
  if(!host.isConnected)return;
  const link=(k,title)=>'<a href="'+esc(neonatalReviewLinks[k])+'" target="_blank" rel="noopener noreferrer">'+title+'</a>';
  host.innerHTML='<section class="card" id="nr-review" aria-labelledby="nr-title" style="min-width:0;overflow-wrap:anywhere">'+
    '<div class="eyebrow">Retrospective annotation review · Helsinki</div>'+
    '<h2 id="nr-title" tabindex="-1">When two readers agree, where would a third differ?</h2>'+
    '<p>Start with the seconds where two readers agreed. Give first priority to the seconds closest to a disagreement '+
    'by that same pair, in either time direction. Only then check the third reader’s mark. All three readers take turns in the third position.</p>'+
    '<p>The study counts differences between existing annotations. None of the readers supplies a reference standard.</p>'+
    '<div class="grid2"><label class="field" style="min-width:0">Share of agreed decisions to review'+
    '<select id="nr-budget" style="width:100%;min-width:0" aria-controls="nr-comparison nr-labels nr-reproduce">'+
    '<option value="5">5%</option><option value="10" selected>10% · primary</option><option value="20">20%</option></select></label>'+
    '<label class="field" style="min-width:0">Compare proximity with<select id="nr-method" style="width:100%;min-width:0" aria-controls="nr-comparison nr-labels nr-reproduce">'+
    Object.entries(comparisons).map(([key,[name]])=>'<option value="'+key+'">'+esc(name)+'</option>').join('')+
    '</select></label></div>'+
    '<p class="small muted" id="nr-message" role="status"></p><div id="nr-comparison"></div>'+
    '<details><summary>How selections and differences are counted</summary><div id="nr-labels"></div>'+
    '<p>A unanimous second supplies three possible agreeing pairs. A split vote supplies one pair and one third-reader difference. '+
    'The '+number(report.coverage.complete)+' seconds therefore yield '+number(report.budgets[1].totals.eligible)+' eligible decisions. They are dependent observations.</p>'+
    '<p>The budget is an expectation. If a tie spans the cutoff, all tied seconds get the same chance of selection. '+
    'This explains the fractional totals. For '+report.budgets[1].noSplitPairs+' of '+report.pairRotations+
    ' reader pairs across recordings there was no pair disagreement, so all seconds received the same weight.</p>'+
    '<p>The 95% intervals come from 10,000 resamples of whole recordings, preserving the three reader rotations. '+
    'Review time was never measured. The rule looks both forward and backward in a completed recording.</p>'+
    '<p>Derived from Stevenson, Tapani, Lauronen and Vanhatalo, '+
    '<a href="https://doi.org/10.5281/zenodo.4940267" target="_blank" rel="noopener noreferrer">Zenodo v4</a> · '+
    '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.</p>'+
    '<p>'+link('plan','Analysis plan')+' · '+link('paper','Results and limitations')+' · '+link('aggregate','Verified aggregate')+'</p>'+
    '<p class="small muted">Aggregate SHA-256 <code class="review-digest">'+neonatalReviewDigest+'</code></p></details>'+
    '<div class="actions"><a id="nr-reproduce" class="btn" aria-describedby="nr-message">Reproduce yield difference</a>'+
    '<button id="nr-export" class="btn" type="button">Export all three budgets</button>'+
    '<button id="nr-reset" class="btn small" type="button">Restore primary comparison</button></div></section>';
  const budget=$('#nr-budget',host), method=$('#nr-method',host);
  function update() {
    const row=report.budgets.find(r=>r.percent===Number(budget.value));
    const key=method.value;
    $('#nr-comparison',host).innerHTML=comparison(row,key);
    $('#nr-labels',host).innerHTML=breakdown(row,key);
    $('#nr-reproduce',host).href='#research-labs/reproduce/neonatal/readerBudget/'+key+row.percent;
    $('#nr-message',host).textContent=row.percent+'% budget · '+comparisons[key][0]+
      ' · '+points(row.recording[comparisons[key][1]].mean)+' in mean yield. Both charts use a 0–100% scale.';
  }
  budget.onchange=method.onchange=update;
  $('#nr-export',host).onclick=()=>download('Cerebro-Neonatal-Review.json',neonatalReviewText);
  $('#nr-reset',host).onclick=()=>{budget.value='10';method.value='matched';update();budget.focus();};
  update();
}
