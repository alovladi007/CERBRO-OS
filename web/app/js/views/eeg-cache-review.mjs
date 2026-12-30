import { reviewCaches } from '../../../lib/eeg-cache-review.mjs';
import { $, table, notice } from '../ui.mjs';

export const cachePanel = `
  <section class="card" aria-labelledby="cache-title">
    <div class="eyebrow">Human EEG · local inputs</div>
    <h2 id="cache-title" tabindex="-1">Review a restored cache</h2>
    <p>Choose the aggregate JSON from <code>scripts/eeg_cache_recovery.py</code>. Add an earlier report to compare verified counts. Keep recordings and model files outside the browser.</p>
    <label class="field">Current report <input type="file" id="cache-current" accept=".json,application/json" style="max-width:100%"></label>
    <label class="field">Earlier report (optional) <input type="file" id="cache-prior" accept=".json,application/json" style="max-width:100%"></label>
    <div class="actions"><button class="btn" id="cache-clear">Clear reports</button>
      <span class="small muted">These files stay in this tab and are excluded from project exports.</span></div>
    <p id="cache-status" role="status"></p><div id="cache-results"></div>
  </section>`;

function show({rows, pilotAbsent, comparing}) {
  const details = rows.map(row => {
    if (!row.included) return [row.name,'Not supplied','—','—','—',...(comparing ? ['—'] : [])];
    const delta = row.change === null ? '—' : (row.change > 0 ? '+' : '') + row.change;
    return [row.name,row.state,
      `<progress max="${row.expected}" value="${row.verified}" aria-label="${row.name} verified files"></progress> ${row.verified} / ${row.expected}`,
      row.missing,row.rejected,...(comparing ? [delta] : [])];
  });
  const header = ['Source','Recording check','Verified','Missing','Rejected',...(comparing ? ['Change in verified'] : [])];
  const pilot = pilotAbsent === null ? '' :
    `<p>The pilot matched 24 release entries. ${pilotAbsent} of those entries were absent from this cache. The ZIP adds no credit. A present file can still be rejected.</p>`;
  const change = comparing ? '<p>Change is current minus earlier. A dash means a report omitted that source. Equal counts cannot establish file identity or the order of the reports.</p>' : '';
  const next = rows.some(r => r.rejected) ? 'Preserve rejected files separately and investigate them before restoring missing positions.' :
    rows.some(r => r.missing) ? 'Restore the missing positions from an approved source and repeat the offline inventory.' :
    'Repeat the full input audit and development checks before scoring any complete cohort.';
  return table(header,details) + change +
    `<p>PhysioNet includes ${rows[0].packed} verified packed files. Graz counts original MAT files. Cho counts numeric reductions. Both external comparisons require the complete PhysioNet source.</p>` +
    pilot + notice(next) +
    '<p class="small muted">This checks the report structure, counts and release fingerprints. It cannot verify files on disk, authenticate the report or authorize scoring.</p>';
}

export function wireCache(main) {
  const current = $('#cache-current',main), prior = $('#cache-prior',main);
  const status = $('#cache-status',main), out = $('#cache-results',main);
  let generation = 0;
  async function update() {
    const attempt = ++generation;
    out.replaceChildren();
    status.textContent = '';
    if (!current.files.length) {
      if (prior.files.length) status.textContent = 'Choose a current report to compare.';
      return;
    }
    status.textContent = 'Reading local reports…';
    try {
      const result = await reviewCaches(current.files[0],prior.files[0]);
      if (attempt !== generation || !out.isConnected) return;
      out.innerHTML = show(result);
      const region = $('.table-wrap',out);
      region.tabIndex = 0;
      region.setAttribute('role','region');
      region.setAttribute('aria-label','EEG cache verification counts');
      status.textContent = result.comparing ? 'Compared two inventories.' : 'Read one inventory.';
    } catch {
      if (attempt === generation && out.isConnected) {
        out.replaceChildren();
        status.textContent = 'Cannot verify these reports. Choose the unedited JSON files from the cache check, up to 4 KiB each.';
      }
    }
  }
  current.onchange = prior.onchange = update;
  $('#cache-clear',main).onclick = () => {
    current.value = prior.value = '';
    update();
    current.focus();
  };
}
