import { pageHead, download, logRun } from '../ui.mjs';
import {store} from '../store.mjs';
import { createEvidence, verifyEvidence } from '../../../lib/replay-evidence.mjs';

import { readEdf } from '../../../lib/edf.mjs';

export function render(main) {
  main.innerHTML = pageHead('Engineering', 'Multichannel replay', 'Compare two linear decoder configurations on the same timestamped bench recording.') +
    '<label>EDF, continuous EDF+, or replay JSON <input type="file" accept=".edf,.json,application/json"></label><label>Replay input <textarea rows="16"></textarea></label><p>Rows contain time in milliseconds followed by values in channel order. Weights follow that same order. Sample delay models a causal lag. EDF import starts both configurations on the first channel. Edit candidate weights or delay before comparing. Event text is omitted.</p><button data-run>Run comparison</button> <button data-save disabled>Export reproducible evidence</button><pre role="status"></pre>';
  const field = main.querySelector('textarea'), status = main.querySelector('pre');
  const file = main.querySelector('input'), save = main.querySelector('[data-save]');
  field.value = "{\n  \"channels\": [\n    \"C3\",\n    \"C4\"\n  ],\n  \"unit\": \"µV\",\n  \"rows\": [\n    [\n      0,\n      0,\n      0\n    ],\n    [\n      4,\n      1,\n      1\n    ],\n    [\n      8,\n      5,\n      0\n    ],\n    [\n      12,\n      4,\n      1\n    ],\n    [\n      16,\n      0,\n      0\n    ]\n  ],\n  \"baseline\": {\n    \"version\": \"reference\",\n    \"delaySamples\": 0,\n    \"weights\": [\n      1,\n      0\n    ]\n  },\n  \"candidate\": {\n    \"version\": \"swapped\",\n    \"delaySamples\": 0,\n    \"weights\": [\n      0,\n      1\n    ]\n  },\n  \"tolerance\": 1\n}";
  let evidence, revision = 0;
  function invalidate() { revision++; save.disabled = true; evidence = null; status.textContent = ''; }
  field.oninput = invalidate;
  file.onchange = async () => {
    invalidate();
    const selected = file.files[0], selection = revision, projectId=store.project.id;
    if (!selected) return;
    try {
      if (selected.size > 16000000) throw Error('File exceeds 16 MB.');
      let data;
      if (/\.edf$/i.test(selected.name)) {
        const bytes = await selected.arrayBuffer();
        data = readEdf(bytes);
        const hash = await crypto.subtle.digest('SHA-256', bytes);
        data.sourceSHA256 = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
      } else {
        data = JSON.parse(await selected.text());
      }
      const verified = data?.schema ? await verifyEvidence(data) : null;
      if (selection !== revision) return;
      field.value = JSON.stringify(verified ? verified.input : data);
      if (verified) {
        evidence = verified;
        save.disabled = false;
        status.textContent = 'Input fingerprint matched and replay reproduced the recorded result.\n' + JSON.stringify(verified.result, null, 2);
        const {method,compared,peak,rms,failures,passed}=verified.result;
        await logRun('recording-replay-verification',verified.input,{compared,peak,rms,failures,passed},{fingerprintOnly:true,methodVersion:method,resultData:verified.result,projectId});
      }
    } catch (error) { if (selection === revision) status.textContent = error.message; }
  };
  main.querySelector('[data-run]').onclick = async () => {
    invalidate();
    const run = revision, projectId=store.project.id;
    try {
      const current = await createEvidence(JSON.parse(field.value));
      if (run !== revision) return;
      evidence = current;
      status.textContent = JSON.stringify(current.result, null, 2); save.disabled = false;
      const {method,compared,peak,rms,failures,passed}=current.result;
      await logRun('recording-replay',current.input,{compared,peak,rms,failures,passed},{fingerprintOnly:true,methodVersion:method,resultData:current.result,projectId});
    } catch (error) { if (run === revision) status.textContent = error.message; }
  };
  save.onclick = () => { if (evidence) download('cerebro-replay.json', JSON.stringify(evidence)); };
}
