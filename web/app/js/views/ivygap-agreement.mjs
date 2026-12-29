import {$,esc,notice,pageHead,download} from '../ui.mjs';
import {ivygapAgreementDigest,ivygapRegion,verifiedIvygapAgreement} from '../../../lib/ivygap-agreement.mjs';
import {enableConsistency} from './ivygap-consistency.mjs';

const titles={ET:'Enhancing tumor',NET:'Nonenhancing tumor',ED:'Edema',TC:'Tumor core',WT:'Whole tumor'};
const points=x=>(100*x).toFixed(2);
const pct=x=>points(x)+'%';
const interval=(bounds,format=points)=>bounds.map(format).join(' to ');

function overlapBar(means) {
  const parts=[['dice','Overlap','var(--muted)'],['mismatch','Volume difference','var(--warn)'],
    ['residual','Additional spatial loss','var(--accent)']];
  let start=0;
  const bars=parts.map(([key,,color])=>{
    const width=means[key].value*100;
    const bar='<rect x="'+start+'%" width="'+width+'%" height="18" fill="'+color+'"/>';
    start+=width;
    return bar;
  }).join('');
  return '<figure id="ia-loss" style="margin:16px 0"><figcaption>Mean overlap on a 100-point Dice scale. '+
    'The last two segments make up the loss of '+points(means.loss.value)+' points.</figcaption>'+
    '<svg aria-hidden="true" width="100%" height="18" style="margin:10px 0;display:block;border-radius:4px">'+bars+'</svg>'+
    '<div class="grid3">'+parts.map(([key,title,color])=>
      '<div style="border-left:3px solid '+color+';padding-left:10px"><h3>'+title+'</h3>'+
      '<strong style="font-variant-numeric:tabular-nums">'+points(means[key].value)+'</strong>'+
      '<br><span class="small muted">95% interval '+interval(means[key].bootstrap95)+'</span></div>').join('')+
    '</div></figure>';
}

function selected(r,key,denominator) {
  const row=ivygapRegion(r,key), c=r.coverage;
  if(row.status==='withheld') return '<h3>Whole tumor · withheld</h3><p>All '+row.counts.failed+
    ' whole-tumor entries failed the consistency check. The reported Dice score differed from the score implied by '+
    'precision and sensitivity in each case. The reason is unknown.</p><p>No estimate, threshold rate or paired comparison '+
    'with enhancing tumor is available. The export preserves the failure count.</p>'+
    '<button type="button" class="btn" id="ia-explain" aria-controls="ia-audit">Compare two counting rules</button>';
  const m=row.means, checked=row.counts.validated, measure=row[denominator];
  return '<h3>'+titles[key]+(key==='ET'?' · primary':'')+'</h3>'+
    '<p class="result-big">'+points(m.residual.value)+' <small>points beyond volume difference</small></p>'+
    '<p><strong>'+checked+' of '+c.paired+' pairs</strong> contributed. The 95% bootstrap interval for this additional loss is '+
    interval(m.residual.bootstrap95)+' points. Each person counts equally.</p>'+
    overlapBar(m)+
    '<p>At these volumes, the two masks would agree most if the smaller lay entirely inside the larger. '+
    'The additional loss reflects differences in which tissue the masks include.</p>'+
    '<p class="small">Total loss has a 95% interval of '+interval(m.loss.bootstrap95)+' points. '+
    c.absent+' pairs lack a table row. '+(row.counts.zeroDice?
      'One more pair had zero Dice, so its volume ratio could not be verified. Excluding it can favor higher overlap. ':
      'There were no zero-Dice exclusions. ')+
    'Allowing every excluded pair to contribute anywhere from 0 to 100 points gives bounds of <strong>'+
    interval(row.residualBounds)+' points</strong> for the full '+c.paired+'-pair mean additional loss. These are missing-data bounds.</p>'+
    '<hr class="divider"><h3>Similar volume with limited overlap</h3>'+
    '<p>Volumes differed by at most 10% of their average in '+row.volumeClose+' of '+checked+' pairs. '+
    'We counted those pairs when Dice was also below 0.80.</p>'+
    '<p id="ia-rate"><strong>'+measure.cases+' of '+measure.total+' '+(denominator==='joint'?
      'valid pairs met both criteria':'pairs with similar volumes had low overlap')+' ('+pct(measure.value)+')</strong>. '+
    'Wilson 95% interval '+interval(measure.wilson95,pct)+'.</p>'+
    '<p class="small muted">The numerator stays fixed when you change the denominator. Small subsets give wide intervals. '+
    'The cutoffs illustrate measurement differences and have no clinical interpretation.</p>';
}

function summary(r) {
  return '<section class="card"><h2>Additional loss by region</h2>'+
    '<p>The same person can contribute to several regions. The table gives separate summaries in Dice points. '+
    'No within-person difference between regions is estimated.</p>'+
    '<div class="table-wrap" role="region" tabindex="0" aria-label="Regional loss summaries">'+
    '<table aria-label="Additional spatial loss by region"><thead><tr><th scope="col">Region</th>'+
    '<th class="num" scope="col">Valid / paired</th><th class="num" scope="col">Mean loss beyond volume</th>'+
    '<th class="num" scope="col">95% interval</th></tr></thead><tbody>'+
    Object.entries(titles).map(([k,title])=>{
      const x=r.regions[k];
      return '<tr><th scope="row" style="border-color:var(--line)">'+title+'</th><td class="num">'+
        x.counts.validated+' / '+r.coverage.paired+'</td>'+(x.status==='withheld'?
          '<td class="num" colspan="2">Withheld · '+x.counts.failed+' failed checks</td>':
          '<td class="num">'+points(x.means.residual.value)+'</td><td class="num">'+interval(x.means.residual.bootstrap95)+'</td>')+'</tr>';
    }).join('')+'</tbody></table></div>'+
    '<p>We resampled whole people 10,000 times for each bootstrap interval. Uncertainty in the two workflows and '+
    'the effects of mapping scans to the same atlas are outside these intervals.</p></section>';
}

function source(r) {
  const c=r.coverage;
  const link=(href,title)=>'<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+esc(title)+'</a>';
  const digest=(title,value)=>'<p>'+title+' <code class="review-digest">'+esc(value)+'</code></p>';
  return '<section class="card"><h2>Evidence and limits</h2>'+
    '<p>UPenn and Case Western Reserve University reviewed segmentations from preoperative glioblastoma MRI. '+
    'Of '+c.people+' people, '+c.unpaired+' lacked a second segmentation. The public SRI table covers '+c.table+
    ' of the '+c.paired+' with a pair. This analysis uses only published measurements. It did not access scans or masks.</p>'+
    '<p>The workflows began in different atlas spaces. Registration, preprocessing and expert review can all contribute '+
    'to disagreement. Neither workflow defines truth. This comparison cannot establish clinical accuracy or change over time.</p>'+
    '<p>'+esc(r.source)+' '+link('https://doi.org/'+r.doi,'DOI '+r.doi)+' · '+
    link('https://www.cancerimagingarchive.net/analysis-result/ivygap-radiomics/','IvyGAP-Radiomics v2')+' · '+
    link('https://creativecommons.org/licenses/by/3.0/',r.license)+' · '+link(r.policy,'TCIA use and privacy')+' · '+
    link('https://doi.org/'+r.descriptor,'Source methods')+'. We derived aggregate overlap losses, intervals and bounds.</p>'+
    '<details id="ia-checks"><summary>Study decisions and verification</summary>'+
    '<p>After the whole-tumor check failed, the analysis stopped. We recorded that failure before calculating any means. '+
    'An amendment allowed the other regions to proceed with additional checks using Jaccard, signed volume similarity and '+
    'the reported errors. No field was substituted. Repeated checks of one table cannot verify the underlying images.</p>'+
    '<p>This browser verifies the aggregate fingerprint, counts, missing-data bounds, Wilson intervals and loss calculations. '+
    'Recomputing bootstrap intervals requires the original public table.</p>'+
    digest('Original plan',r.protocol)+digest('Validation stop',r.stop)+digest('Amendment',r.amendment)+
    digest('Archive SHA-256',r.digests.archive)+digest('Table SHA-256',r.digests.table)+
    digest('Export SHA-256',ivygapAgreementDigest)+'</details>'+
    '<div class="actions"><button id="ia-export" class="btn primary" type="button">Export full aggregate JSON</button>'+
    '<a class="btn" href="#research-labs/oncology-review">Linked cohort review</a></div></section>';
}

export async function renderIvygapAgreement(main) {
  let r;
  try {r=await verifiedIvygapAgreement();}
  catch {
    main.innerHTML=notice('The IvyGAP aggregate failed verification. Reopen the complete release.','warn');
    return;
  }
  main.innerHTML=pageHead('Neuro-oncology · IvyGAP','When tumor volumes agree',
    'Two masks can cover the same volume while marking different tissue. How much overlap did the two expert workflows lose beyond the difference in size?',
    '<a class="btn" href="#research-labs/oncology">Neuro-oncology lab</a>')+
    '<div id="ia-review" class="stack"><section class="card"><h2>Inspect a tumor region</h2>'+
    '<p>Dice measures spatial overlap. A score of 100 here means identical masks. A score of zero means no overlap.</p>'+
    notice('<strong>Whole tumor withheld.</strong> All 29 whole-tumor rows failed verification. The planned comparison with '+
      'enhancing tumor is unavailable. Only regions that passed the amended checks are shown.','warn')+
    '<div class="grid2"><label class="field">Tumor region<select id="ia-region" aria-controls="ia-result">'+
    Object.entries(titles).map(([key,name])=>'<option value="'+key+'">'+name+(key==='ET'?' · primary':
      key==='WT'?' · withheld':'')+'</option>').join('')+'</select></label>'+
    '<label class="field">Low-overlap denominator<select id="ia-denominator" aria-controls="ia-result">'+
    '<option value="joint">All valid pairs</option><option value="amongClose">Pairs with similar volumes</option></select></label></div>'+
    '<div id="ia-result"></div><p id="ia-status" role="status" class="small muted"></p></section>'+
    summary(r)+'<section id="ia-audit" class="card" aria-label="Whole-tumor counting audit" tabindex="-1"></section>'+
    source(r)+'</div>';
  const root=$('#ia-review',main), region=$('#ia-region',root), denominator=$('#ia-denominator',root);
  function refresh() {
    const key=region.value, row=ivygapRegion(r,key), mode=denominator.value;
    denominator.disabled=row.status==='withheld';
    $('#ia-result',root).innerHTML=selected(r,key,mode);
    const explain=$('#ia-explain',root);
    if(explain) explain.onclick=()=>{
      const panel=$('#ia-audit',root);
      panel.focus({preventScroll:true});
      panel.scrollIntoView({block:'start'});
    };
    $('#ia-status',root).textContent=titles[key]+' · '+(denominator.disabled?'Withheld after 29 failed checks.':
      points(row.means.residual.value)+' points of additional loss. '+row[mode].cases+' of '+row[mode].total+' pairs met both criteria.');
  }
  region.onchange=denominator.onchange=refresh;
  $('#ia-export',root).onclick=()=>download('Cerebro-IvyGAP-Agreement.json',JSON.stringify(r));
  refresh();
  await enableConsistency($('#ia-audit',root),r);
}
