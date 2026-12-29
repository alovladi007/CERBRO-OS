import { pageHead, download, logRun } from '../ui.mjs';
import { evaluateTwin } from '../../../lib/device-twin.mjs';

export function render(main) {
  main.innerHTML = pageHead('Engineering', 'Device twin calibration', 'Fit one channel from synchronized bench measurements and check peak error on a separate session.',
    '<a class="btn" href="#device-qualification">Qualify equipment across sessions</a>') +
    '<form><label>Bench input JSON (editable synthetic example)<textarea rows="15" required></textarea></label><p>Pairs contain reference input and measured output in the stated unit. Use distinct measured sessions for a bench evaluation.</p><button class="btn" type="submit">Evaluate channel</button></form><pre role="status"></pre><button class="btn" data-export hidden>Export evidence</button>';
  const field = main.querySelector('textarea'), output = main.querySelector('pre'), save = main.querySelector('[data-export]');
  field.value = JSON.stringify({"device":"Synthetic bench","firmware":"1.0","channel":"A","unit":"µV","tolerance":0.1,"calibration":{"session":"bench-1","pairs":[[-2,-3],[0,1],[2,5]]},"validation":{"session":"bench-2","pairs":[[-1,-1],[0,1],[1,3.05]]}}, null, 2);
  let evidence;
  field.oninput = () => { evidence = null; save.hidden = true; output.textContent = ''; };
  main.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    try {
      const input = JSON.parse(field.value), result = evaluateTwin(input);
      evidence = { schema: 'cerebro-channel-evidence-v1', input, result };
      output.textContent = JSON.stringify(result, null, 2); save.hidden = false;
      await logRun('device-twin-calibration',input,{gain:result.gain,offset:result.offset,rms:result.rms,peak:result.peak,passed:result.passed},{fingerprintOnly:true,methodVersion:result.method,resultData:result});
    } catch (error) { evidence = null; save.hidden = true; output.textContent = error.message; }
  };
  save.onclick = () => { if (evidence) download('channel-evidence.json', JSON.stringify(evidence, null, 2)); };
}
