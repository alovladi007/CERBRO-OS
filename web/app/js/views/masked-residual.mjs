import { $, pageHead, metric, table, notice, download } from '../ui.mjs';
import { readCondition, verifyResidual, residualDigest } from '../../../lib/masked-residual.mjs';

const windows={post:'After cue',pre:'Before cue'};
const montages={bipolar:'Disjoint bipolar pairs',original:'Original electrodes'};
const fmt=x=>x.toFixed(7).replace('-','−');
const signed=x=>(x>0?'+':'')+fmt(x);
const percent=x=>(x>0?'+':'')+(100*x).toFixed(2).replace('-','−')+'%';
const options=obj=>Object.entries(obj).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
const interval=a=>a.map(signed).join(' to ');
function foldPlot(d) {
  const spread=Math.max(...d.byFold.map(Math.abs),...d.bootstrap95.map(Math.abs)) || 1;
  const x=v=>315+183*v/spread;
  return '<div class="table-wrap"><svg role="img" aria-label="Network error minus ridge error across five held-out folds. Values below zero favor the network." width="100%" viewBox="0 0 660 275" style="min-width:550px;max-width:810px" fill="currentColor" font-size="14">'+
    '<text x="120" y="20">Lower error</text><text x="315" y="20" text-anchor="middle">Zero</text><text x="510" y="20" text-anchor="end">Higher error</text>'+
    '<path d="M315 28 V263" stroke="currentColor" opacity=".5"/>'+
    d.byFold.map((v,i)=>{
      const y=50+34*i;
      return '<text x="6" y="'+(y+5)+'">Fold '+(i+1)+'</text><line x1="315" y1="'+y+'" x2="'+x(v)+'" y2="'+y+'" stroke="'+(v<0?'var(--accent, currentColor)':'currentColor')+'" stroke-width="10"/>'+
        '<text text-anchor="end" x="648" y="'+(y+5)+'">'+signed(v)+'</text>';
    }).join('')+
    '<path d="M6 211H647" stroke="currentColor" opacity=".25"/><text x="6" y="243">Mean</text>'+
    '<line x1="'+x(d.bootstrap95[0])+'" x2="'+x(d.bootstrap95[1])+'" y1="238" y2="238" stroke="currentColor" stroke-width="3"/>'+
    '<circle cx="'+x(d.mean)+'" cy="238" r="6"/><text text-anchor="end" x="648" y="243">'+signed(d.mean)+'</text></svg></div>';
}
export async function renderMaskedResidual(main) {
  let report;
  try{report=await verifyResidual();}
  catch{main.innerHTML=notice('The trained model results do not match the pinned study. Reopen a complete release.','warn');return;}
  const primary=readCondition(report,'post','bipolar',false);
  main.innerHTML=pageHead('Brain foundation models · Development experiment','Can a network improve a missing electrode estimate?',
    'We tested whether a small neural network could correct the errors of a linear estimate using the other sensors.',
    '<a class="btn" href="#research-labs/foundation-validation">Linear controls</a>')+
    '<div id="mr-study" class="stack"><section class="card"><div class="eyebrow">Prespecified comparison · after cue · disjoint bipolar pairs</div>'+
    '<h2>No clear improvement over ridge regression</h2><div class="metrics">'+
    metric('Error reduction',percent(primary.reduction),'Relative to ridge regression')+
    metric('People improved',primary.paired.improved+' of '+primary.people,'Equal weight per person')+
    metric('Verified models',String(report.fits),'Five folds × three starts × four settings')+'</div>'+
    '<p>Average error fell slightly, but the interval for the difference included zero. The original electrode layout gave a different result. These 60 people all belong to the development set. The other 43 participants were excluded.</p></section>'+
    '<section class="card"><h2>Compare signal conditions</h2><div class="actions">'+
    '<label class="field">Two-second window<select id="mr-window">'+options(windows)+'</select></label>'+
    '<label class="field">Sensor layout<select id="mr-layout">'+options(montages)+'</select></label>'+
    '<label class="field">Neighboring signals<select id="mr-control"><option value="same">Same trial</option><option value="rotate">Different trial, same person</option></select></label></div>'+
    '<div id="mr-view" aria-live="polite"></div>'+
    '<p class="small muted">Bars show corrected error minus linear error. Each fold holds out 12 participants. The dot and line give the overall mean difference and its 95% interval, based on 10,000 draws of whole participants. Plot scale changes with the selected setting.</p></section>'+
    '<section class="card"><h2>All four fits with simultaneous inputs</h2>'+
    '<p>Each row compares three independent starts of the correction network. The ensemble averages their corrections before measuring error. It can have lower error than each separate fit.</p>'+
    table(['Window','Layout','Linear','Start 311','Start 571','Start 809','Ensemble'],Object.keys(windows).flatMap(w=>Object.keys(montages).map(k=>{
      const m=report.results[w][k].mse;
      return [windows[w],montages[k],...[m.ridge,m.seed311,m.seed571,m.seed809,m.combined].map(fmt)];
    })),{numeric:[2,3,4,5,6]})+
    '<p>Only the after-cue bipolar comparison with simultaneous inputs was primary. The remaining comparisons are descriptive. Lower mean squared error is better. This metric measures recovery of log amplitude. It does not measure motor decoding accuracy.</p></section>'+
    '<section class="card"><h2>How the comparison was made</h2>'+
    '<p>Each of 2,692 accepted trials supplies four half-second blocks and two targets. The network receives only simultaneous measurements from other sensors, plus target and block indicators. All rows for a person remain in one fold. We compute each person’s mean squared error before averaging over people.</p>'+
    '<p>Each residual network has 32 and 16 hidden units. Training lasted 20 epochs per fit. A separate numerical implementation checked every test correction. The full report reproduced from saved numeric weights. The browser verifies the group arithmetic and report digest. It does not train or install these models.</p>'+
    '<p>The original trial screen could see the full signal. Neighboring sensors share noise and some layouts share a reference. A different trial retains person-specific information. No independent devices, new clinical cohort or external pretrained weights entered this experiment.</p>'+
    '<p>Schalk G (2009), <a href="https://doi.org/10.13026/C28G6P" target="_blank" rel="noopener noreferrer">EEGMMIDB 1.0.0</a>, PhysioNet, ODC-By 1.0. '+
    '<a href="https://github.com/alovladi007/CERBRO-OS/blob/'+report.method.protocol+'/docs/MASKED-RESIDUAL-PLAN.md" target="_blank" rel="noopener noreferrer">Analysis plan</a></p>'+
    '<p class="small muted">Export SHA-256 <code class="review-digest">'+residualDigest+'</code></p>'+
    '<button class="btn" id="mr-export">Export aggregate comparison</button></section></div>';
  const root=$('#mr-study',main),field=k=>$('#mr-'+k,root);
  function refresh(){
    const w=field('window').value,k=field('layout').value,rotated=field('control').value==='rotate';
    const a=readCondition(report,w,k,rotated),d=a.paired;
    const cue=w==='post'?'0.75 to 2.75 seconds after the cue':'2.25 to 0.25 seconds before the cue';
    const sensor=k==='bipolar'?'Predict C3 − FC3 or C4 − FC4 from three differences using distinct electrodes.':'Predict C3 or C4 from the other nine original sensors.';
    const direction={lower:'The interval lies below zero.',higher:'The interval lies above zero.',uncertain:'The interval includes zero.'};
    field('view').innerHTML='<p><strong>'+(a.primary?'Primary comparison':'Descriptive comparison')+'</strong> · '+cue+'</p><p>'+sensor+
      (rotated?' Input trials are shifted by half the person’s trial count. The original target stays in place.':' Input and missing target refer to the same block.')+'</p>'+
      '<div class="metrics">'+metric('Linear error',fmt(a.ridge),'Mean squared error')+metric('Corrected error',fmt(a.combined),'Linear + neural correction')+
      metric('Change',signed(d.mean),direction[a.direction])+'</div>'+foldPlot(d)+
      '<p id="mr-interval">95% interval '+interval(d.bootstrap95)+'. '+d.improved+' people improved, '+a.worse+' worsened and '+d.tied+' tied.</p>';
  }
  for(const k of ['window','layout','control'])field(k).onchange=refresh;
  field('export').onclick=()=>download('Cerebro-Masked-EEG.json',JSON.stringify(report));
  refresh();
}
