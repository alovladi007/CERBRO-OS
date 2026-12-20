import { table, download } from '../ui.mjs';
import { sleepDetails } from './sleep-overlap.mjs';
import { evidence as linear } from '../../../lib/sleep-linear-evidence.mjs';
import { pairs, scopes } from '../../../lib/sleep-overlap.mjs';
import { evidence as stageData } from '../../../lib/sleep-linear-stages-evidence.mjs';
import { sleepModels, stages } from '../../../lib/eeg-sensitivity.mjs';

const pct=n=>(100*n).toFixed(2)+'%';
const count=n=>n.toLocaleString('en-US');
const windows={full:'Full recordings',sleepContext:'Sleep context',outside:'Wake outside context'};
const comparisons={'combined-eeg':'EEG → EEG plus EOG','eeg-eog':'EOG → EEG','eeg-progress':'Recording progress → EEG'};
const tables=Object.fromEntries(scopes.map(k=>[k,linear.scopes[k].pairs]));
const options=items=>Object.entries(items).map(([k,s])=>'<option value="'+k+'">'+s+'</option>').join('');

export const linearPanel=`<section class="card">
  <div class="eyebrow">Measured pairs · Separate linear study</div>
  <h2>Which sleep ratings changed on the same epoch?</h2>
  <p>These ridge classifiers used the same 153 nights as the original forests. We fit the models separately in five participant folds. This comparison uses their own predictions on real epochs, independent of the hypothetical stage mix.</p>
  <div class="grid2">
    <label class="field">Linear study window<select id="sens-linear-scope">${options(windows)}</select></label>
    <label class="field">First → second linear model<select id="sens-linear-pair">${options(comparisons)}</select></label>
  </div>
  <p id="sens-linear-status" role="status"></p>
  <div id="sens-linear-report"></div>
  <details><summary>How to interpret these pairs</summary>
    <p>A correction means that only the second model was right. A loss means only the first was right. These are changes in agreement with reference ratings. Both nights of a person always belonged to the same fold.</p>
    <p>Each of the five stages had equal weight during training. We estimated feature means and scales on training data only. Two solvers checked every decision. The original forest comparison has its own validation and cannot use these numbers.</p>
    <p>Based on Kemp (2013), <a href="https://doi.org/${linear.doi}" rel="noreferrer">Sleep-EDF Expanded 1.0.0</a>, PhysioNet. ODC Attribution 1.0.</p>
  </details>
  <button type="button" class="btn" id="sens-linear-save">Export linear study</button>
</section>`;

const points=value=>(value>0?'+':'')+(value*100).toFixed(2);
const estimate=x=>points(x.value)+' ['+x.bootstrap95.map(points).join(', ')+']';
export function stageTable(scope) {
  if(!scopes.includes(scope) || stageData.sourcePlan!==linear.plan) throw Error('Wrong stage study');
  const rows=stageData.scopes[scope];
  const labels=scope==='full'?stages:[scope==='outside'?'Wake outside context':'Wake in context'];
  return '<h3>Recall change within reference stages</h3>'+
    '<p>EEG plus EOG minus EEG, in percentage points. Brackets show 95% intervals from resampling people. Only people with that stage contribute.</p>'+
    table(['Reference','People','Epochs','Pooled change','Equal-person change'],
      rows.map((row,i)=>[labels[i],row.people,count(row.epochs),estimate(row.pooled),estimate(row.equalPerson)]),
      {numeric:[1,2,3,4]})+
    '<p>The rows share people. These exploratory intervals hold the fits fixed and have no multiple-comparison adjustment.'+
    (scope==='full'?' The two context views split the wake row. Six people had no retained deep-sleep epochs.':' Only wake changes when we split the recordings by sleep context.')+'</p>';
}

export function linearResults(scope,key) {
  if (!scopes.includes(scope) || !Object.hasOwn(pairs,key)) throw Error('Unavailable linear comparison');
  const r=tables[scope][key], totals=field=>r.stages.reduce((n,v)=>n+v[field],0);
  const status=windows[scope]+' · '+comparisons[key]+'. The second model corrected '+
    count(totals('corrected'))+' ratings and lost '+count(totals('lost'))+'.';
  const rows=linear.scopes[scope].models;
  const individual=rows?table(['Linear classifier','Accuracy','Mean recall','Macro F1'],
    pairs[key].map(k=>[sleepModels[k],pct(rows[k].accuracy),pct(rows[k].balanced),rows[k].macroF1.toFixed(3)]),
    {numeric:[1,2,3]}):'<p>Only wake occurs outside context. Five-stage scores are undefined in this subset.</p>';
  return {status,html:sleepDetails(tables,scope,key)+individual+(key==='combined-eeg'?stageTable(scope):'')};
}

export function wireLinear(get){
  const scope=get('linear-scope'),pair=get('linear-pair'),view=get('linear-report');
  const update=()=>{
    const result=linearResults(scope.value,pair.value);
    get('linear-status').textContent=result.status;
    view.innerHTML=result.html;
    for(const box of view.querySelectorAll('.table-wrap')){
      box.tabIndex=0;
      box.setAttribute('role','region');
      box.setAttribute('aria-label','Linear study · '+box.querySelector('th').textContent);
    }
  };
  scope.onchange=pair.onchange=update;
  get('linear-save').onclick=()=>download('cerebro-linear-sleep.json',JSON.stringify({...linear,stageAnalysis:stageData},null,2));
  update();
}
