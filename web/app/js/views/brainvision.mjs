import { diagnostic } from '../../../lib/brainvision-validator.mjs';
import { $, esc, metric, notice, pageHead, table, download } from '../ui.mjs';
import { inventory as data, buildPlan, visitScreen, discrepancyReview, orderReview } from '../../../lib/brainvision.mjs';
import { syncClient } from '../sync.mjs';

const names = { eyesclosed: 'Eyes closed', eyesopen: 'Eyes open', mathematic: 'Arithmetic', memory: 'Memory', music: 'Music' };
const title = row => row.tasks.map(t => names[t]).join(' vs ');
const gb = bytes => (bytes / 1e9).toFixed(2) + ' GB';

function positionWarning(review) {
  return review.disjointPositions
    ? 'Recording position separates these conditions in every session. A score on new participants cannot isolate the effect of the condition from recording order.'
    : 'These tasks change positions across sessions. A rule based only on position can perform very differently within one session and across sessions.';
}

function orderDetails(review) {
  const { comparison: { tasks, controls, people, selection }, fullPositions } = review;
  const controlRows = ['session1','session3'].map(key => {
    const {correct, ties, trials} = controls[key];
    return [key === 'session1' ? '1 → 3' : '3 → 3', correct, ties, trials-correct-ties,
      ((correct + ties/2) * 100 / trials).toFixed(1) + '%'];
  });
  const counts = data.sessions.flatMap((_,s) => tasks.map(t => [s+1, names[t], ...fullPositions[t][s]]));
  return `<h3>Which task came first?</h3>
    <p>The source lists the position of each task for all ${review.people} participants.
      Each row counts people by recording position within one session.</p>
    ${table(['Session','Task','1st','2nd','3rd','4th','5th'],counts,{numeric:[0,2,3,4,5,6]})}
    <h3>Could position alone identify the task?</h3>
    <p>For each of the ${people} retained people, the other participants vote for the most common
      task at each position. We check both tasks in session 3. The first row uses votes from session 1.
      The second uses votes from session 3. A tie, including no votes, earns half credit.</p>
    ${table(['Votes → test','Correct','Tied','Wrong','Expected accuracy'],controlRows,{numeric:[1,2,3,4]})}
    <p>These checks use task order alone. They do not measure EEG performance.
      A replication should vary the order within each session and apply the same preprocessing to both conditions.</p>
    ${tasks.includes('eyesopen') ? '<p>The <a href="https://doi.org/10.1038/s41597-022-01607-9">study paper</a> describes eye movement removal for eyes-open recordings. Check whether any processing differences could also reveal the label.</p>' : ''}
    ${selection ? `<h3>Who passed the metadata screen?</h3>
      ${table(['Group','People','Female','Mean age (years)'],['retained','excluded'].map(k => {
        const r = selection[k];
        return [k === 'retained' ? 'Retained' : 'Excluded', r.people,
          r.female + ' (' + (100*r.female/r.people).toFixed(1) + '%)', r.meanAgeYears.toFixed(2)];
      }),{numeric:[1,2,3]})}
      <p>Each person counts once. These differences describe selection and cannot establish its effect on EEG results.</p>` : ''}
    <p class="small muted">Release 1.0.1 changed the release notes and dataset description only.
      Its recording pointers and participant table are unchanged. Intake remains on hold.</p>`;
}

export function renderBrainvision(main) {
  const {error,warning} = diagnostic.findings;
  if (diagnostic.commit !== data.commit || diagnostic.tag !== data.version ||
      diagnostic.decision !== 'hold' || diagnostic.payloadValidated !== false) {
    main.innerHTML = notice('Validator evidence does not match this release. Planning is disabled.', 'warn');
    return;
  }
  main.innerHTML = pageHead('Research / Human EEG', 'BrainVision study planner',
    'Compare two conditions across three recording sessions in two lab visits. Each person stays in one partition throughout the study.')
    + notice('Metadata only. A plan records a proposed experiment. Processing requires separate review and verified local recordings.', 'warn')
    + `<section class="card">
      <div class="eyebrow">OpenNeuro · ds004148 · 1.0.0</div>
      <label class="field">Study comparison<select id="bv-choice">${data.contrasts.map((r,i) => `<option value="${i}">${esc(title(r))}</option>`).join('')}</select></label>
      <div id="bv-counts" aria-live="polite"></div>
      <details id="bv-order">
        <summary>Check recording order and participant selection</summary>
        <div id="bv-order-details"></div>
        <button class="btn" id="bv-order-download">Export recording order review</button>
      </details>
      <details id="bv-discrepancies">
        <summary>Review channel and file-size discrepancies</summary>
        <div id="bv-audit"></div>
        <button class="btn" id="bv-audit-download">Export metadata review</button>
      </details>
      <h3>How the proposed study works</h3>
      ${table(['Group', 'Session', 'Purpose'], [
        ['Training','1','Estimate scaling and ridge weights from posterior EEG power.'],
        ['Validation','2','Choose one regularization strength.'],
        ['Held out','3','Primary result on unseen people. Sessions 1 and 2 are secondary checks.']])}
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
      <details id="bv-validator">
        <summary>BIDS metadata check failed · ${error.total} errors</summary>
        <p>The pinned validator checked ${diagnostic.files.toLocaleString('en-US')} Git entries across three sessions. It also reported ${warning.total.toLocaleString('en-US')} warnings. A single recording can produce several findings.</p>
        ${table(['Error','Findings'], [
          ['Missing coordinate system',error.byCode.REQUIRED_COORDSYSTEM],
          ['Missing definitions for extra columns',error.byCode.TSV_ADDITIONAL_COLUMNS_MUST_DEFINE],
          ['Incorrect value type',error.byCode.TSV_VALUE_INCORRECT_TYPE]
        ], {numeric:[1]})}
        <p>Validator ${esc(diagnostic.validator.version)} used schema ${esc(diagnostic.validator.schemaVersion)}. The declared BIDS version was unrecognized. Signal files were unavailable. Keep processing on hold pending source review and full validation.</p>
        <button class="btn" id="bv-validator-download">Export validation counts</button>
      </details>
      <p class="small muted">Wang et al. · <a href="https://openneuro.org/datasets/ds004148/versions/1.0.0">A test-retest resting and cognitive state EEG dataset</a>
      · <code style="overflow-wrap:anywhere">${data.commit}</code></p>
    </section>
    <section class="card"><h2>Inspect a local benchmark</h2>
      <p>Choose an aggregate report from the offline runner for this comparison. This viewer checks counts and computes scores locally. It cannot verify who ran the study.</p>
      <label class="field">Aggregate JSON<input id="bv-file" type="file" accept=".json"></label><div id="bv-report" role="status"></div>
    </section>`;
  const get = id => $('#bv-' + id, main);
  get('validator-download').onclick = () => download('ds004148-bids-metadata.json', JSON.stringify(diagnostic, null, 2));
  const choice = get('choice'), status = get('status'), list = get('list'), file = get('file'), report = get('report');
  const row = () => data.contrasts[Number(choice.value)];
  const plan = () => buildPlan({ tasks: row().tasks, commit: data.commit });
  let revision = 0;
  choice.onchange = () => {
    revision++;
    file.value = '';
    report.replaceChildren();
    const r = row(), n = r.candidatePeople;
    const order = orderReview(r);
    get('counts').innerHTML = `<div class="grid3">
      ${metric('Candidate participants', n+' / '+data.people, (data.people-n)+' excluded')}
      ${metric('Candidate recordings', n*6, 'Two conditions × three sessions each')}
      ${metric('Candidate file size', gb(r.candidateBytes), 'Header, markers and EEG')}</div>
      <p>Among ${r.recordings} recordings, ${r.countMismatch} disagree on channel count and ${r.irregularBytes} fail the size check. A participant needs six complete, unflagged recordings.</p>
      <h3>Who remains eligible across sessions?</h3>
      <div id="bv-retention">${table(['Session','Pass this session','Pass all sessions so far','New exclusions'],visitScreen(r),{numeric:[0,1,2,3]})}</div>
      <p>Each session checks both conditions. The final group could differ systematically from the full cohort.</p>
      ${notice(positionWarning(order),'warn')}`;
    get('order-details').innerHTML = orderDetails(order);
    for (const region of get('order-details').querySelectorAll('.table-wrap')) {
      region.tabIndex = 0;
      region.setAttribute('role','region');
      region.setAttribute('aria-label',region.querySelector('th').textContent + ' details');
    }
    const {comparison: c, expectedSignalBytes, sizes} = discrepancyReview(r);
    const people = c.people;
    get('audit').innerHTML = `
      <p><strong>On hold.</strong> All channel tables list the same 61 EEG channels in the same order.
        The JSON descriptions disagree on the following records for this comparison.</p>
      ${table(['JSON description', 'Records'], [
        ['60 EEG + 1 miscellaneous', c.typeOnlyDisagreement],
        ['64 EEG', c.totalDisagreement]
      ], {numeric:[1]})}
      <p>Across all three sessions, ${people.channelOnly} people had channel flags only,
        ${people.sizeOnly} had size flags only and ${people.both} had both kinds of flags.
        Each person counts once.</p>
      <p>The reader expects ${expectedSignalBytes.toLocaleString('en-US')} bytes per signal
        (300 seconds × 500 Hz × 61 channels × 4 bytes).
        The size check flagged ${c.sizeMismatch} of ${c.records} recordings.
        Of those, ${c.bothFlags} also failed the channel check.</p>
      ${sizes.length ? table(['Task', 'Session', 'Listed bytes'], sizes.map(e =>
        [names[e.task], data.sessions.indexOf(e.session)+1, e.bytes.toLocaleString('en-US')]), {numeric:[1,2]}) : ''}
      <p>Check the original headers and channel types with the data provider before analysis.
        Sizes alone cannot confirm the waveform format. The metadata review leaves the plan unchanged.</p>`;
    for (const region of get('audit').querySelectorAll('.table-wrap')) {
      region.tabIndex = 0;
      region.setAttribute('role','region');
      region.setAttribute('aria-label',region.querySelector('th').textContent + ' discrepancies');
    }
    const box = get('retention').querySelector('.table-wrap');
    box.tabIndex = 0;
    box.setAttribute('role','region');
    box.setAttribute('aria-label','Eligibility across sessions');
  };
  choice.onchange();
  get('order-download').onclick = () => download('ds004148-'+row().tasks.join('-')+'-order.json',
    JSON.stringify(orderReview(row()), null, 2));
  get('audit-download').onclick = () => download('ds004148-'+row().tasks.join('-')+'-review.json',
    JSON.stringify(discrepancyReview(row()), null, 2));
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
      report.innerHTML = `<p>Local file · ${n} held-out people across all sessions. Each row shows predictions in task order. Constant baseline 50%.</p>`
        + notice(positionWarning(orderReview(row())), 'warn')
        + '<div class="grid3">' + metric('Session 3 accuracy',rows[2][3],'Primary comparison')
        + metric('95% interval',interval,'Participant bootstrap')
        + metric('Paired p-value',primary.pairedTwoSidedP.toPrecision(3),'Two-sided, unadjusted') + '</div>'
        + (informative < 6 ? notice('With fewer than six informative pairs, even unanimous results cannot reach p < 0.05 in this two-sided test. Treat this as exploratory.', 'warn') : '')
        + table(['Session', ...expected.tasks.map(t => names[t]), 'Balanced accuracy'], rows);
    } catch { if (current === revision) report.textContent = 'Invalid report or comparison mismatch.'; }
  };
}
