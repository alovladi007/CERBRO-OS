import { $, esc, table, download, logRun, notice, pageHead } from '../ui.mjs';
import { lineChart } from '../charts.mjs';
import { report, reportSha256 } from '../../../lib/mouse-model.mjs';
import { holdout } from '../../../lib/mouse-holdout.mjs';
import { replay } from '../../../lib/mouse-forecast.mjs';

const { development: dev, external: ext, exploratoryPooled: pooled } = report;
function scores(sets) {
  return table(['Evaluation','Ahead','Model error','Last value error','Error reduction','Groups improved'],
    sets.flatMap(([label,rows,n]) => rows.map(r=>[
      esc(label), r.leadMs+' ms', r.nrmse.toFixed(4), r.persistenceNrmse.toFixed(4),
      r.reductionPct.toFixed(1)+'%', r.betterGroups+' / '+n
    ])), {numeric:[1,2,3,4,5]});
}
function source(study) {
  const doi = '10.48324/dandi.'+study.accession+'/'+study.version;
  return '<a href="https://doi.org/'+esc(doi)+'" target="_blank" rel="noopener noreferrer">DANDI '+
    esc(study.accession)+'</a> · '+study.files+' files · '+study.sweeps+' sweeps · '+study.reportedIds+' subject IDs';
}
export function renderMouse(main) {
  if (reportSha256 !== holdout.modelSha256) throw Error('Model and study versions differ. Refresh the application.');
  main.innerHTML = pageHead('Neural Signal Reliability Lab','Mouse waveform forecasting',
    'How well does a 4 ms voltage history predict the next 0.5 or 2 ms?')
    + '<p><a href="#research-labs">All laboratories</a></p>'
    + notice('Research benchmark for mouse current-clamp recordings only. The original model performed worse than holding the last value in a separate cortical study.','warn')
    + `<section class="card" id="mouse-benchmark">
      <div class="eyebrow">Measured data · CC0 · 3 studies</div>
      <h2>Can the model transfer between studies?</h2>
      <p>The first model learned from the ventral pallidum study. The cortical study stayed separate until evaluation. The later pooled model used both studies. We then tested both frozen models on a third study.</p>
      ${scores([['Original · held-out groups',dev.results,dev.groups],['Original · separate study',ext.results,ext.groups],['Pooled · held-out groups',pooled.results,dev.groups+ext.groups]])}
      <p class="small muted">Lower normalized root mean square error is better. Negative reductions mean the model did worse. We held out 21 subject IDs in the first study and five recording dates in the second. The 11 cortical recordings came from five mice. Dates are a proxy for animal identity.</p>
      <section id="frozen-study">
        <h3>Third study · 21 new mouse IDs</h3>
        <p><a href="https://doi.org/${esc(holdout.doi)}" target="_blank" rel="noopener noreferrer">DANDI 001261</a> · ${holdout.sweeps.toLocaleString('en-US')} unique sweeps · ${holdout.windows.toLocaleString('en-US')} overlapping windows</p>
        ${scores([['Original · frozen',holdout.results.original,holdout.subjects],['Pooled · frozen',holdout.results.pooled,holdout.subjects]])}
        <p class="small muted">Both models beat the last value here. The original model had lower error at both horizons. This study shares investigators with the training study, so independent-lab replication remains open.</p>
        <details><summary>Exclusions and paired 95% intervals</summary>
          <p>Excluded 58 macaque files and 13 files from six overlapping mouse IDs. Of 81 eligible files, one repeated 15 sweeps from the same mouse. Each unique sweep counted once. The intervals below use 10,000 paired resamples of mouse IDs.</p>
          ${Object.entries(holdout.results).map(([name,rows])=>'<p>'+esc(name)+' · '+rows.map(r=>r.leadMs+' ms ('+r.pairedBootstrap95Pct.map(v=>v.toFixed(2)+'%').join(' to ')+')').join(' · ')+'</p>').join('')}
        </details>
      </section>
      <details><summary>Study breakdown, uncertainty and calibration</summary>
        <p>${source(dev)}</p><p>${source(ext)}</p>
        <p>For the original model, the paired 95% bootstrap intervals for error reduction on the separate study were ${ext.results.map(r=>r.pairedBootstrap95Pct.map(x=>x.toFixed(1)+'%').join(' to ')+' at '+r.leadMs+' ms').join(' and ')}. Resampling used five recording dates. These intervals are imprecise.</p>
        <p>Exploratory comparisons below show the pooled model by study, followed by a separate model fitted to the first half of each sweep and scored only on the second half. Calibration performed worse than the last value.</p>
        ${scores([['Pooled · 001544',pooled.byStudy['001544'],dev.groups],['Pooled · 000292',pooled.byStudy['000292'],ext.groups],['Calibration · 001544',dev.exploratoryCalibration.results,dev.groups],['Calibration · 000292',ext.exploratoryCalibration.results,ext.groups]])}
        <p>We normalized each sweep’s squared error by its variance because voltage scaling metadata varied. No physical voltage or clinical interpretation is supported.</p>
      </details>
      <div class="actions"><button class="btn" id="mouse-download">Export model and evidence</button></div>
    </section>
    <section class="card"><div class="eyebrow">Synthetic replay</div>
      <h2>Try the learned coefficients</h2><p>This local example uses a generated waveform. The replay scores are separate from the measured results above.</p>
      <div class="grid3">
        <label class="field">Model<select id="mouse-variant"><option value="original">Original</option><option value="pooled">Pooled</option></select></label>
        <label class="field">Forecast horizon<select id="mouse-lead"><option value="5">0.5 ms</option><option value="20">2 ms</option></select></label>
        <label class="field">Waveform<select id="mouse-shape"><option value="pulse">Pulse</option><option value="oscillation">Oscillation</option></select></label>
      </div>
      <button class="btn primary" id="mouse-run">Run waveform replay</button>
      <p id="mouse-status" role="status"></p><div id="mouse-output"></div>
    </section>`;
  const run = $('#mouse-run',main), status = $('#mouse-status',main), out = $('#mouse-output',main);
  const controls = [...main.querySelectorAll('select')];
  for (const el of controls) el.onchange = () => { out.replaceChildren(); status.textContent = ''; };
  $('#mouse-download',main).onclick = () => download('cerbro-mouse-forecast.json', JSON.stringify({
    reportSha256, report, holdout, scope:'CC0 mouse current-clamp research only. Pooled fit is exploratory.',
    sources:[dev,ext].map(s=>'https://doi.org/10.48324/dandi.'+s.accession+'/'+s.version).concat('https://doi.org/'+holdout.doi)
  }, null, 2));
  run.onclick = async () => {
    run.disabled = true;
    controls.forEach(el=>{ el.disabled = true; });
    try {
      const [variant, lead, shape] = controls.map(el=>el.value);
      const result = replay(variant,Number(lead),shape);
      const record = await logRun('mouse-forecast-replay',{variant,leadBins:Number(lead),shape,classification:'synthetic',reportSha256},
        {rmse:result.rmse,persistenceRmse:result.persistenceRmse},{methodVersion:report.method,resultData:result});
      out.innerHTML = lineChart([['Generated','actual'],['Forecast','predicted'],['Last value','persistence']].map(([label,key])=>
        ({label,points:result.points.map(p=>[p.ms,p[key]])})),{title:'Synthetic waveform replay',xLabel:'Time (ms)',yLabel:'Arbitrary units'});
      status.textContent = 'Synthetic RMSE · model '+result.rmse.toFixed(4)+' · last value '+result.persistenceRmse.toFixed(4)+
        (record.persistence==='local'?' · Run saved locally.':' · Run could not be saved locally.');
    } catch(e) { status.textContent = e.message; }
    finally { run.disabled = false; controls.forEach(el=>{el.disabled = false;}); }
  };
}
