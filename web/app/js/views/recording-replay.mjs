import { pageHead, download } from '../ui.mjs';
import { replayRecording } from '../../../lib/recording-replay.mjs';

export function render(main) {
  main.innerHTML = pageHead('Engineering', 'Multichannel replay', 'Compare two linear decoder configurations on the same timestamped bench recording.') +
    '<label>Recording or evidence JSON <input type="file" accept=".json,application/json"></label><label>Replay input <textarea rows="16"></textarea></label><p>Rows contain time in milliseconds followed by values in channel order. Weights follow that same order. Sample delay models a causal lag. The example swaps two channel weights.</p><button data-run>Run comparison</button> <button data-save disabled>Export reproducible evidence</button><pre role="status"></pre>';
  const field = main.querySelector('textarea'), status = main.querySelector('pre');
  const file = main.querySelector('input'), save = main.querySelector('[data-save]');
  field.value = "{\n  \"channels\": [\n    \"C3\",\n    \"C4\"\n  ],\n  \"unit\": \"µV\",\n  \"rows\": [\n    [\n      0,\n      0,\n      0\n    ],\n    [\n      4,\n      1,\n      1\n    ],\n    [\n      8,\n      5,\n      0\n    ],\n    [\n      12,\n      4,\n      1\n    ],\n    [\n      16,\n      0,\n      0\n    ]\n  ],\n  \"baseline\": {\n    \"version\": \"reference\",\n    \"delaySamples\": 0,\n    \"weights\": [\n      1,\n      0\n    ]\n  },\n  \"candidate\": {\n    \"version\": \"swapped\",\n    \"delaySamples\": 0,\n    \"weights\": [\n      0,\n      1\n    ]\n  },\n  \"tolerance\": 1\n}";
  let evidence, revision = 0;
  function invalidate() { revision++; save.disabled = true; evidence = null; status.textContent = ''; }
  field.oninput = invalidate;
  file.onchange = async () => {
    invalidate();
    const selected = file.files[0], selection = revision;
    if (!selected) return;
    try {
      if (selected.size > 16000000) throw Error('File exceeds 16 MB.');
      const data = JSON.parse(await selected.text());
      if (selection !== revision) return;
      field.value = JSON.stringify(data.schema === 'cerebro-replay-v1' ? data.input : data, null, 2);
    } catch (error) { if (selection === revision) status.textContent = error.message; }
  };
  main.querySelector('[data-run]').onclick = async () => {
    invalidate();
    const run = revision;
    try {
      const input = JSON.parse(field.value), result = replayRecording(input);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input)));
      if (run !== revision) return;
      const inputSHA256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      evidence = { schema: 'cerebro-replay-v1', inputSHA256, input, result };
      status.textContent = JSON.stringify(result, null, 2); save.disabled = false;
    } catch (error) { if (run === revision) status.textContent = error.message; }
  };
  save.onclick = () => { if (evidence) download('cerebro-replay.json', JSON.stringify(evidence)); };
}
