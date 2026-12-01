import { pageHead } from '../ui.mjs';
import { reference, replayWalking } from '../../../lib/phantom-replay.mjs';

export function render(main) {
  main.innerHTML = pageHead('Engineering','Head-phantom replay','Evaluate the frozen Brain-condition fit on the Walking recording, using limits derived from the Eyes condition.') +
    '<p>Open Walking.npz from the extracted Cerebro-Phantom-Replay package. The file is processed on this device.</p><input aria-label="Walking recording" type="file" accept=".npz"><p role="status"></p><section></section>';
  const picker = main.querySelector('input'), status = main.querySelector('[role=status]'), results = main.querySelector('section:last-child');
  let generation = 0;
  picker.onchange = async () => {
    const current = ++generation, file = picker.files[0];
    results.replaceChildren(); status.textContent = '';
    if (!file) return;
    try {
      if (file.size > 3000000) throw Error('Select Walking.npz from the extracted replay package.');
      status.textContent = 'Verifying recording and replaying 30 seconds…';
      const run = await replayWalking(await file.arrayBuffer());
      if (current !== generation) return;
      status.textContent = (run.reproduced ? 'Reference results reproduced. ' : 'Results differ from reference. ') +
        'Frozen model ' + reference.revision + '. Limits describe cross-condition model error.';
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
    } catch(e) { if(current===generation) status.textContent=e.message; }
  };
}
