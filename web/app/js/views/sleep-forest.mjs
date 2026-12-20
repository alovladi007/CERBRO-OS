import {download,table} from '../ui.mjs';
import {sleepDetails} from './sleep-overlap.mjs';
import {evidence} from '../../../lib/sleep-forest-evidence.mjs';
import {inspectSleepPairs,pairs,scopes,windowBreakdown} from '../../../lib/sleep-overlap.mjs';

const verified=inspectSleepPairs(evidence);
const count=n=>n.toLocaleString('en-US');
const windows={full:'Full recordings',sleepContext:'Sleep context',outside:'Wake outside context'};
const contrasts={'combined-eeg':'EEG → EEG plus EOG','eeg-eog':'EOG → EEG','eeg-progress':'Recording progress → EEG'};
const options=labels=>Object.entries(labels).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');

export const forestPanel=`<section class="card" aria-labelledby="forest-title">
  <div class="eyebrow">Measured pairs · Original forest replay</div>
  <h2 id="forest-title">What changed on the same 30-second epochs?</h2>
  <p>The replay recovered all 20 fits across five participant folds. The original eight confusion matrices and study summaries matched. Two calculations then compared the same held-out predictions. These measurements stay fixed when you change the hypothetical stage mix.</p>
  <div class="grid2">
    <label class="field">Forest window<select id="sens-forest-scope">${options(windows)}</select></label>
    <label class="field">First → second forest<select id="sens-forest-pair">${options(contrasts)}</select></label>
  </div>
  <p id="sens-forest-status" role="status"></p>
  <div id="sens-forest-report"></div>
  <details><summary>What the replay verifies</summary>
    <p>The first calculation grouped the 16 possible combinations of four correct or incorrect decisions. The second compared predictions directly on each epoch. Both recovered the same counts and intervals. The fits, folds and recordings are shared.</p>
    <p>Inside and outside refer to the 30-minute margins around annotated sleep. Only wake occurs outside. Reference sleep labels determine these boundaries, so this comparison requires known ratings.</p>
    <p>Based on Kemp (2013), <a href="https://doi.org/${evidence.doi}" rel="noreferrer">Sleep-EDF Expanded 1.0.0</a>, PhysioNet. ODC Attribution 1.0.</p>
  </details>
  <button class="btn" type="button" id="sens-forest-save">Export forest pairs</button>
</section>`;

export function forestResults(scope,key){
  if(!scopes.includes(scope) || !Object.hasOwn(pairs,key))throw Error('Unavailable forest comparison');
  const group=verified[scope][key];
  const totals=k=>group.stages.reduce((n,r)=>n+r[k],0);
  const range=windowBreakdown(...pairs[key]);
  const bounds={full:range.refined,sleepContext:range.inside,outside:range.outside}[scope];
  const status=windows[scope]+' · '+contrasts[key]+'. The second forest corrected '+
    count(totals('corrected'))+' ratings and lost '+count(totals('lost'))+'.';
  const html=table(['Outcome','Possible from margins','Measured pairs'],
    [['corrected','Corrected'],['lost','Lost']].map(([k,title])=>[title,bounds[k].map(count).join('–'),count(totals(k))]),
    {numeric:[1,2]})+
    '<p>The ranges come from separate error tables with wake split by context. A correction means only the second forest was right. A loss means only the first was right.</p>'+
    sleepDetails(verified,scope,key);
  return {status,html};
}

export function wireForest(get,focusTables){
  const scope=get('forest-scope'),pair=get('forest-pair'),view=get('forest-report');
  const update=()=>{
    const result=forestResults(scope.value,pair.value);
    get('forest-status').textContent=result.status;
    view.innerHTML=result.html;
    focusTables(view,'Forest study');
  };
  scope.onchange=pair.onchange=update;
  get('forest-save').onclick=()=>download('cerebro-forest-pairs.json',JSON.stringify(evidence,null,2));
  update();
}
