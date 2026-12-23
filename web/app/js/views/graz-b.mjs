import { $, download, metric, notice, pageHead, table } from '../ui.mjs';
import { calibration as study, matched } from '../../../lib/graz-b-evidence.mjs';
import { plans, days, bands, calibrationCSV, checkCalibration, checkMatched, classMix, matchesReport } from '../../../lib/graz-b.mjs';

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
  try { checkCalibration(study); checkMatched(matched,study); }
  catch { main.innerHTML=notice('Calibration counts disagree. Results and export are disabled.','warn'); return; }
  const p=study.results.post.full.both.all;
  main.innerHTML=pageHead('Research laboratories · Graz 2b','EEG calibration across days',
    'Does a practice session with visual feedback help a model recognize left and right hand cues on later days?',
    '<a class="btn" href="#research-labs">Laboratories</a><button class="btn" id="gb-csv">Export CSV</button><button class="btn primary" id="gb-json">Export study</button>')+
    `<section class="card"><div class="eyebrow">Personal models · 9 participants · 45 sessions</div>
    <h2>Compare training plans</h2>
    <p>Each model learns from one person. Screening uses sessions 1 and 2. Add the first 20, 40 or 80 retained trials per person from session 3, use the full session, or train on it alone. Sessions 4 and 5 stay reserved for testing.</p>
    <div class="actions"><label class="field">Training plan<select id="gb-plan">${options(plans)}</select></label>
    <label class="field">Test data<select id="gb-view">${options(days)}</select></label>
    <label class="field">EEG window<select id="gb-window"><option value="post">After cue</option><option value="pre">Before cue</option></select></label>
    <label class="field">Frequency<select id="gb-band">${options(bands)}</select></label>
    <button class="btn small" id="gb-reset">Reset comparison</button></div>
    <div id="gb-head" aria-live="polite"></div><div id="gb-plot"></div>
    <p>Bars run from 0 to 100% balanced accuracy in the selected window. The midpoint marks 50%. Each score averages left and right recall within each person, then averages people equally.</p>
    <details><summary>Exact scores and intervals</summary><div id="gb-table"></div>
    <p>The 95% intervals resample participants. Each row keeps both cue classes together.</p></details>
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
    <section class="card" id="gb-matched">
    <div class="eyebrow">Follow-up · Same nine people · 250 training draws</div>
    <h2>Does the training session matter at equal size?</h2>
    <p>Start with 40 balanced screening trials per person. Add 40 more from screening or from session 3. Both larger plans share the first 40 examples and have 40 cues for each hand. Compare them on the same 2,241 held-out trials.</p>
    <div class="actions">
      <label class="field">Question<select id="gb-contrast"><option value="session">Feedback versus screening · 80 each</option><option value="size">Screening · 80 versus 40</option></select></label>
      <label class="field">Follow-up window<select id="gb-period"><option value="post">After cue</option><option value="pre">Before cue</option></select></label>
      <button class="btn small" id="gb-matched-export">Export follow-up</button>
    </div>
    <div id="gb-comparison" aria-live="polite"></div>
    <p>The first interval resamples people. The second shows the spread from choosing different training trials for the same people. Repeated predictions add no new participants. Session order and recording settings could still explain the difference.</p>
    </section>
    <section class="card" id="gb-source"><div class="eyebrow">Source and checks</div><h2>From recordings to trials</h2>
    ${metrics(metric('EEG channel samples',num(study.totals.samples),'Three channels, 250 Hz'),
      metric('Retained trials','5,267','6,520 recorded'),metric('Model fits','432','Two numerical solvers'))}
    ${table(['Session','Recorded','Flagged','Retained','EEG samples'],study.screening.map((s,i)=>[
      (i+1)+' · '+(i<2?'Screening':i===2?'Feedback training':'Evaluation'),num(s.trials),num(s.flagged),num(s.retained),num(s.samples)]),numeric)}
    <p>Each EEG window covers two seconds, either 0–2 or 4–6 seconds after trial start. The cue appears at 3 seconds. Eye channels were excluded. Feedback, training volume and recording conditions changed together.</p>
    <p>The task measures recognition of the instructed side. It cannot establish intentional device control. Band and session comparisons are exploratory.</p>
    <details><summary>Verify a local analysis</summary>
    <p>Choose the JSON from the calibration script. All fields are checked locally with numerical tolerance 10⁻¹². No recording or report is uploaded.</p>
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
    const view=get('view').value, key=get('plan').value, band=get('band').value, w=get('window').value;
    const rows=study.results[w][band][view], a=rows[key];
    const control=study.results[w==='post'?'pre':'post'][band][view][key];
    const n=a.cells.flat().reduce((x,y)=>x+y,0);
    const meaning=key==='screen'?'Screening is the reference. Choose a second plan to compare.':
      a.paired95[0]<=0 && a.paired95[1]>=0?'The interval includes zero. The direction remains uncertain.':
      'The interval excludes zero for this comparison. Secondary comparisons are exploratory.';
    get('head').innerHTML=metrics(metric('Screening',pct(100*rows.screen.score),'Reference score'),
      metric('Selected plan',pct(100*a.score),num(study.training[key])+' training trials'),
      metric('Paired change',diff(a.change),num(n)+' test trials'),
      metric(w==='post'?'Before cue':'After cue',pct(100*control.score),'Same plan and band'))+
      `<p><strong>Paired 95% interval · ${range(a.paired95)}</strong> &nbsp; ${meaning}</p>`;
    get('plot').innerHTML=chart(Object.keys(plans).map(k=>100*rows[k].score),key);
    get('table').innerHTML=table(['Training','Trials','Score','95% interval','Change'],Object.keys(plans).map(k=>
      [plans[k],num(study.training[k]),pct(100*rows[k].score),rows[k].ci.map(x=>pct(100*x)).join(' to '),diff(rows[k].change)]),numeric);
  }
  get('window').onchange=get('band').onchange=get('view').onchange=get('plan').onchange=update;
  get('mix').oninput=mix;
  get('reset').onclick=()=>{
    get('view').value='both'; get('window').value='post'; get('band').value='full'; get('plan').value='all'; get('mix').value='50'; update(); mix();
  };
  get('csv').onclick=()=>download('Graz-2b-comparisons.csv',calibrationCSV(study),'text/csv');
  get('json').onclick=()=>download('Graz-2b-study.json',JSON.stringify(study,null,2));
  get('file').onchange=async()=>{
    const file=get('file').files[0];
    let message='Choose a valid JSON file under 256 KiB.';
    try {
      if(file && file.size<262144) message=matchesReport(study,JSON.parse(await file.text()))?
        'Published estimates match.':'The file differs from the published estimates.';
    } catch { /* Do not display imported text. */ }
    if(get('file')?.files[0]===file) get('status').textContent=message;
  };
  function followup() {
    const mode=get('contrast').value, row=matched.results[get('period').value], a=row[mode];
    const session=mode==='session', scores=row.scores;
    get('comparison').innerHTML=metrics(
      metric(session?'80 screening':'40 screening',pct(100*(session?scores.extraScreen:scores.base))),
      metric(session?'40 + 40 feedback':'80 screening',pct(100*(session?scores.extraFeedback:scores.extraScreen))),
      metric('Paired change',diff(a.change),a.improved+' of 9 improved'),
      metric('Positive draws',a.positiveDraws+' / 250','Group mean above reference'))+
      table(['Variation','95% range'],[['Participants',range(a.participant95)],['Training examples',range(a.sampling95)]],numeric);
  }
  get('contrast').onchange=get('period').onchange=followup;
  get('matched-export').onclick=()=>download('Graz-2b-matched.json',JSON.stringify(matched,null,2));
  followup();
  get('reset').onclick();
}
