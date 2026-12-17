import { $, pageHead, metric, table, download, notice, logRun } from '../ui.mjs';
import { store } from '../store.mjs';
import { evidence as e } from '../../../lib/eegmmidb-evidence.mjs';
import { lineChart } from '../charts.mjs';

const pct = value => (100*value).toFixed(1)+'%';
const labels = {spectral:'Three frequency bands', alpha:'Alpha only', quality:'Quality only'};
const conditions = ['Eyes open','Eyes closed'];

export function renderPhysionet(main) {
  const primary = e.models.spectral, total = e.train+e.test;
  main.innerHTML = pageHead('Research / Human EEG', 'Eyes open or closed?',
    'Can four electrodes distinguish two resting conditions in people the model has never seen?')
    + `<p><a href="#research-labs">All laboratories</a> · <a href="#research-labs/brainvision">Plan a separate study</a></p>
    <section class="card">
      <div class="eyebrow">PhysioNet · EEGMMIDB 1.0.0 · Exploratory analysis</div>
      <div class="grid3">${metric('Held-out accuracy',pct(primary.balancedAccuracy),'50% constant baseline')}
        ${metric('95% interval',primary.bootstrap95.map(pct).join(' – '),'Paired participant bootstrap')}
        ${metric('Held-out people',e.test,e.train+' others used for training')}</div>
      <p>The original quality screen retained only ${e.original.train} training and ${e.original.test} test participants. It stopped before fitting. These results come from a follow-up that used a common average reference and a 1–40 Hz filter after reviewing cohort quality.</p>
      <h2>Power across the posterior scalp</h2>
      <div id="mm-chart"></div>
      <label class="field">Frequency range<select id="mm-band"><option value="all">1–30 Hz</option><option value="alpha">Alpha detail · 8 to &lt;13 Hz</option></select></label>
      <p>Mean posterior alpha power on a log scale changed by ${e.alphaChangeDB.toFixed(2)} dB from open to closed. It increased in ${e.alphaIncreased} of ${e.test} test participants.</p>
      <p class="muted small">The plot averages each participant’s median spectral densities across O1, Oz, O2 and Pz. The model uses band power before averaging across people.</p>
    </section>`
    + notice('Everyone completed the open run first. A model can pick up run order, alertness or eye movements. Independent-site validation is pending.', 'warn')
    + `<section class="card"><h2>How often did the model get both runs right?</h2>
      <label class="field">Model<select id="mm-model">${Object.entries(labels).map(([id,name])=>`<option value="${id}">${name} · ${pct(e.models[id].balancedAccuracy)}</option>`).join('')}</select></label>
      <div id="mm-detail" aria-live="polite"></div>
      <p>The three-band model was the planned comparison. All follow-up scores are exploratory. The other two show how much information remains in alpha alone or in the fraction of windows that pass screening.</p>
    </section>
    <section class="card"><h2>Follow the cohort</h2>
      ${table(['Step','Count','Rule'],[
        ['Acquisition',e.files+' recordings','109 people with two baseline runs each'],
        ['Duration',e.shortPairs+' pairs excluded','First 60 seconds at 160 Hz required'],
        ['Signal quality',e.rejectedPairs+' pairs excluded','At least 24 of 30 windows per run'],
        ['Included',total+' pairs',e.windows.toLocaleString('en-US')+' retained two-second windows'],
        ['Participant split',e.train+' train / '+e.test+' test','Both runs always stay together']])}
      <p>Each window must span 1–200 µV on every selected electrode. The fitted model uses one vector per recording and a fixed ridge penalty of 10. A participant contributes one pair to the interval estimate.</p>
      <button class="btn" id="mm-export">Export aggregate evidence</button>
    </section>
    <section class="card"><h2>Reproduce in this browser</h2>
      <p>Choose the 218 original EDF files and SHA256SUMS.txt from the study downloader together. A local worker checks the release, reads the signals, fits the models again and compares their counts and spectra with the Python analysis.</p>
      <p class="small muted">Files stay on this device. This check covers feature extraction and predictions. The confidence intervals and p-value come from Python.</p>
      <label class="field">Verified release files<input id="mm-files" type="file" multiple accept=".edf,.txt"></label>
      <div class="actions"><button id="mm-run" class="btn primary" disabled>Reproduce analysis</button>
        <button class="btn" id="mm-cancel" disabled>Cancel</button><button id="mm-record" class="btn" disabled>Save verification locally</button></div>
      <progress id="mm-progress" aria-label="Participants processed" max="109" value="0"></progress>
      <p id="mm-status" role="status"></p>
      <p class="small">Uses information from <a href="https://doi.org/10.13026/C28G6P">${e.attribution}</a>, made available under the <a href="${e.licenseUrl}">Open Data Commons Attribution License v1.0</a>. Analysis by CERBRO-OS.</p>
      <p class="small">See <a href="https://github.com/alovladi007/CERBRO-OS/blob/${e.protocol}/docs/PHYSIONET-PROTOCOL.md">the frozen protocol</a> and <a href="https://github.com/alovladi007/CERBRO-OS/blob/${e.amendment}/docs/PHYSIONET-AMENDMENT.md">the amendment</a> for the methods and credits.</p>
    </section>`;
  const get = key => $('#mm-'+key,main);
  const model = get('model'), range = get('band');
  range.onchange = () => {
    get('chart').innerHTML = lineChart(e.curves.map((curve,i) => ({
      label:conditions[i], dashed:i === 0,
      points:curve.map((v,k)=>[1+k/2,10*Math.log10(v)]).filter(([f])=>range.value==='all' || (f>=8 && f<13))
    })), {xLabel:'Frequency (Hz)',yLabel:'PSD (dB re 1 µV²/Hz)',title:'Test participant posterior spectra',
      markers:range.value==='all' ? [{x:8,label:'8 Hz'},{x:13,label:'13 Hz'}] : []});
  };
  model.onchange = () => {
    const r = e.models[model.value];
    get('detail').innerHTML = table(['Recorded condition','Predicted open','Predicted closed'],
      r.confusion.map((row,i)=>[conditions[i],...row]),{numeric:[1,2]})
      + `<div class="grid3">${metric('Both correct',r.both)}${metric('One correct',r.one)}${metric('Neither correct',r.neither)}</div>
      <p>Balanced accuracy ${pct(r.balancedAccuracy)} · 95% interval ${r.bootstrap95.map(pct).join(' – ')}.</p>`
      + (model.value==='spectral' ? `<p>Two-sided paired swap p = ${r.pairedP.toPrecision(4)}. The test assumes labels are exchangeable within people under the null. The interval holds the fitted model fixed.</p>` : '');
  };
  range.onchange();
  model.onchange();
  get('export').onclick = () => download('EEGMMIDB-aggregate.json', JSON.stringify(e,null,2));
  const files = get('files'), run = get('run'), cancel = get('cancel'), save = get('record');
  const status = get('status'), progress = get('progress');
  let worker, observer, result;
  function stop(message) {
    observer?.disconnect();
    worker?.terminate();
    worker = null;
    files.disabled = false;
    run.disabled = files.files.length !== 219;
    cancel.disabled = true;
    status.textContent = message;
  }
  files.onchange = () => {
    result = null;
    save.disabled = true;
    progress.value = 0;
    stop(files.files.length === 219 ? 'Ready to verify file contents.' : 'Select exactly 219 release files.');
  };
  cancel.onclick = () => stop('Cancelled. No results saved.');
  run.onclick = () => {
    run.disabled = files.disabled = save.disabled = true;
    cancel.disabled = false;
    progress.value = 0;
    result = null;
    status.textContent = 'Checking release…';
    try {
      worker = new Worker(new URL('../../../lib/eegmmidb-worker.mjs',import.meta.url),{type:'module'});
      observer = new MutationObserver(() => { if (!status.isConnected) stop('Left study.'); });
      observer.observe(main,{childList:true});
      worker.onerror = worker.onmessageerror = () => stop('Worker failed. You can retry.');
      worker.onmessage = ({data}) => {
        if (data.done) {
          progress.value = data.done;
          status.textContent = `${data.done} / 109 participants processed`;
        } else if (data.matched) {
          result = data.report;
          save.disabled = false;
          stop('Reproduced. Cohort counts, spectra and all three models agree with Python.');
        } else stop(data.error || 'Results differ from Python. Verification failed.');
      };
      worker.postMessage(Array.from(files.files));
    } catch { stop('Cannot start local analysis. Use a browser with module workers.'); }
  };
  save.onclick = async () => {
    save.disabled = true;
    const current = result;
    try {
      const record = await logRun('physionet-baseline-verification',
        {indexSha256:e.indexSha256, protocol:e.protocol}, {matched:true, test:e.test},
        {methodVersion:e.schema, projectId:store.project.id, resultData:current});
      if (current === result) status.textContent = record.persistence === 'local'
        ? 'Aggregate verification saved to local project history.' : 'Verification could not be saved durably.';
    } catch { if (current === result) status.textContent = 'Unable to record verification.'; }
  };
}
