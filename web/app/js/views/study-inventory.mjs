import { $, download, esc, metric, notice, pageHead, table } from '../ui.mjs';
import { inventory, compareAudit, checkInventory } from '../../../lib/study-inventory.mjs';

const fmt = n => n.toLocaleString('en-US');
const scope = {phys:'Original EDF bytes', bnci:'Original MAT files', cho:'Reduced arrays',
  sleep:'Ordered features', connect:'Archive bytes'};

export function renderInventory(main) {
  const data = inventory();
  if (!checkInventory()) {
    main.innerHTML = notice('Study counts disagree with the reviewed inputs. Export is disabled.', 'warn');
    return;
  }
  const mouse = data.mouseTotals;
  main.innerHTML = pageHead('Research laboratories', 'Study inventory',
    'Trace each result to its source and see which measurements came from the same people or animals.',
    '<a class="btn" href="#research-labs">Laboratories</a><button class="btn primary" id="inventory-export">Export inventory</button>') +
    `<section class="card">
      <div class="eyebrow">Three mouse studies · published results</div>
      <div class="metrics">${metric('Voltage samples',fmt(mouse.samples))}${metric('Overlapping windows',fmt(mouse.windows))}
      ${metric('Sweeps',fmt(mouse.sweeps))}</div>
      <p>Each prediction uses 40 time bins. Moving the window forward by five bins reuses 35 of them. The number of windows greatly exceeds the number of independent observations.</p>
    </section>
    <section class="card"><div class="actions"><label>Show studies
      <select id="inventory-filter"><option value="all">All studies</option><option value="human">Human</option>
      <option value="mouse">Mouse</option><option value="checked">Inputs checked</option></select></label>
      <span class="muted" id="inventory-count" aria-live="polite"></span></div>
      <div id="inventory-rows"></div>
      <p class="small muted">Input checks refer to the December 20, 2026 audit. Report only means that the published summary was available for review. Open a study for its methods, source credits and limitations.</p>
    </section>
    <section class="card"><div class="eyebrow">Offline verification</div><h2>Compare a local audit</h2>
      <p>Choose the aggregate JSON produced by <code>scripts/evidence_audit.py</code>. The comparison checks counts and fingerprints against the reviewed snapshot. It cannot authenticate the report or inspect its underlying recordings.</p>
      <div class="actions"><label>Audit JSON <input type="file" id="inventory-file" accept=".json,application/json"></label>
      <button class="btn" id="inventory-reference">Download reference</button>
      <button class="btn" id="inventory-clear">Clear</button></div>
      <div id="inventory-status" role="status"></div>
    </section>`;
  const rows = $('#inventory-rows',main), filter = $('#inventory-filter',main);
  const show = () => {
    const selected = data.studies.filter(s => filter.value === 'all' || s.kind === filter.value ||
        (filter.value === 'checked' && s.check));
    $('#inventory-count',main).textContent = selected.length + ' of ' + data.studies.length + ' studies';
    rows.innerHTML = table(['Study','Measurements','Input check','Interpretation'],selected.map(s => [
      `<a href="#research-labs/${s.route}">${esc(s.title)}</a>`,
      Object.entries(s.counts).map(([k,v]) => `<strong>${fmt(v)}</strong> ${esc(k)}`).join('<br>'),
      scope[s.check] || 'Report only', esc(s.note)]));
  };
  filter.onchange = show;
  show();
  const file = $('#inventory-file',main), status = $('#inventory-status',main);
  let generation = 0;
  $('#inventory-clear',main).onclick = () => {
    generation++;
    file.value = '';
    status.replaceChildren();
  };
  file.onchange = async () => {
    const id = ++generation, input = file.files[0];
    status.replaceChildren();
    if (!input) return;
    try {
      if (input.size > 16384) throw new Error();
      const result = compareAudit(JSON.parse(await input.text()));
      if (generation !== id || !status.isConnected) return;
      const checked = data.studies.filter(s => s.check);
      const matches = checked.filter(s => result[s.check] === 'Match').length;
      status.innerHTML = notice(matches + ' of ' + checked.length + ' study reports match the reference.',
        matches === checked.length ? 'good' : 'warn') +
        table(['Study','Comparison'],checked.map(s => [esc(s.title),esc(result[s.check])]));
    } catch {
      if (generation === id) status.textContent = 'Choose a valid aggregate audit JSON file up to 16 KiB.';
    }
  };
  $('#inventory-export',main).onclick = () => download('cerbro-study-inventory.json', JSON.stringify(data,null,2));
  $('#inventory-reference',main).onclick = () => download('cerbro-input-checks.json', JSON.stringify(data.audit,null,2));
}
