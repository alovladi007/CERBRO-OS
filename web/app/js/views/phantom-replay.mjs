import { pageHead, download, logRun } from '../ui.mjs';
import {store} from '../store.mjs';
import { reference, walkingHash, replayWalking, evidenceFor, compareEvidence } from '../../../lib/phantom-replay.mjs';

export function render(main) {
  main.innerHTML = pageHead('Engineering','Head-phantom replay','Evaluate the frozen Brain-condition fit on the Walking recording, using limits derived from the Eyes condition.',
    '<a class="btn" href="#phantom-shift">Compare offsets and controlled faults</a>') +
    '<p>Open Walking.npz from the extracted Cerebro-Phantom-Replay package. The file is processed on this device.</p><input aria-label="Walking recording" type="file" accept=".npz"><button data-export disabled>Export replay report</button><label>Check a reviewer report against this recording <input data-report type="file" accept=".json" disabled></label><p data-review role="status"></p><p data-run role="status"></p><section></section>';
  const picker = main.querySelector('input'), status = main.querySelector('[data-run]'), results = main.querySelector('section:last-child');
  const save = main.querySelector('[data-export]'), report = main.querySelector('[data-report]'), review = main.querySelector('[data-review]');
  let generation = 0, saved, reviewGeneration = 0;
  save.onclick = () => { if (saved) download('phantom-replay-report.json', JSON.stringify(saved,null,2)); };
  report.onchange = async () => {
    const selected = report.files[0], ticket = ++reviewGeneration, projectId=store.project.id;
    report.value = ''; review.textContent = '';
    if (!selected || !saved) return;
    try {
      if (selected.size > 65536) throw Error('Report exceeds 64 KiB.');
      const candidate = JSON.parse(await selected.text());
      if (ticket !== reviewGeneration) return;
      const actual = saved;
      compareEvidence(candidate,actual);
      review.textContent = 'Verified against the selected recording and frozen revision.';
      await logRun('phantom-replay-verification',candidate,{reproduced:true,revision:actual.revision,recordingSHA256:actual.recordingSHA256},
        {fingerprintOnly:true,methodVersion:actual.revision,resultData:actual,projectId});
    } catch (e) { if (ticket === reviewGeneration) review.textContent = e.message; }
  };
  picker.onchange = async () => {
    const current = ++generation, file = picker.files[0], projectId=store.project.id;
    reviewGeneration++; saved = null; save.disabled = report.disabled = true; report.value = ''; review.textContent = '';
    results.replaceChildren(); status.textContent = '';
    if (!file) return;
    try {
      if (file.size > 3000000) throw Error('Select Walking.npz from the extracted replay package.');
      status.textContent = 'Verifying recording and replaying 30 seconds…';
      const run = await replayWalking(await file.arrayBuffer());
      if (current !== generation) return;
      status.textContent = (run.reproduced ? 'Reference results reproduced. ' : 'Results differ from reference. ') +
        'Frozen model ' + reference.revision + '. Limits describe cross-condition model error.';
      saved = evidenceFor(run);
      save.disabled = report.disabled = false;
      for (const c of run.channels) {
        const label = document.createElement('p'), plot = document.createElement('canvas');
        label.textContent = c.name + ' · ' + c.failed + ' / ' + reference.samples + ' samples over limit · peak ' + c.peak.toFixed(2) + ' µV · limit ' + c.limit.toFixed(2) + ' µV. Blue predicted, orange measured; 0–30 s.';
        plot.width = 800; plot.height = 120; plot.style.maxWidth='100%'; plot.setAttribute('aria-label',label.textContent);
        const ctx=plot.getContext('2d');
        const lo=Math.min(...c.measured,...c.predicted), hi=Math.max(...c.measured,...c.predicted);
        for (const [series,color] of [[c.predicted,'#3687db'],[c.measured,'#d37820']]) {
          ctx.strokeStyle=color; ctx.beginPath();
          for(let i=0;i<series.length;i++) {
            const x=(plot.width-1)*i/(series.length-1), y=116-112*(series[i]-lo)/(hi-lo || 1);
            if(i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
          }
          ctx.stroke();
        }
        results.append(label,plot);
      }
      // replayWalking verifies the exact frozen recording digest before computation.
      await logRun('phantom-replay',{recordingSHA256:walkingHash,revision:reference.revision},{reproduced:run.reproduced,channels:run.channels.map(c=>({name:c.name,failed:c.failed,peak:c.peak,limit:c.limit}))},{methodVersion:reference.revision,projectId});
    } catch(e) { if(current===generation) status.textContent=e.message; }
  };
}
