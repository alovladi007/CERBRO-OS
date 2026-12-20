import { $, download, metric, notice, pageHead, table } from '../ui.mjs';
import { calibration as study } from '../../../lib/graz-b-evidence.mjs';
import { plans, comparisons, calibrationCSV, checkCalibration, classMix, matchesReport } from '../../../lib/graz-b.mjs';

const num=n=>n.toLocaleString('en-US');
const pct=x=>x.toFixed(2)+'%';
const diff=x=>(x>0?'+':'')+(100*x).toFixed(2)+' pp';
const range=v=>v.map(diff).join(' to ');
const metrics=(...items)=>'<div class="metrics">'+items.join('')+'</div>';
const numeric={numeric:[1,2,3,4,5]};
const options=labels=>Object.entries(labels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');

function chart(values,chosen) {
  return Object.entries(plans).map(([key,label],i)=>{
    const value=values[i], selected=key===chosen;
    return `<div class="gb-row"><span>${selected?'<strong>'+label+'</strong>':label}</span>
      <svg viewBox="0 0 400 22" aria-hidden="true" preserveAspectRatio="none">
      <path d="M0 11H400" stroke="currentColor" opacity=".15" stroke-width="2"/>
      <path d="M200 0V22" stroke="currentColor" stroke-dasharray="3 2"/>
      <path d="M0 11H${value*4}" stroke="var(--accent)" opacity="${selected?1:.55}" stroke-width="${selected?10:6}"/>
      </svg><strong>${pct(value)}</strong></div>`;
  }).join('');
}

export function renderCalibration(main) {
  try { checkCalibration(study); }
  catch { main.innerHTML=notice('Calibration counts disagree. Results and export are disabled.','warn'); return; }
  const p=study.primary;
  main.innerHTML=pageHead('Research laboratories · Graz 2b','EEG calibration across days',
    'Does a practice session with visual feedback help a model recognize left and right hand cues on later days?',
    '<a class="btn" href="#research-labs">Laboratories</a><button class="btn" id="gb-csv">Export CSV</button><button class="btn primary" id="gb-json">Export summary</button>')+
    `<section class="card"><div class="eyebrow">Personal models · 9 participants · 45 sessions</div>
    <h2>Compare training plans</h2>
    <p>Each model learns from one person. Screening uses sessions 1 and 2. Add the first 20, 40 or 80 retained trials per person from session 3, use the full session, or train on it alone. Sessions 4 and 5 stay reserved for testing.</p>
    <div class="actions"><label class="field">Training plan<select id="gb-plan">${options(plans)}</select></label>
    <label class="field">Test data and frequency<select id="gb-view">${options(comparisons)}</select></label>
    <button class="btn small" id="gb-reset">Reset comparison</button></div>
    <div id="gb-head" aria-live="polite"></div><div id="gb-plot"></div>
    <p>Bars run from 0 to 100% balanced accuracy after the cue. The midpoint marks 50%. Each score averages left and right recall within each person, then averages people equally.</p>
    <details><summary>Training counts and pre-cue controls</summary><div id="gb-table"></div>
    <p>A dash means this secondary control is omitted from the summary. The full Python analysis computes all settings.</p></details>
    </section>
    <section class="card" id="gb-primary"><div class="eyebrow">Fixed primary comparison · Both test sessions · All bands</div>
    <h2>What changed after adding session 3?</h2>
    ${metrics(metric('Paired change',diff(p.change),'All feedback versus screening'),metric('Improved','7 of 9','Two declined'),
      metric('Test trials','2,241','Same cues for both models'))}
    <p><strong>Paired 95% interval · ${range(p.paired95)}</strong> from 20,000 resamples of nine people. The interval includes zero. The direction remains uncertain. Omitting one person at a time gives changes from ${range(p.omitOne)}.</p>
    ${table(['Cue','Both correct','Gained','Lost','Both wrong'],p.cells.map((row,i)=>[i?'Right':'Left',...row]),numeric)}
    <p>A gain fixes a screening error. A loss turns a correct answer into an error. The models gained 60 net correct left cues and lost 16 net correct right cues.</p>
    <label class="field">Share of left cues <output id="gb-share" for="gb-mix">50%</output>
      <input type="range" id="gb-mix" min="0" max="100" step="1" value="50"></label>
    <div id="gb-effect" aria-live="polite"></div>
    <p>The slider reweights pooled recalls while holding them fixed. It cannot predict how a different cue sequence would change behavior. The participant average stays fixed.</p>
    </section>
    <section class="card" id="gb-source"><div class="eyebrow">Source and checks</div><h2>From recordings to trials</h2>
    ${metrics(metric('EEG channel samples',num(study.totals.samples),'Three channels, 250 Hz'),
      metric('Retained trials','5,267','6,520 recorded'),metric('Model fits','432','Two numerical solvers'))}
    ${table(['Session','Recorded','Flagged','Retained','EEG samples'],study.screening.map((s,i)=>[
      (i+1)+' · '+(i<2?'Screening':i===2?'Feedback training':'Evaluation'),num(s.trials),num(s.flagged),num(s.retained),num(s.samples)]),numeric)}
    <p>Each EEG window covers two seconds, either 0–2 or 4–6 seconds after trial start. The cue appears at 3 seconds. Eye channels were excluded. Feedback, training volume and recording conditions changed together.</p>
    <p>The task measures recognition of the instructed side. It cannot establish intentional device control. Band and session comparisons are exploratory.</p>
    <details><summary>Verify a local analysis</summary>
    <p>Choose the summary or the full JSON from the calibration script. This checks published fields locally, allowing for the displayed rounding. No recording or report is uploaded.</p>
    <label class="field">Study JSON<input type="file" id="gb-file" accept=".json,application/json"></label><p id="gb-status" role="status"></p></details>
    <p class="small muted">Leeb et al. · Graz University of Technology ·
      <a href="https://www.bbci.de/competition/iv/desc_2b.pdf" target="_blank" rel="noopener noreferrer">BCI Competition IV 2b</a> ·
      <a href="${study.source}" target="_blank" rel="noopener noreferrer">BNCI 004-2014</a> ·
      <a href="${study.licenseUrl}" target="_blank" rel="noopener noreferrer">CC BY-ND 4.0</a></p></section>`;
  const get=key=>$('#gb-'+key,main);
  function mix() {
    const share=Number(get('mix').value);
    const {shifts,change}=classMix(p.cells,share/100);
    get('share').textContent=share+'%';
    get('effect').innerHTML=metrics(metric('Left recall change',diff(shifts[0])),metric('Right recall change',diff(shifts[1])),
      metric('Weighted change',diff(change),share+'% left · '+(100-share)+'% right'));
  }
  function update() {
    const view=get('view').value,key=get('plan').value;
    const post=study.scores.post[view],pre=study.scores.pre[view],i=study.plans.indexOf(key);
    const n=view==='four'?1125:view==='five'?1116:2241;
    get('head').innerHTML=metrics(metric('Screening',pct(post[0]),'Reference score'),
      metric('Selected plan',pct(post[i]),num(study.training[key])+' training trials'),
      metric('Approximate change',diff((post[i]-post[0])/100),'From rounded scores'),
      metric('Test trials',num(n),'Nine people'))+
      `<p>Adding all of session 3 versus screening · paired 95% interval for this view <strong>${range(study.intervals.post[view])}</strong>.</p>`;
    get('plot').innerHTML=chart(post,key);
    get('table').innerHTML=table(['Training','Trials','After cue','Before cue'],study.plans.map((k,j)=>
      [plans[k],num(study.training[k]),pct(post[j]),pre[j]===null?'—':pct(pre[j])]),numeric);
  }
  get('view').onchange=get('plan').onchange=update;
  get('mix').oninput=mix;
  get('reset').onclick=()=>{
    get('view').value='full'; get('plan').value='all'; get('mix').value='50'; update(); mix();
  };
  get('csv').onclick=()=>download('Graz-2b-comparisons.csv',calibrationCSV(study),'text/csv');
  get('json').onclick=()=>download('Graz-2b-summary.json',JSON.stringify(study,null,2));
  get('file').onchange=async()=>{
    const file=get('file').files[0];
    let message='Choose a valid JSON file under 256 KiB.';
    try {
      if(file && file.size<262144) message=matchesReport(study,JSON.parse(await file.text()))?
        'Published estimates match.':'The file differs from the published estimates.';
    } catch { /* Do not display imported text. */ }
    if(get('file')?.files[0]===file) get('status').textContent=message;
  };
  get('reset').onclick();
}
