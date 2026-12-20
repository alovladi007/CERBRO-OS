import { $, esc, table } from '../ui.mjs';
import { evidence as cues } from '../../../lib/dreyer-cues-evidence.mjs';
import { evidence as archive } from '../../../lib/dreyer-inventory-evidence.mjs';
import { scoreTable } from '../../../lib/foundation-validation.mjs';

const label = {deficit:'Less frequent hand so far',switch:'Switch hands',left:'Always left',position:'Run number and cue position'};
const scopes = {all:'All retained runs',acquisition:'Acquisition',feedback:'Online feedback'};
const percent = x=>(x*100).toFixed(2)+'%';
const integer = x=>x.toLocaleString('en-US');
const valid = ok=>{ if(!ok) throw Error('Dreyer evidence mismatch'); };

export function schedule(scope, weighting) {
  valid(Object.hasOwn(scopes,scope) && ['balanced','equalPerson'].includes(weighting));
  const group=cues.scopes[scope], position=group.rules.position;
  valid(cues.identifiers===archive.benchmarkCandidates.identifiers &&
    cues.distributedRuns===archive.distributed.motorRuns-1 &&
    cues.scopes.all.runs===archive.benchmarkCandidates.motorRuns-1);
  const rows=Object.entries(label).map(([key,name])=>{
    const rule=group.rules[key], checked=scoreTable(rule.confusion);
    valid(checked.n===group.events && Math.abs(checked.balanced-rule.balanced)<1e-12 &&
      Math.abs(checked.accuracy-rule.accuracy)<1e-12);
    const ci=rule[weighting+'95'];
    return [name,percent(rule[weighting]),ci.map(percent).join('–')];
  });
  const description=weighting==='balanced'?'Pooled balanced accuracy':'Mean participant balanced accuracy';
  const status=scopes[scope]+' · '+integer(group.events)+' cues in '+group.runs+
    ' runs. '+description+' reached '+percent(position[weighting])+
    ' using run number and cue position alone.';
  return {status,html:table(['Cue-only rule','Balanced accuracy','95% interval'],rows,{numeric:[1,2]})+
    '<p>For each person, we used the most common instruction at that run and position among everyone else. '+
    'The history rules reset at each run and use only earlier cues. Ties go left. The less frequent hand was the planned primary rule.</p>'+
    '<p>We resampled 81 identifiers together with all their runs in 10,000 draws. These intervals hold the predictions fixed. They exclude variation from learning a new schedule.</p>'};
}

export const cuePanel=`<section class="card">
  <div class="eyebrow">Dreyer · Event tables only</div>
  <h2>Can the task schedule predict the next hand?</h2>
  <p>A classifier can exploit instructions without using EEG. Compare the schedule with simpler rules before interpreting a brain signal score.</p>
  <div class="grid2">
    <label class="field">Runs<select id="dreyer-scope">
      ${Object.entries(scopes).map(([k,s])=>'<option value="'+k+'">'+esc(s)+'</option>').join('')}
    </select></label>
    <label class="field">How to average recall<select id="dreyer-weight">
      <option value="balanced">Pool cues within each hand</option>
      <option value="equalPerson">Give each person equal weight</option>
    </select></label>
  </div>
  <p id="dreyer-status" role="status"></p><div id="dreyer-table"></div>
  <details><summary>Why the two releases have different run counts</summary>
    <p>The original archive lists ${archive.distributed.motorRuns} motor runs. The NEMAR conversion lists ${cues.distributedRuns}. We checked the flagged pair of original files and found identical signal samples, with 20 conflicting hand labels among 40 matching cue times. Only that pair was checked at the signal level.</p>
    <p>After excluding six possible repeat identifiers, the archive lists ${archive.benchmarkCandidates.motorRuns} runs and the conversion supplies ${cues.scopes.all.runs}. We used only the conversion for the cue analysis. No full cue sequence was shared across different retained identifiers.</p>
    <p>These are results for instruction order. EEG decoding and pretrained performance remain unmeasured on this cohort.</p>
    <p>Derived from Dreyer et al. (2023), <a href="https://doi.org/${archive.doi}" rel="noreferrer">Zenodo archive</a> and
    <a href="https://doi.org/${cues.doi}" rel="noreferrer">NEMAR conversion</a> ·
    <a href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer">CC BY 4.0</a>.</p>
  </details>
</section>`;

export function wireCues(main) {
  const get=name=>$('#dreyer-'+name,main);
  function update(){
    const result=schedule(get('scope').value,get('weight').value);
    get('status').textContent=result.status;
    get('table').innerHTML=result.html;
    const wrap=get('table').querySelector('.table-wrap');
    wrap.tabIndex=0;
    wrap.setAttribute('role','region');
    wrap.setAttribute('aria-label','Dreyer cue rule results');
  }
  get('scope').onchange=get('weight').onchange=update;
  update();
}
