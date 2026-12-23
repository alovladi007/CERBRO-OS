import { $, esc, metric, notice, pageHead, table, download } from '../ui.mjs';
import { inventory as data, buildPlan, visitScreen } from '../../../lib/brainvision.mjs';
import { syncClient } from '../sync.mjs';

const names = { eyesclosed: 'Eyes closed', eyesopen: 'Eyes open', mathematic: 'Arithmetic', memory: 'Memory', music: 'Music' };
const title = row => row.tasks.map(t => names[t]).join(' vs ');
const gb = bytes => (bytes / 1e9).toFixed(2) + ' GB';

export function renderBrainvision(main) {
  main.innerHTML = pageHead('Research / Human EEG', 'BrainVision study planner',
    'Compare two conditions across three visits. Each person stays in one partition throughout the study.')
    + notice('Metadata only. A plan records a proposed experiment. Processing requires separate review and verified local recordings.', 'warn')
    + `<section class="card">
      <div class="eyebrow">OpenNeuro · ds004148 · 1.0.0</div>
      <label class="field">Study comparison<select id="bv-choice">${data.contrasts.map((r,i) => `<option value="${i}">${esc(title(r))}</option>`).join('')}</select></label>
      <div id="bv-counts" aria-live="polite"></div>
      <h3>How the proposed study works</h3>
      ${table(['Group', 'Visit', 'Purpose'], [
        ['Training','1','Estimate scaling and ridge weights from posterior EEG power.'],
        ['Validation','2','Choose one regularization strength.'],
        ['Held out','3','Primary result on unseen people. Visits 1 and 2 are secondary checks.']])}
      <div class="actions"><button class="btn primary" id="bv-download">Export plan</button>
        <button class="btn" id="bv-save">Save to account</button><button class="btn" id="bv-load">Load saved plans</button>
        <a class="btn" href="#account">Account</a></div>
      <p class="small muted">Optional encrypted server storage saves only the study specification. Signals, approvals and scores stay offline.</p>
      <p id="bv-status" role="status"></p><div id="bv-list"></div>
    </section>
    <section class="card"><h2>Source checks across all five tasks</h2>
      <div class="grid3">${metric('Recording sets', data.recordings, gb(data.bytes)+' in annex pointers')}
        ${metric('Channel disagreements', data.countMismatch, 'All channel tables list 61')}
        ${metric('Irregular signal sizes', data.irregularBytes, 'Incompatible with 61 × 2-byte frames')}</div>
      <p>${data.declaredChannels[60]} descriptions list 60 channels, ${data.declaredChannels[61]} list 61 and ${data.declaredChannels[64]} lists 64. Flags can overlap. The header, calibration and signal quality checks are still pending.</p>
      <p class="small muted">Wang et al. · <a href="https://openneuro.org/datasets/ds004148/versions/1.0.0">A test-retest resting and cognitive state EEG dataset</a>
      · <code style="overflow-wrap:anywhere">${data.commit}</code></p>
    </section>
    <section class="card"><h2>Inspect a local benchmark</h2>
      <p>Choose an aggregate report from the offline runner for this comparison. This viewer checks counts and computes scores locally. It cannot verify who ran the study.</p>
      <label class="field">Aggregate JSON<input id="bv-file" type="file" accept=".json"></label><div id="bv-report" role="status"></div>
    </section>`;
  const get = id => $('#bv-' + id, main);
  const choice = get('choice'), status = get('status'), list = get('list'), file = get('file'), report = get('report');
  const row = () => data.contrasts[Number(choice.value)];
  const plan = () => buildPlan({ tasks: row().tasks, commit: data.commit });
  let revision = 0;
  choice.onchange = () => {
    revision++;
    file.value = '';
    report.replaceChildren();
    const r = row(), n = r.candidatePeople;
    get('counts').innerHTML = `<div class="grid3">
      ${metric('Candidate participants', n+' / '+data.people, (data.people-n)+' excluded')}
      ${metric('Candidate recordings', n*6, 'Two conditions × three visits each')}
      ${metric('Candidate file size', gb(r.candidateBytes), 'Header, markers and EEG')}</div>
      <p>Among ${r.recordings} recordings, ${r.countMismatch} disagree on channel count and ${r.irregularBytes} fail the size check. A participant needs six complete, unflagged recordings.</p>
      <h3>Who remains eligible across visits?</h3>
      <div id="bv-retention">${table(['Visit','Pass this visit','Pass all visits so far','New exclusions'],visitScreen(r),{numeric:[0,1,2,3]})}</div>
      <p>Each visit checks both conditions. Someone who passes one visit may fail another. The final group could differ systematically from the full cohort. A metadata flag requires review before interpreting the signal.</p>`;
    const box = get('retention').querySelector('.table-wrap');
    box.tabIndex = 0;
    box.setAttribute('role','region');
    box.setAttribute('aria-label','Eligibility across visits');
  };
  choice.onchange();
  get('download').onclick = () => download('ds004148-'+row().tasks.join('-')+'.json', JSON.stringify(plan(), null, 2));
  async function sync(action, id) {
    const buttons = [get('load'), get('save'), choice];
    buttons.forEach(b => b.disabled = true);
    list.replaceChildren();
    status.textContent = 'Connecting…';
    try {
      const { user } = await syncClient.connect();
      if (!user) throw Error('Sign in on a sync-enabled server to manage plans.');
      if (action === 'save') await syncClient.saveBrainvision(plan());
      if (action === 'delete') await syncClient.deleteBrainvision(id);
      const plans = await syncClient.listBrainvision();
      status.textContent = `${user.username} · ${plans.length} saved comparison(s)`;
      for (const item of plans) {
        const index = data.contrasts.findIndex(c => c.tasks.join() === item.plan.tasks.join());
        if (index < 0 || item.plan.commit !== data.commit) continue;
        const line = document.createElement('div');
        line.className = 'actions';
        line.innerHTML = `<button class="btn">${esc(title(item.plan))}</button><button class="btn">Delete plan</button>`;
        line.firstChild.onclick = () => { choice.value = String(index); choice.onchange(); };
        line.lastChild.onclick = () => sync('delete', item.id);
        list.append(line);
      }
    } catch (e) { status.textContent = e.message; }
    finally { buttons.forEach(b => b.disabled = false); }
  }
  get('load').onclick = () => sync('load');
  get('save').onclick = () => sync('save');
  file.onchange = async () => {
    const selected = file.files[0], current = ++revision;
    report.replaceChildren();
    if (!selected) return;
    try {
      if (selected.size > 65536) throw Error();
      const result = JSON.parse(await selected.text());
      if (current !== revision) return;
      const expected = plan();
      if (result.schema !== 'cerbro-brainvision-result-v1' ||
          !Object.keys(expected).every(k => JSON.stringify(result.plan[k]) === JSON.stringify(expected[k]))) throw Error();
      const n = result.counts.test;
      if (!Number.isInteger(n) || n < 3 || n > row().candidatePeople) throw Error();
      const rows = data.sessions.map((session,i) => {
        const m = result.confusion[session];
        if (!Array.isArray(m) || m.length !== 2 || !m.every(a => Array.isArray(a) && a.length === 2 &&
            a.every(x => Number.isInteger(x) && x >= 0) && a[0]+a[1] === n)) throw Error();
        return [i === 2 ? '3 · primary' : String(i+1), m[0].join(' / '), m[1].join(' / '),
          ((m[0][0]+m[1][1])*50/n).toFixed(1)+'%'];
      });
      const primary = result.primary, bounds = primary?.bootstrap95;
      const m = result.confusion.session3;
      if (!Array.isArray(bounds) || bounds.length !== 2 ||
          ![...bounds,primary.pairedTwoSidedP,primary.accuracy].every(x => Number.isFinite(x) && x >= 0 && x <= 1) ||
          bounds[0] > bounds[1] || Math.abs(primary.accuracy-(m[0][0]+m[1][1])/(2*n)) > 1e-10) throw Error();
      const informative = primary.informativePairs;
      if (!Number.isInteger(informative) || informative < 0 || informative > n) throw Error();
      const interval = bounds.map(x => (100*x).toFixed(1)+'%').join(' – ');
      report.innerHTML = `<p>Local file · ${n} held-out people across all visits. Each row shows predictions in task order. Constant baseline 50%.</p>`
        + '<div class="grid3">' + metric('Visit 3 accuracy',rows[2][3],'Primary comparison')
        + metric('95% interval',interval,'Participant bootstrap')
        + metric('Paired p-value',primary.pairedTwoSidedP.toPrecision(3),'Two-sided, unadjusted') + '</div>'
        + (informative < 6 ? notice('With fewer than six informative pairs, even unanimous results cannot reach p < 0.05 in this two-sided test. Treat this as exploratory.', 'warn') : '')
        + table(['Visit', ...expected.tasks.map(t => names[t]), 'Balanced accuracy'], rows);
    } catch { if (current === revision) report.textContent = 'Invalid report or comparison mismatch.'; }
  };
}
