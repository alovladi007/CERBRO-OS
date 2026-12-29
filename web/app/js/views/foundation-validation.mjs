import { exposurePanel, wireExposure } from './exposure-screen.mjs';
import {cuePanel,wireCues} from './dreyer-cues.mjs';
import { $, esc, notice, pageHead, table } from '../ui.mjs';
import { references, protocols, compareTask, devices, planWindow } from '../../../lib/foundation-validation.mjs';
import { evidence } from '../../../lib/masked-eeg-evidence.mjs';
import { evidence as controls } from '../../../lib/masked-controls-evidence.mjs';

const percent = x => (100*x).toFixed(2)+'%';
const options = entries => Object.entries(entries).map(([key,row])=>
  '<option value="'+esc(key)+'">'+esc(row.name || key)+'</option>').join('');
const models = {mean:'Training mean',sensors:'Other electrodes',times:'Other times',both:'Both'};
const arrangements = {original:'9 electrodes',single:'3 electrodes',bipolar:'3 separate electrode pairs'};

export function recovery(window) {
  const primary=evidence.windows[window], checks=controls.windows[window];
  const timing=window==='post'?'After the cue':'Before the cue';
  const rows=Object.entries(models).map(([key,name])=>{
    const m=primary[key];
    return [name,m.mse.toFixed(5),percent(m.reduction),m.foldRange.map(percent).join('–')];
  });
  const rotations=Object.entries(arrangements).map(([key,name])=>{
    const m=checks[key];
    return [name,percent(m.aligned.reduction),percent(m.rotated.reduction)];
  });
  return '<p role="status">'+timing+', other electrodes reduced prediction error by <strong>'+
    percent(primary.sensors.reduction)+'</strong>. Switching to a different trial from the same person still reduced error by <strong>'+
    percent(checks.original.rotated.reduction)+'</strong>.</p>'+
    table(['Predictors','Mean squared error','Reduction','Five-fold range'],rows,{numeric:[1,2,3]})+
    '<h3>How much survives a trial mismatch?</h3>'+
    table(['Predictors','Same trial','Different trial'],rotations,{numeric:[1,2]})+
    '<p>Stable amplitude or noise shared across trials may help. Subtracting two electrodes removes a common additive reference, but also changes the target. Each row uses its own training mean.</p>';
}

export function comparison(key) {
  const r=compareTask(key);
  const scores=r.models.length ? '<h3>CEREBRO results · '+r.participants+' people · '+
    r.models[0].n.toLocaleString('en-US')+' '+r.unit+'</h3>'+
    table(['Model or control','Balanced accuracy','Accuracy','Macro F1'],
      r.models.map(row=>[esc(row.label),percent(row.balanced),percent(row.accuracy),row.macroF1.toFixed(3)]),
      {numeric:[1,2,3]})+
    '<p class="small muted">Pooled counts weight observations within each class. Scores averaged over people in the source study can differ.</p>'+
    '<a class="btn" href="#research-labs/'+r.route+'">Inspect this study</a>':'';
  return '<p role="status"><strong>'+esc(r.exposure)+'</strong> · '+esc(r.name)+'</p>'+
    '<p>'+esc(r.study)+(r.listed?' appears in the published EEG training configuration.':' was absent from the checked EEG configuration.')+
    ' We cannot verify which of our recordings a checkpoint saw.</p>'+
    '<div class="grid2"><div><h3>CEREBRO</h3><p>'+esc(r.ours)+'</p></div>'+
    '<div><h3>NeuralBench reference</h3><p>'+esc(r.reference)+' '+esc(r.split)+'</p></div></div>'+
    notice(esc(r.mismatch)+' No direct leaderboard comparison.','warn')+scores;
}

function showGrid(device,count) {
  const p=planWindow(device,count);
  return '<p><strong>'+p.tokens.toLocaleString('en-US')+' patches</strong> across '+p.steps+
    ' time steps, with '+p.perPatch+' samples per step.</p><p>'+p.seconds+' s at '+p.hz+
    ' Hz gives '+p.samples+' samples per input channel. '+
    (p.inputChannels===null?'The input is a grayordinate time series.':p.inputChannels+' input channels.')+
    '</p><p>'+esc(p.geometry)+'</p>';
}

export function renderFoundation(main) {
  main.innerHTML=pageHead('Research · Human EEG','Foundation model validation',
    'Test how much a simple model can recover from other electrodes, then check whether an external benchmark measures the same task.',
    '<a class="btn" href="#research-labs/masked-residual">Neural correction study</a> <a class="btn" href="#research-labs">Research laboratories</a>')+
    '<section class="card"><div class="eyebrow">PhysioNet · Development data · 60 people · 2,692 trials</div>'+
    '<h2>Can nearby electrodes stand in for a missing sensor?</h2>'+
    '<p>Predict the log standard deviation of a half-second EEG segment at C3 or C4. Lower error is better. The percentages show error reduction from the training mean, separate from cue accuracy.</p>'+
    '<label class="field">Two-second window<select id="fm-window"><option value="post">After cue · 0.75 to 2.75 s</option>'+
    '<option value="pre">Before cue · −2.25 to −0.25 s</option></select></label>'+
    '<div id="fm-recovery"></div>'+
    '<details><summary>How we hid the signal</summary><p>We held out people in five folds and fit ridge regression separately for each position. Other electrodes never include the target sensor. Other times use the three remaining segments of that sensor and can include future data. The combined model uses both.</p>'+
    '<p>We rotated test trials within each person without changing the fit. Each person has equal weight. Fold ranges describe variation across folds with overlapping training groups. Two solvers checked every prediction. The 43 test participants were excluded.</p>'+
    '<p>Derived from Schalk G (2009), <a href="https://doi.org/10.13026/C28G6P" rel="noreferrer">PhysioNet EEGMMIDB 1.0.0</a> · ODC-By 1.0.</p></details></section>'+
    cuePanel+
    '<section class="card"><div class="eyebrow">Protocol review · Universal Brain Model</div><h2>Can we compare these results?</h2>'+
    '<p>The released XTiny model card reports 61,000 training hours. The paper describes 113,100 hours for its full corpus. No pretrained model ran here.</p>'+
    '<label class="field">Study and scope<select id="fm-task">'+options(protocols)+'</select></label><div id="fm-comparison"></div></section>'+
    '<section class="card"><h2>Plan an input window</h2><p>Count patches before masking. This checks dimensions only. It does not load data or verify geometry.</p>'+
    '<form id="fm-form" novalidate><div class="grid2"><label class="field">Recording type<select id="fm-device">'+options(devices)+'</select></label>'+
    '<label class="field"><span id="fm-label">Number of electrodes</span><input type="number" min="1" max="100000" step="1" value="10" id="fm-count" required></label></div>'+
    '<button class="btn" type="submit">Calculate patches</button></form><div id="fm-grid" role="status"></div></section>'+
    exposurePanel+
    '<section class="card"><h2>Sources and use</h2><p>Banville et al. studied a shared encoder for five recording types. Keep noncommercial weights in the research environment. Review dataset terms separately.</p>'+
    '<ul>'+Object.entries(references).map(([title,url])=>'<li><a href="'+esc(url)+'" rel="noreferrer">'+esc(title)+'</a></li>').join('')+'</ul></section>';
  const el=id=>$('#fm-'+id,main);
  function update(id,html) {
    const box=el(id);
    box.innerHTML=html;
    box.querySelectorAll('.table-wrap').forEach(w=>{
      w.tabIndex=0;
      w.setAttribute('role','region');
      w.setAttribute('aria-label',w.querySelector('thead').innerText.trim().replace(/\s+/g,' '));
    });
  }
  const refresh=()=>update('recovery',recovery(el('window').value));
  const change=()=>update('comparison',comparison(el('task').value));
  const calculate=()=>{
    const device=el('device').value, field=el('count');
    el('label').textContent='Number of '+devices[device].unit;
    field.setAttribute('aria-invalid',String(!field.validity.valid));
    el('grid').innerHTML=field.validity.valid?showGrid(device,field.valueAsNumber):
      '<p>Enter a whole number from 1 to 100,000.</p>';
  };
  el('window').onchange=refresh;
  el('task').onchange=change;
  el('device').onchange=calculate;
  el('count').oninput=calculate;
  el('form').onsubmit=event=>{
    event.preventDefault();
    calculate();
    if (!el('count').validity.valid) el('count').focus();
  };
  wireCues(main);
  wireExposure(main);
  refresh();
  change();
  calculate();
}
