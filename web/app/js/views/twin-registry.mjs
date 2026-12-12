import { pageHead, download, logRun } from '../ui.mjs';
import {store} from '../store.mjs';
import { registerTwin, qualify } from '../../../lib/twin-revision.mjs';

const prefix = 'cerebro-twin-v1:';
export function render(main) {
  main.innerHTML = pageHead('Engineering','Device twin registry','Save a calibrated revision on this browser and replay a fresh bench measurement against its frozen limits.') +
    '<label>Calibration records (synthetic example)<textarea data-cal rows="6"></textarea></label><button data-register>Register revision</button><label>Stored revision<select></select></label><label>Qualification session (time ms, reference, measured)<textarea data-run rows="6"></textarea></label><button data-evaluate>Replay against revision</button><button data-export disabled>Export qualification</button><label>Verify qualification file<input type="file" accept=".json"></label><pre role="status"></pre><section data-results></section>';
  const get = s => main.querySelector(s), select = get('select'), status = get('pre');
  const cal = get('[data-cal]'), run = get('[data-run]'), save = get('[data-export]'), results = get('[data-results]');
  cal.value = JSON.stringify([{"device":"Synthetic bench 01","firmware":"1.0","channel":"L","unit":"uV","calibration":{"session":"A","pairs":[[-2,-4],[0,0],[2,4]]},"validation":{"session":"B","pairs":[[-1,-2],[0,0],[1,2]]},"tolerance":0.1},{"device":"Synthetic bench 01","firmware":"1.0","channel":"R","unit":"uV","calibration":{"session":"A","pairs":[[-2,-6],[0,0],[2,6]]},"validation":{"session":"B","pairs":[[-1,-3],[0,0],[1,3]]},"tolerance":0.1}], null, 2);
  run.value = JSON.stringify({"device":"Synthetic bench 01","firmware":"1.0","session":"C","channels":[{"name":"L","unit":"uV","rows":[[0,-1,-2],[5,0,0],[10,1,2]]},{"name":"R","unit":"uV","rows":[[0,-1,-3],[5,0,0],[10,1,2]]}]}, null, 2);
  let evidence, sequence = 0;
  function reset() { sequence++; evidence = null; save.disabled = true; results.replaceChildren(); status.textContent = ''; }
  function refresh() {
    select.replaceChildren();
    for (const key of Object.keys(localStorage).filter(k => k.startsWith(prefix)).sort()) {
      const channels = JSON.parse(localStorage.getItem(key));
      select.add(new Option(channels[0].device + ' / ' + channels[0].firmware + ' / ' + key.slice(prefix.length, prefix.length+12), key));
    }
  }
  function action(selector, event, work) {
    get(selector).addEventListener(event, async () => {
      reset(); const ticket = sequence;
      try { await work(() => ticket === sequence); }
      catch (error) { if (ticket === sequence) status.textContent = error.message; }
    });
  }
  for (const field of [cal,run,select]) field.oninput = reset;
  try { refresh(); } catch (e) { status.textContent = e.message; }
  action('[data-register]','click',async active => {
    const projectId=store.project.id, twin = await registerTwin(JSON.parse(cal.value));
    if (!active()) return;
    const key = prefix + twin.revision;
    localStorage.setItem(key, JSON.stringify(twin.channels));
    await logRun('twin-registration',twin.channels,{revision:twin.revision,channels:twin.fits.length},{fingerprintOnly:true,resultData:twin.fits,methodVersion:'affine-multichannel-v1',projectId});
    if (active()) { refresh(); select.value = key; status.textContent = 'Registered ' + twin.revision; }
  });
  function show(twin, session, result) {
    evidence = {schema:'cerebro-twin-qualification-v1', channels:twin.channels, session, result};
    save.disabled = false;
    status.textContent = result.passed ? 'Within limits' : 'Outside limits';
    for (const trace of result.traces) {
      const detail = document.createElement('details'), title = document.createElement('summary'), body = document.createElement('pre');
      title.textContent = trace.channel + ' — ' + trace.failures + ' failed samples, peak residual ' + trace.peak + ' ' + trace.unit;
      const plot = document.createElement('canvas'); plot.width = 720; plot.height = 180;
      plot.style.maxWidth = '100%'; plot.setAttribute('aria-label','Predicted (blue) and measured (orange) signals against time');
      const legend = document.createElement('p'); legend.textContent = 'Blue: predicted · Orange: measured · Time in ms. First 100 failures listed below.';
      const ctx = plot.getContext('2d'), points = trace.points;
      let low = Infinity, high = -Infinity;
      for (const p of points) { low = Math.min(low,p.predicted,p.measured); high = Math.max(high,p.predicted,p.measured); }
      const start = points[0].ms, span = points.at(-1).ms-start || 1;
      for (const [key,color] of [['predicted','#3687db'],['measured','#d37820']]) {
        ctx.beginPath(); ctx.strokeStyle = color;
        points.forEach((p,i) => {
          const x = 3 + 714*(p.ms-start)/span, y = 175 - 170*(p[key]-low)/(high-low || 1);
          if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
        });
        ctx.stroke();
      }
      detail.append(title, legend, plot, body); results.append(detail);
      detail.ontoggle = () => { body.textContent = detail.open ? JSON.stringify(trace.points.filter(p => p.failed).slice(0,100),null,2) : ''; };
    }
  }
  action('[data-evaluate]','click',async active => {
    const key = select.value, projectId=store.project.id;
    if (!key) throw Error('Register a revision first.');
    const twin = await registerTwin(JSON.parse(localStorage.getItem(key)));
    if (prefix+twin.revision !== key) throw Error('Stored revision fingerprint differs.');
    const session = JSON.parse(run.value), result = qualify(twin,session);
    if (active()) {
      show(twin,session,result);
      await logRun('twin-qualification',{revision:twin.revision,session},{passed:result.passed,traces:result.traces.map(t=>({channel:t.channel,failures:t.failures,peak:t.peak}))},{fingerprintOnly:true,methodVersion:'frozen-multichannel-v1',resultData:result,projectId});
    }
  });
  action('input[type=file]','change',async active => {
    const input = get('input[type=file]'), file = input.files[0], projectId=store.project.id; if (!file) return;
    const text = await file.text();
    input.value = ''; // re-selecting the same (possibly edited) file must verify it again
    const saved = JSON.parse(text);
    if (saved.schema !== 'cerebro-twin-qualification-v1') throw Error('Unsupported qualification file.');
    const twin = await registerTwin(saved.channels), result = qualify(twin,saved.session);
    if (JSON.stringify(result) !== JSON.stringify(saved.result)) throw Error('Qualification result differs from replay.');
    if (active()) {
      show(twin,saved.session,result); status.textContent += ' — reproduced from file';
      await logRun('twin-qualification-verification',saved,{revision:twin.revision,passed:result.passed,reproduced:true},
        {fingerprintOnly:true,methodVersion:'frozen-multichannel-v1',resultData:result,projectId});
    }
  });
  save.onclick = () => { if (evidence) download('twin-qualification.json', JSON.stringify(evidence)); };
}
