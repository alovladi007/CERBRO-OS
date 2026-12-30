import { cachePanel, wireCache } from './eeg-cache-review.mjs';
import { rebuildPanel, wireRebuild } from './encoder-rebuild.mjs';
import { countInputs } from '../../../lib/signal-coverage.mjs';
import { rebuild } from '../../../lib/encoder-rebuild-evidence.mjs';
import { coverage } from '../../../lib/encoder-coverage.mjs';
import { encoderPanel, wireEncoder } from './encoder-report.mjs';
import { $, $$, download, esc, metric, notice, pageHead, table } from '../ui.mjs';
import { checkEncoderFolds, inventory, compareAudit, checkInventory, replaySummary, recoverySummary } from '../../../lib/study-inventory.mjs';

const fmt = n => n.toLocaleString('en-US');
const scope = {phys:'Original EDF bytes', bnci:'Original MAT files', cho:'Reduced arrays',
  sleep:'Ordered features', connect:'Archive bytes'};

const scopeNames={physionet:'EEGMMIDB · all runs',cork:'Cork · selected inputs',
  benchmark:'CHB-MIT · original study',extension:'CHB-MIT · verified extension',
  telemetry:'Sleep Telemetry · EEG only'};

function inputExplorer(data) {
  return `<details id="input-accounting"><summary>Count recordings once · ${fmt(data.inputCounts.includedValues)} EEG values in all scopes</summary>
    <p>Choose the source scopes to combine. Shared CHB-MIT recordings contribute once. One value is a single sample from one channel, before quality exclusions.</p>
    <fieldset><legend>Include in this count</legend>${data.inputCounts.rows.map(row=>
      '<label><input type="checkbox" data-input-scope value="'+row.id+'" checked> '+esc(scopeNames[row.id])+'</label>').join('')}</fieldset>
    <div id="input-totals" aria-live="polite"></div>
    <div id="input-contributions"></div>
    <p id="input-deduction"></p>
    <p class="small muted">The studies used different montages and sampling rates. This count describes processing volume. The number of independent observations is unknown. No people are summed. Signal duration, recording availability and alarm performance require separate checks.</p>
    <button type="button" class="btn" id="input-json">Export selected counts</button>
    <button type="button" class="btn" id="input-all">Select all</button>
  </details>`;
}

function wireInputs(main) {
  const boxes=Array.from(main.querySelectorAll('[data-input-scope]'));
  const totals=$('#input-totals',main),chart=$('#input-contributions',main),deduction=$('#input-deduction',main);
  const save=$('#input-json',main);
  const current=()=>boxes.filter(box=>box.checked).map(box=>box.value);
  function draw() {
    const ids=current();
    save.disabled=true;chart.replaceChildren();deduction.textContent='';
    if (!ids.length) { totals.textContent='Select at least one source scope.';return; }
    const result=countInputs(ids);
    totals.innerHTML='<div class="metrics">'+metric('Before overlap check',fmt(result.valuesBeforeDeduplication))+
      metric('Repeated values',fmt(result.repeatedValues))+metric('EEG values counted once',fmt(result.includedValues))+'</div>';
    chart.innerHTML=result.rows.map(row=>{
      const fraction=row.includedValues/result.includedValues;
      const percent=(100*fraction).toFixed(1)+'%';
      const unit=row.id==='cork'?'one-hour excerpts':row.id==='telemetry'?'nights':'files';
      const detail=fmt(row.includedRecords)+' '+unit+' · '+fmt(row.people)+' people in source scope';
      return '<div class="input-line"><div><strong>'+esc(scopeNames[row.id])+'</strong>'+
        '<span>'+fmt(row.includedValues)+' · '+percent+'</span></div>'+
        '<progress aria-label="'+esc(scopeNames[row.id])+' share" value="'+row.includedValues+'" max="'+result.includedValues+'">'+percent+'</progress>'+
        '<small>'+detail+'</small></div>';
    }).join('');
    const notes=[];
    if (result.repeatedValues) notes.push('The extension includes 30 of the original 44 recordings. Their '+
      fmt(result.repeatedValues)+' values are counted with the original study. The extension adds 183 recordings.');
    if (ids.includes('extension')) notes.push('260 of 473 planned monitoring files remain unverified. Extension endpoints are withheld.');
    if (ids.includes('cork')) notes.push('Cork counts eight recorded inputs. The six derived leads add no new measurements.');
    if (result.sleep) notes.push('Sleep Telemetry counts two EEG channels. The '+fmt(result.sleep.excludedEogValues)+
      ' eye-channel values are separate. The final incomplete epochs total '+fmt(result.sleep.excludedTrailingSeconds)+' seconds and are excluded.');
    if (ids.includes('physionet')) notes.push('The movement and imagery analyses reuse EEGMMIDB source files.');
    deduction.textContent=notes.join(' ');
    save.disabled=false;
  }
  for(const box of boxes)box.onchange=draw;
  $('#input-all',main).onclick=()=>{for(const box of boxes)box.checked=true;draw();};
  save.onclick=()=>{if(current().length)download('eeg-input-counts.json',JSON.stringify(countInputs(current()),null,2)+'\n');};
  draw();
}

export function renderInventory(main, section) {
  if (!checkInventory() || !checkEncoderFolds(rebuild.folds,rebuild.numpy,rebuild.cpu)) {
    main.innerHTML = notice('Study counts disagree with the reviewed inputs. Export is disabled.', 'warn');
    return;
  }
  const data = inventory();
  const mouse = data.mouseTotals;
  const bounds = coverage(data.encoderFolds,rebuild.folds);
  const independent = replaySummary(rebuild.numpy);
  const cpuCheck = replaySummary(rebuild.cpu);
  main.innerHTML = pageHead('Research laboratories', 'Study inventory',
    'Trace each result to its source and see which measurements came from the same people or animals.',
    '<a class="btn" href="#research-labs">Laboratories</a><button class="btn primary" id="inventory-export">Export inventory</button>') +
    `<nav class="actions" aria-label="EEG evidence">
      <button class="btn" id="inventory-rebuild">Rebuilt EEG model</button>
      <button class="btn" id="inventory-transfer">Earlier transfer studies</button>
      <button class="btn" id="inventory-probability">Probability checks</button>
      <button class="btn" id="inventory-cache">Review a restored cache</button>
    </nav>
    <section class="card">
      <div class="eyebrow">Human EEG · recording coverage</div>
      <h2>What counts as one measurement?</h2>
      <p>One channel sampled once contributes one value. A person can contribute millions of values across multiple recordings.</p>
      <label class="field">Source and scope
        <select id="inventory-signal" style="width:100%;max-width:32rem;min-width:0">
          ${data.waveformCoverage.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join('')}
        </select>
      </label>
      <div id="inventory-signal-stats" aria-live="polite"></div>
      ${inputExplorer(data)}
    </section>
    <section class="card">
      <div class="eyebrow">Three mouse voltage studies · published results</div>
      <div class="metrics">${metric('Voltage samples',fmt(mouse.samples))}${metric('Overlapping windows',fmt(mouse.windows))}
      ${metric('Sweeps',fmt(mouse.sweeps))}</div>
      <p>Each prediction uses 40 time bins. Moving the window forward by five bins reuses 35 of them. The number of windows greatly exceeds the number of independent observations.</p>
    </section>
    ${catalog(data)}
    ${cachePanel}
    ${rebuildPanel()}
    <section class="card"><div class="eyebrow">PhysioNet imagery · training only</div>
      <h2>EEG encoder validation</h2>
      <p>The same 60 training participants contribute 2,692 trials. Each of five folds holds out 12 people for model selection. Each start pairs a pre-cue model with a post-cue model.</p>
      <div id="replay-snapshot"></div>
      <details id="encoder-folds"><summary>Inspect the five validation folds</summary>
        <p>Each person contributes to validation once. Within each fold, the 12 people have equal weight in model selection, even if their trial counts differ.</p>
        ${table(['Fold','Training trials','Validation cues','Completed models','Pairs'], data.encoderFolds.rows.map(r =>
          [r.fold, fmt(r.trainingTrials), r.validationLeft+' left · '+r.validationRight+' right',
           r.pre+' pre · '+r.post+' post', r.pairs+' / 10']))}
        <p>Across all folds, 1,353 left cues and 1,339 right cues account for all 2,692 training trials.
        A pair requires both windows from the same start.</p>
      </details>
      <details id="rebuild-coverage"><summary>Compare the separate ${independent.total}-fit rebuild</summary>
        <p>A second run started from the original training signals. It contains ${independent.pre} pre-cue and ${independent.post} post-cue fits, including ${independent.pairs} complete pairs. Each fit passed two replays. Maximum validation loss differences were ${independent.error} for NumPy and ${cpuCheck.error} for PyTorch.</p>
        ${table(['Fold','Earlier fits','Rebuilt fits','Earlier pairs','Rebuilt pairs'],data.encoderFolds.rows.map((r,i)=>{
          const next=rebuild.folds.rows[i];
          return [r.fold,r.pre+r.post,next.pre+next.post,r.pairs,next.pairs];
        }),{numeric:[1,2,3,4]})}
        <p>Possible coverage if both sets were available together is <strong>${bounds.fits.join('–')} of 100</strong> distinct fits and ${bounds.pairs.join('–')} of 50 pairs. These are bounds from fold counts. We tried every placement of the rebuilt starts within each fold.</p>
        <p>The earlier files were unavailable for comparison. The same start can occur in both sets. Only an offline check of the original files can establish their exact overlap.</p>
      </details>
      <p>These training snapshots were incomplete. The December 23 and 24 studies below each finished all 100 fits. The December 29 rebuild above trained a separate set from the original development data.</p>
      <label>Inspect a local training report <input type="file" id="replay-file" accept=".json,application/json"></label>
      <p class="small muted">Choose aggregate output from eeg_recovery.py, eeg_numpy_replay.py or eeg_validation_replay.py. This browser checks report consistency only. The file stays on this device.</p>
      <div id="replay-status" role="status"></div>
    </section>
    ${encoderPanel()}
    <section class="card"><div class="eyebrow">Offline verification</div><h2>Compare a local audit</h2>
      <p>Choose the aggregate JSON produced by <code>scripts/evidence_audit.py</code>. The comparison checks counts and fingerprints against the reviewed snapshot. It cannot authenticate the report or inspect its underlying recordings.</p>
      <div class="actions"><label>Audit JSON <input type="file" id="inventory-file" accept=".json,application/json"></label>
      <button class="btn" id="inventory-reference">Download reference</button>
      <button class="btn" id="inventory-clear">Clear</button></div>
      <div id="inventory-status" role="status"></div>
    </section>`;
  wireCache(main);
  wireEncoder(main);
  const ready = wireRebuild(main);
  const targets = {cache:'#cache-title', rebuild:'#er-title', transfer:'#encoder-published h2', probability:'#eprob-summary'};
  function reveal(key) {
    const target = $(targets[key],main);
    if (!target?.isConnected) return;
    if (key==='probability') $('#eprob-details',main).open=true;
    else target.tabIndex=-1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  }
  for (const key of Object.keys(targets))
    $('#inventory-'+key,main).onclick=()=>reveal(key);
  if (Object.hasOwn(targets,section)) {
    const original=$('#er-title',main);
    ready.then(()=>{ if (original.isConnected) reveal(section); });
  }
  const source=$('#inventory-signal',main);
  function showCoverage() {
    const selected=data.waveformCoverage.find(s=>s.id===source.value);
    if (!selected) return;
    const {channels,count,measurements,spans,coverage:c}=selected;
    const lines=spans.map(v=>[fmt(v.hz)+' Hz',fmt(v.seconds),fmt(channels),fmt(v.hz*v.seconds*channels)]);
    const pending=c ? '<h3>Missing monitoring data · 29 December 2026</h3>'+
      table(['Scope','Verified','Missing','Planned'],
        [['files','Recordings'],['positiveFiles','With events'],['negativeFiles','Without events'],['events','Annotated events']]
          .map(([key,label])=>[label,fmt(c.verified[key]),fmt(c.missing[key]),fmt(c.frame[key])]))+
      '<p>The linked study describes the earlier sample. No extension endpoint is available.</p>' : '';
    $('#inventory-signal-stats',main).innerHTML=
      '<div class="metrics">'+metric('Channel values',fmt(measurements))+metric('People',fmt(selected.people))+
      metric(esc(selected.unit),fmt(count))+'</div>'+
      table(['Sample rate','Seconds','Channels','Values'],lines)+
      '<p class="small muted">For each row, multiply samples per second by seconds and channels. '+esc(selected.note)+'</p>'+
      pending+'<a class="btn" href="#research-labs/'+selected.route+'">'+(c?'Open earlier study':'Open study')+'</a>';
  }
  wireInputs(main);
  source.onchange=showCoverage;
  showCoverage();
  function describe(report, title) {
    if (report?.schema === 'cerbro-recovery-v1') {
      const r = recoverySummary(report);
      return `<h3>${title} · Recovery</h3>
        <div class="metrics">${metric('Completed fits',r.total+' / 100')}${metric('Interrupted fits',r.partialFits)}
        ${metric('No saved epochs',r.absentFits)}</div>
        <p>${fmt(r.savedEpochs)} saved epochs across interrupted fits. ${fmt(r.remainingEpochs)} training epochs remain.
        A saved epoch cannot confirm a completed fit or its validation loss.</p>`;
    }
    const r = replaySummary(report);
    return `<h3>${title} · ${r.engine}</h3>
      <div class="metrics">${metric('Replayed fits',r.total+' / 100')}${metric('Complete pairs',r.pairs+' / 50')}
      ${metric('Remaining fits',r.remaining)}</div>
      <p>${r.pre} pre-cue and ${r.post} post-cue models. Paired starts in folds 1–5 are ${r.folds.join(', ')}.
      Maximum absolute loss difference between replay and stored validation is ${r.error}.</p>`;
  }
  const cpu = replaySummary(data.cpuReplay);
  $('#replay-snapshot',main).innerHTML = describe(data.encoderReplay,'December 20, 2026 snapshot') +
    `<p>PyTorch also replayed these same ${cpu.total} fits. The largest absolute loss difference was ${cpu.error}.</p>`;
  const replayFile = $('#replay-file',main), output = $('#replay-status',main);
  replayFile.onchange = async () => {
    const selected = replayFile.files[0];
    output.replaceChildren();
    if (!selected) return;
    try {
      if (selected.size > 16384) throw new Error();
      const local = JSON.parse(await selected.text());
      if (selected === replayFile.files[0]) output.innerHTML = describe(local,'Local report');
    } catch {
      if (selected === replayFile.files[0]) output.textContent = 'Choose a valid training report JSON file up to 16 KiB.';
    }
  };
  wireCatalog(main,data);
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

const labels = {studies:'Sources', analyses:'Follow-up analyses', workflows:'Other workflows'};
const statuses = {blocked:'Blocked', local:'Local only', synthetic:'Synthetic exercise'};
const link = (url,text) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
const studyLink = row => `<a href="#research-labs/${esc(row.route)}">${esc(row.title)}</a>`;
const measurements = (row,separator) => Object.entries(row.counts)
  .map(([k,v])=>`<strong>${fmt(v)}</strong> ${esc(k)}`).join(separator);

function catalog({studies,analyses,workflows}) {
  const choices = studies.filter(s=>analyses.some(a=>a.sources.includes(s.id)));
  const sizes = {studies:studies.length,analyses:analyses.length,workflows:workflows.length};
  return `<section class="card" id="inventory-catalog">
    <div class="eyebrow">Public evidence and research tools</div>
    <h2>What do the studies share?</h2>
    <p>All three EEGMMIDB rows come from 109 people. Each recording appears under one task category.
    Repeat scans, age groups and model comparisons appear under follow-up analyses. Adding their counts would overstate coverage.</p>
    <div class="actions" role="group" aria-label="Inventory section">${Object.entries(labels).map(([key,name])=>
      `<button class="btn${key==='studies'?' primary':''}" type="button" data-inventory-panel="${key}"
        aria-controls="inventory-${key}" aria-pressed="${key==='studies'}">${name} · ${sizes[key]}</button>`).join('')}</div>
    <div class="divider"></div>
    <div class="lab-directory-tools">
      <label class="field">Search this section<input id="inventory-query" type="search" placeholder="Study, measurement or source"></label>
      <div class="field"><label id="inventory-filter-label" for="inventory-filter">Show studies</label>
        <select id="inventory-filter"><option value="all">All studies</option>
        <option value="human">Human</option><option value="mouse">Mouse</option><option value="phantom">Physical phantom</option>
        <option value="checked">Inputs checked</option><option value="metadata">Metadata or labels only</option></select>
        <select id="inventory-source-filter" aria-label="Reused source" hidden><option value="all">All sources</option>
        ${choices.map(s=>`<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('')}</select>
        <select id="inventory-workflow-filter" aria-label="Workflow status" hidden><option value="all">All workflows</option>
        ${Object.entries(statuses).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
      </div>
      <span class="muted small" id="inventory-count" role="status" aria-live="polite"></span>
    </div>
    <div id="inventory-studies">
      <div id="inventory-rows"></div>
      <p class="small muted">Input checks refer to the five studies in the December 20, 2026 cache audit.
      Report only means the study was outside that comparison. Individual studies describe any later checks.</p>
    </div>
    <div id="inventory-analyses" hidden>
      <p>Each result below reuses one or more sources. The counts show the scope of that comparison alone.</p>
      <div class="lab-directory" id="inventory-analysis-list"></div>
    </div>
    <div id="inventory-workflows" hidden>
      <p>These entries contribute no public measurements. Local tools require authorized data.
      Synthetic exercises use generated inputs. A blocked comparison has no score.</p>
      <div class="lab-directory" id="inventory-workflow-list"></div>
    </div>
    <div id="inventory-empty" hidden><p>No matches in this section.</p><button type="button" class="btn">Clear search and filter</button></div>
    <p class="small muted">The inventory export always includes all three sections. Local files and search terms stay out of the export.</p>
  </section>`;
}

function wireCatalog(main,data) {
  const root = $('#inventory-catalog',main), el = key => $('#inventory-'+key,root);
  const buttons = $$('[data-inventory-panel]',root);
  const filters = {studies:el('filter'),analyses:el('source-filter'),workflows:el('workflow-filter')};
  const search = el('query');
  const sources = new Map(data.studies.map(s=>[s.id,s]));
  const bySource = new Map(data.studies.map(s=>[s.id,data.analyses.filter(a=>a.sources.includes(s.id))]));
  let panel = 'studies';

  function sourceRow(s) {
    const repeats = bySource.get(s.id).length;
    const button = repeats ? `<br><button type="button" class="btn small" data-reuse="${esc(s.id)}"
      aria-label="Follow-up analyses using ${esc(s.title)}">${repeats} follow-up${repeats===1?'':'s'}</button>` : '';
    const credit = link(s.url,s.credit) + (s.archiveUrl ? ' · '+link(s.archiveUrl,s.id==='dallas'?'Earlier recall release':'Original archive') : '');
    const license = s.terms ? link(s.terms,s.license) : esc(s.license);
    return [
      `${studyLink(s)}${s.metadata?'<br><small>Metadata or labels only</small>':''}${button}`,
      measurements(s,'<br>'), scope[s.check] || 'Report only',
      `${s.id==='chb'?'<strong>Original benchmark</strong><br>':''}${esc(s.note)}${s.id==='chb'?
        '<p>The subsequent extension adds '+fmt(data.inputCounts.chb.includedFiles-s.counts['waveform files checked'])+
        ' recordings. Its endpoints remain withheld. See the separate recording count above.</p>':''}<p class="small muted">${credit} · ${license}</p>`
    ];
  }
  function analysisCard(a) {
    const refs = a.sources.map(key=>sources.get(key));
    return `<article class="lab-directory-item" data-analysis="${esc(a.id)}">
      <div class="lab-directory-meta"><span>${esc(a.scope)}</span></div>
      <h3>${esc(a.title)}</h3><div class="lab-source">${measurements(a,' · ')}</div>
      <p>${esc(a.finding)}</p><p class="small muted">${esc(a.limit)}</p>
      <div class="lab-directory-links"><a class="btn" href="#research-labs/${esc(a.route)}"
        aria-label="Open study for ${esc(a.title)}">Open study</a></div>
      <footer><span>Reuses ${refs.map(s=>link(s.url,s.title)+' · '+esc(s.license)).join(' · ')}</span></footer>
    </article>`;
  }
  function workflowCard(w) {
    return `<article class="lab-directory-item" data-workflow="${w.status}">
      <div class="lab-directory-meta"><span>${statuses[w.status]}</span></div>
      <h3>${studyLink(w)}</h3><p>${esc(w.note)}</p>
    </article>`;
  }
  const matches = (row,key) => panel==='studies'
    ? row.kind===key || (key==='checked' && row.check) || (key==='metadata' && row.metadata)
    : panel==='analyses' ? row.sources.includes(key) : row.status===key;
  function show() {
    const filter = filters[panel].value;
    const words = search.value.trim().toLowerCase().split(/\s+/);
    const rows = data[panel].filter(row=>{
      if (filter!=='all' && !matches(row,filter)) return false;
      const refs = row.sources ? row.sources.map(id=>sources.get(id)) : [];
      const text = [row,...refs].map(r=>[r.title,r.cohort,r.license,r.credit,r.doi,r.scope,r.finding,
        r.note,r.limit,statuses[r.status],...Object.keys(r.counts||{})].join(' ')).join(' ').toLowerCase();
      return words.every(word=>text.includes(word));
    });
    const noun = panel==='studies' ? 'studies' : labels[panel].toLowerCase();
    el('count').textContent = rows.length + ' of ' + data[panel].length + ' ' + noun;
    el('empty').hidden = Boolean(rows.length);
    if (panel==='studies') {
      el('rows').innerHTML = rows.length ? table(['Study','Measurements','Input check','Interpretation and source'],rows.map(sourceRow)) : '';
      const region = $('.table-wrap',el('rows'));
      if (region) {
        region.tabIndex = 0;
        region.setAttribute('role','region');
        region.setAttribute('aria-label','Study sources and measurements');
      }
    } else if (panel==='analyses') el('analysis-list').innerHTML = rows.map(analysisCard).join('');
    else el('workflow-list').innerHTML = rows.map(workflowCard).join('');
  }
  function switchPanel(key,source='all') {
    panel = key;
    for (const button of buttons) {
      const id = button.dataset.inventoryPanel, active = id===panel;
      button.classList.toggle('primary',active);
      button.setAttribute('aria-pressed',String(active));
      el(id).hidden = filters[id].hidden = !active;
    }
    el('filter-label').htmlFor = filters[key].id;
    el('filter-label').textContent = {studies:'Show studies',analyses:'Reused source',workflows:'Workflow status'}[key];
    search.value = '';
    filters[key].value = source;
    show();
  }
  for (const button of buttons) button.onclick = ()=>switchPanel(button.dataset.inventoryPanel);
  el('rows').onclick = event=>{
    const button = event.target.closest('button[data-reuse]');
    if (button) {
      switchPanel('analyses',button.dataset.reuse);
      filters.analyses.focus();
    }
  };
  $('button',el('empty')).onclick = ()=>{switchPanel(panel); search.focus();};
  for (const filter of Object.values(filters)) filter.onchange = show;
  search.oninput = show;
  show();
}
