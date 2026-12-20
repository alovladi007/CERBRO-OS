import {metric,table,download} from '../ui.mjs';
import {transferPairs} from '../../../lib/transfer-pairs-evidence.mjs';
import {evidence as study} from '../../../lib/eeg-transfer-evidence.mjs';
import {pairedErrors} from '../../../lib/paired-errors.mjs';

const cohorts={external:'Graz · both days',source:'PhysioNet · source holdout'};
const comparisons={'spatial-post':'Local EEG → spatial EEG','spatial-earlySpatial':'Spatial EEG before → after',
  'spatial-sequence':'Cue history → spatial EEG','post-pre':'Local EEG before → after'};
const cols=['bothCorrect','corrected','lost','bothWrong'];
const pct=x=>(100*x).toFixed(2)+'%';
const change=x=>(x>0?'+':'')+(100*x).toFixed(2)+' pp';
const num=x=>x.toLocaleString('en-US');
const options=items=>Object.entries(items).map(([k,label])=>`<option value="${k}">${label}</option>`).join('');
const assert=ok=>{if(!ok)throw Error('Transfer pair summary mismatch.');};

export function validatePairs(data){
  assert(data.schema==='cerbro-transfer-pairs-v1' && data.protocol===study.protocol &&
    data.indexSha256===study.sourceStudy && data.bootstrap.seed===742 && data.bootstrap.draws===10000);
  for(const key of Object.keys(cohorts)){
    const source=key==='external'?study.external:study.sourceTest;
    const group=data.cohorts[key];
    assert(group.trials===source.trials && group.participants===source.participants);
    for(const k of Object.keys(comparisons)){
      const result=group.comparisons[k], [b,a]=k.split('-').map(id=>source.models[id]);
      const bounds=pairedErrors(a.confusion,b.confusion);
      assert(result.rows.length===2);
      for(let i=0;i<2;i++){
        const row=result.rows[i], margin=bounds.rows[i];
        assert(cols.every(c=>Number.isSafeInteger(row[c]) && row[c]>=0) &&
          cols.reduce((s,k)=>s+row[k],0)===margin.support &&
          row.bothCorrect+row.corrected===margin.alternative && row.bothCorrect+row.lost===margin.baseline);
      }
      const changed=result.rows.reduce((s,r)=>s+r.corrected+r.lost,0)/group.trials;
      const expected={changed,pooled:bounds.net/group.trials,balanced:b.balancedAccuracy-a.balancedAccuracy};
      for(const [name,value] of Object.entries(expected)){
        const row=result[name], [low,high]=row.bootstrap95;
        assert(Number.isFinite(row.value) && Math.abs(row.value-value)<1e-12 &&
          row.bootstrap95.length===2 && Number.isFinite(low) && Number.isFinite(high) &&
          low<=high && low>=(name==='changed'?0:-1) && high<=1);
        if(name==='balanced' && source.differences[k]){
          const ref=source.differences[k].bootstrap95;
          assert(row.bootstrap95.every((x,i)=>Math.abs(x-ref[i])<1e-12));
        }
      }
    }
  }
  return true;
}

export const transferSection=`<section class="card" aria-labelledby="tp-title">
  <div class="eyebrow">Same trials · original recordings</div>
  <h2 id="tp-title">Which predictions changed across laboratories?</h2>
  <p>Both classifiers learned from 60 PhysioNet participants. Neither saw a test participant during training. Choose a cohort to compare decisions on the same trials.</p>
  <label class="field">Test cohort<select id="tp-cohort">${options(cohorts)}</select></label>
  <label class="field">First method → second method<select id="tp-pair">${options(comparisons)}</select></label>
  <div id="tp-results" aria-live="polite" aria-atomic="true"></div>
  <div class="actions"><button class="btn" id="tp-other">Switch cohort</button>
    <button class="btn" id="tp-save">Export aggregate pairs</button></div>
  <p class="small muted">Two numerical solvers agreed on 21,320 predictions. The replay covers PhysioNet and Graz. No Cho trial pairs were measured here.</p>
</section>`;

export function pairResults(key,pair){
  const group=transferPairs.cohorts[key], result=group.comparisons[pair];
  const totals=cols.map(c=>result.rows[0][c]+result.rows[1][c]);
  const rows=result.rows.map((r,i)=>[i?'Right':'Left',...cols.map(c=>num(r[c])),num(r.corrected-r.lost)]);
  rows.push(['All',...totals.map(num),num(totals[1]-totals[2])]);
  const estimates=[['Changed decisions','changed',pct],['Pooled accuracy change','pooled',change],
    ['Balanced change by person','balanced',change]].map(([label,k,format])=>
      [label,format(result[k].value),result[k].bootstrap95.map(format).join(' to ')]);
  return `<h3>${cohorts[key]} · ${num(group.trials)} trials</h3>
    <div class="grid3">${metric('Corrected',num(totals[1]),'Second method only')}
      ${metric('Lost',num(totals[2]),'First method only')}
      ${metric('Net correct',num(totals[1]-totals[2]),'Second minus first')}</div>
    ${table(['Cue','Both right','Corrected','Lost','Both wrong','Net'],rows,{numeric:[1,2,3,4,5]})}
    <details><summary>Compare pooled and participant-balanced results</summary>
      ${table(['Measure','Estimate','95% interval'],estimates,{numeric:[1,2]})}
      <p>Each draw resampled ${group.participants} people with replacement. ${key==='external'?'Both days stayed together.':''} Pooled accuracy counts trials equally. Balanced accuracy gives each hand equal weight within each person, then weights people equally. pp = percentage points.</p>
      <p>All 10,000 draws keep the models fixed. ${key==='external' && pair==='spatial-post'?'When training people were also resampled, the original balanced interval widened to '+study.refit.difference.map(change).join(' to ')+'. It includes zero.':''}</p>
      ${key==='source' && pair==='post-pre'?'<p>The timing interval is sensitive to simulation draws near zero. <a href="#research-labs/motor-imagery">Inspect the timing check</a>.</p>':''}
    </details>`;
}

export function wireTransferPairs(get){
  validatePairs(transferPairs);
  const cohort=get('cohort'),pair=get('pair'),other=get('other');
  function render(){
    get('results').innerHTML=pairResults(cohort.value,pair.value);
    other.textContent=cohort.value==='external'?'Compare on PhysioNet':'Compare on Graz';
  }
  cohort.onchange=pair.onchange=render;
  other.onclick=()=>{
    cohort.value=cohort.value==='external'?'source':'external';
    render();
  };
  get('save').onclick=()=>download('Cerebro-Transfer-Pairs.json',JSON.stringify(transferPairs,null,2));
  render();
}
