import { evidence } from '../../../lib/atlas-centers-evidence.mjs';
import { evidence as original } from '../../../lib/connectome-evidence.mjs';
import { esc, table, download } from '../ui.mjs';

const fmt=x=>x.toFixed(4);
const span=xs=>xs.map(fmt).join('–');
const centers=['64 ch · 1.5 T','64 ch · 3 T','64 ch · 7 T','256 ch · 3 T'];
const limits='The comparisons reuse centers. The atlases and durations reuse people. Distance, parcel size and spatial autocorrelation remain uncontrolled. No spatial significance or individual prediction follows.';

export const centersPanel=`<section class="card">
  <div class="eyebrow">Disjoint groups · Four acquisition centers</div>
  <h2>Does agreement survive a change of center?</h2>
  <p>Compare a center’s average EEG map with fMRI from the same center or from different participants at other centers. The atlas selection above applies here.</p>
  <div class="grid2">
    <label class="field">Recording duration<select id="align-duration"><option value="full">Full recordings</option><option value="short">Five minutes</option></select></label>
    <label class="field">Center map adjustment<select id="align-controls"><option value="adjusted">Remove region and connection-class effects</option><option value="raw">Original values</option></select></label>
  </div>
  <p id="align-center-summary" role="status"></p><div id="align-centers"></div>
  <details><summary>Inspect all 16 ordered correlations</summary><p>Read across one EEG center to compare the four fMRI centers. Bold entries pair the same center.</p><div id="align-center-matrix"></div></details>
  <p>${limits} The shorter data also differ in session selection.</p>
  <button type="button" class="btn" id="align-center-save">Export center comparisons</button>
  <a class="btn" href="https://github.com/alovladi007/CERBRO-OS/blob/${evidence.plan}/docs/ATLAS-CENTERS-PLAN.md" rel="noreferrer">Analysis plan</a>
</section>`;

export function displayCenters(atlas, duration, control) {
  const key=atlas+'-'+duration;
  if (!Object.hasOwn(evidence.studies,key) || !['adjusted','raw'].includes(control))
    throw Error('Unknown center comparison');
  const r=evidence.studies[key][control];
  const summary=(atlas==='desikan'?'Desikan':'Destrieux')+' · '+
    (duration==='full'?'Full duration':'Five minutes')+' · '+
    (control==='adjusted'?'Adjusted':'Original')+'. Mean correlation was '+fmt(r.different.mean)+
    ' across different centers and '+fmt(r.same.mean)+' within the same center.';
  const body=table(['Comparison','Pairs','Mean r','Range'],[
    ['Different centers',12,fmt(r.different.mean),span(r.different.limits)],
    ['Same center',4,fmt(r.same.mean),span(r.same.limits)]],{numeric:[1,2,3]})+
    '<p>Omitting each center in turn left six different-center pairs. Their mean ranged from '+span(r.omissionRange)+'.</p>'+
    '<h3>One center against the other three</h3><p>Hold out one center and average the other three maps equally before normalizing. Read each column from the held center’s perspective.</p>'+
    table(['Held center','People','EEG vs other fMRI','fMRI vs other EEG'],centers.map((name,i)=>
      [esc(name),original.sites[evidence.sites[i]],fmt(r.heldEEG[i]),fmt(r.heldFMRI[i])]),{numeric:[1,2,3]});
  const matrix=table(['EEG / fMRI',...centers],r.matrix.map((row,i)=>[centers[i],...row.map((x,j)=>
    i===j?'<strong>'+fmt(x)+'</strong>':fmt(x))]),{numeric:[1,2,3,4]});
  return {summary,body,matrix};
}

export function wireCenters(get) {
  const show=()=>{
    const result=displayCenters(get('atlas').value,get('duration').value,get('controls').value);
    get('center-summary').textContent=result.summary;
    get('centers').innerHTML=result.body;
    get('center-matrix').innerHTML=result.matrix;
    for (const id of ['centers','center-matrix']) {
      for (const box of get(id).querySelectorAll('.table-wrap')) {
        box.tabIndex=0;
        box.setAttribute('role','region');
        box.setAttribute('aria-label',box.querySelector('thead th').textContent+' correlations');
      }
    }
  };
  get('duration').onchange=get('controls').onchange=show;
  get('center-save').onclick=()=>download('cerebro-atlas-centers.json',
    JSON.stringify({...evidence,limits,order:'EEG rows and fMRI columns in sites order'},null,2));
  return show;
}
