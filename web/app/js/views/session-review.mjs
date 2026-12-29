import { $, pageHead, notice, metric, table, download, icon } from '../ui.mjs';
import { SESSION_HEADER } from '../../../lib/session-review.mjs';

const count=n=>n.toLocaleString('en-US');
const number=n=>n.toFixed(6).replace('-','−');
const pct=n=>(100*n).toFixed(2).replace('-','−')+'%';
const ci=a=>a.map(pct).join(' to ');
const points=n=>(100*n).toFixed(2).replace('-','−');
const methods={none:'No physiological regression',columns:'Physiological nuisance columns',upstream:'Physiology handled upstream'};
const accessible=(label,columns,rows)=>table(columns,rows,{numeric:columns.slice(1).map((_,i)=>i+1)})
  .replace('<div class="table-wrap">',`<div class="table-wrap" tabindex="0" role="region" aria-label="${label}">`);

function guide() {
  return `<details id="session-format"><summary>Prepare the manifest and regional tables</summary>
    <p><strong>One manifest row per scan.</strong> Use the exact CSV header below, with no quotes or spaces.
      Use stable, de-identified codes for the same person across the entire study. Distinguish each session.
      Person, session, site and scanner codes use lowercase letters, digits, underscores or hyphens,
      start with a letter or digit and have at most 48 characters.</p>
    <p><code style="overflow-wrap:anywhere">${SESSION_HEADER}</code></p>
    <button type="button" class="btn small" id="session-template">Download blank manifest CSV</button>
    <ul>
      <li>File names must match the selected basenames. Use letters, digits, underscores or hyphens and a lowercase .csv or .tsv extension.</li>
      <li>Supply five lowercase SHA-256 values. Use the exact regional file bytes for <code>sha256</code> and the original acquisition or its inventory
        for <code>recordingSha256</code>. Use the same reviewed atlas definition, preprocessing specification and censor rule for the three remaining fingerprints.
        The browser verifies the regional file and compares the other declarations.</li>
      <li>Use a common repetition time in whole milliseconds for <code>trMs</code>.
        For <code>physiology</code> use <code>none</code>, <code>upstream</code> or <code>columns</code>.
        Only the last choice accepts and requires at least one <code>confound_physio_</code> column with a name after the prefix.</li>
    </ul>
    <p><strong>One regional file per scan.</strong> Start with 3–160 columns such as <code>roi_V1</code>,
      then up to 24 nuisance columns such as <code>confound_motion</code>. End with <code>keep</code>.
      Use identical names in the same order for all scans. Put one frame on each line with finite values in every cell.
      Mark each kept frame 1 and each censored frame 0. Preserve all original rows.</p>
    <p>Use the same original frame count everywhere, up to 5,000. Each half must retain at least 20 frames
      and 10 residual degrees of freedom. Include all planned sessions. A person cannot cross scanner or site groups.
      The review stops on repeated files, acquisitions, numeric regional samples or indistinguishable correlation matrices.</p>
    <p class="small muted">2–128 scans · 8 MiB per scan · 64 MiB total · manifest up to 128 KiB.
      The product of scan count, frames and squared regional plus nuisance column count is capped at 160 million.
      All study files stay local. File names can still be visible in your browser.</p>
  </details>`;
}

function plot(rows) {
  const values=rows.flatMap(x=>[...x.conditional95,x.contrast]);
  const min=Math.min(...values,0),max=Math.max(...values,0);
  const at=x=>16+296*(x-min)/(max-min||1);
  return `<svg aria-hidden="true" focusable="false" width="100%" viewBox="0 0 328 133" font-size="12" fill="currentColor">
    <path d="M${at(0)} 20V111" stroke="currentColor" stroke-dasharray="3 3"/>
    ${rows.map((row,i)=>{
      const y=36+i*55,[lower,upper]=row.conditional95;
      return `<text x="3" y="${y-21}">${i?'Matched counts':'All retained'}</text>
        <text text-anchor="end" x="325" y="${y-21}">${pct(row.contrast)}</text>
        <path d="M16 ${y}H312" stroke="var(--line-strong)"/>
        <path d="M${at(lower)} ${y}H${at(upper)} M${at(lower)} ${y-5}v10 M${at(upper)} ${y-5}v10"
          stroke="var(--accent)" stroke-width="3" fill="none"/>
        <circle cx="${at(row.contrast)}" cy="${y}" r="5" fill="var(--accent)" stroke="var(--bg-elev)"/>`;
    }).join('')}
    <text x="2" y="127">${pct(min)}</text><text text-anchor="end" x="326" y="127">${pct(max)}</text>
  </svg>`;
}

export function sessionPanel(report,selection='pooled') {
  const selected=report.strata.find(g=>g.eligible&&selection==='group-'+g.group);
  if(!report.pooled||(!selected&&selection!=='pooled')) throw Error('Unavailable acquisition group.');
  const {allRetained:a,matchedCount:b,matchedMinusAll:d}=selected?selected.estimates:report.pooled;
  const n=selected?selected.repeatedPeople:report.analyzedPeople;
  const scans=selected?selected.repeatScans:report.analyzedScans;
  const name=selected?'Group '+selected.group:'Equal group weights';
  const direction=a.contrast>0?'smaller':a.contrast<0?'larger':'equal';
  const effect=direction==='equal'?'The two errors were equal.':
    `Within-person error was ${pct(Math.abs(a.contrast))} ${direction} than between-person error.`;
  const detail=selected?`<p>${count(selected.withinPairs)} within-person scan pairs and ${count(selected.crossPersonScanPairs)}
      cross-person scan pairs across ${count(selected.personPairs)} distinct pairs of people.
      Scans retained ${selected.allRetainedRange.join(' to ')} frames. The matched analysis kept
      ${selected.matchedPerHalf.join(' and ')} frames in the first and second halves,
      leaving ${selected.matchedResidualDf} residual degrees of freedom for the full scan.</p>`:
    `<p>Each eligible site and scanner group contributes equal weight to each error before taking the ratio.
      Select an individual group to inspect frame counts and paired support.</p>`;
  return `<div class="grid2 fc-grid"><div>
    <h3>${name} · ${n} people · ${scans} scans</h3>
    <p id="session-estimate"><strong>${effect}</strong> The 95% participant interval for the reduction was ${ci(a.conditional95)}.</p>
    <p>Matching retained frame counts changed the estimated reduction by <strong>${points(d.contrast)} percentage points</strong>.
      The paired 95% interval was ${d.conditional95.map(points).join(' to ')} points.</p>
    ${detail}
  </div><div>${plot([a,b])}
    <p class="small muted">The dot marks the estimated reduction in mean squared error.
      Lines show participant bootstrap intervals. The dashed line marks equal error.
      Negative values mean the same person's scans differed more.</p>
  </div></div>
  ${accessible('Within-person and between-person mean squared errors',
    ['Frames','Within person','Between people','Reduction','95% interval'],
    [a,b].map((row,i)=>[i?'Matched counts':'All retained',number(row.withinMse),number(row.betweenMse),
      pct(row.contrast),ci(row.conditional95)]))}`;
}

export function sessionSummary(r) {
  const eligible=r.strata.filter(s=>s.eligible);
  return `<div class="eyebrow">Private study · ${r.groups} site and scanner groups</div>
    <h2>Which scans can be compared?</h2>
    <div class="metrics">
      ${metric('People',r.people,r.repeatedPeople+' with repeats')}
      ${metric('Scans',r.scans,r.analyzedScans+' in eligible groups')}
      ${metric('Analyzed people',r.analyzedPeople,'Across '+r.eligibleGroups+' eligible groups')}
      ${metric('Regions',r.regions,count(r.edges)+' distinct edges')}
    </div>
    <p>${r.frames} frames per scan at ${r.trMs} ms · ${r.nuisance} nuisance columns · ${methods[r.physiology]}.</p>
    ${eligible.length?`<label class="field">Compare repeatability
      <select id="session-group" aria-controls="session-comparison">
        <option value="pooled">All eligible groups</option>
        ${eligible.map(g=>`<option value="group-${g.group}">Group ${g.group} · ${g.repeatedPeople} people</option>`).join('')}
      </select></label>
      <div id="session-comparison"></div><p id="session-selection" role="status" class="sr-only"></p>`:
      notice('Coverage only. No site and scanner group includes five people with at least two scans each.','warn')}
    <details id="session-coverage"><summary>Enrollment and usable scans by group</summary>
      ${accessible('Coverage by site and scanner group',['Group','People','Scans','Repeat participants','Their scans','Eligible'],
        r.strata.map(g=>[g.group,g.people,g.scans,g.repeatedPeople,g.repeatScans,g.eligible?'Yes':'No']))}
      <p>Group numbers follow ascending site code and then scanner code. The codes stay out of the report.
        People with a single scan contribute to coverage only.</p>
    </details>
    <details><summary>How the comparisons work</summary>
      <p>Each scan uses residual Pearson correlations after removing an intercept, original frame trend and the supplied confounds.
        Within a person we average squared edge differences over every pair of sessions. For each pair of people we average
        over every cross-person combination of their scans. Each eligible person or distinct person pair then carries equal weight in its group.</p>
      <p>The reduction is one minus the within-person error divided by the between-person error.
        For each of ${count(r.bootstrap.draws)} draws we resample people within their group, keeping their scans together.
        Copies of the same person never form a between-person pair. The two estimates use identical resamples.</p>
      <p>For the sensitivity analysis we select evenly spaced retained ranks in each original half to meet the group minimum.
        We refit the nuisance model on those rows. Matching counts cannot equalize physiology, motion patterns, missing intervals or noise.
        Intervals apply only to these groups and scans.</p>
    </details>
    <p class="method-note">Different study codes could still refer to the same person. This comparison cannot establish anatomical
      alignment, a biological cause, generalization to another scanner or clinical performance.</p>`;
}

export function renderSessionReview(main) {
  main.innerHTML=pageHead('Research / Multimodal lab','Repeat scans',
    'Compare how much regional connectivity changes across the same person’s scans and across different people at the same site and scanner.',
    '<a class="btn" href="#research-labs/connectome">Connectivity studies</a>')+
    `<div class="stack"><section class="card">
      <div class="eyebrow">Local files · No upload · Research only</div>
      <h2>Review a multi-session study</h2>
      <p>Choose a study manifest and one regional time series per scan. Each group needs at least five people with two or more scans for an estimate.
        Keep single visits and smaller groups in the manifest for coverage.</p>
      ${notice('Use authorized, de-identified files. Review the atlas, acquisition settings, processing and censor rules independently. File hashes cannot verify those decisions.','warn')}
      <div class="grid2 fc-grid">
        <label class="field">Study manifest · CSV<input id="session-manifest" type="file" accept=".csv" style="max-width:100%"></label>
        <label class="field">Regional scans · CSV or TSV<input id="session-files" type="file" multiple accept=".csv,.tsv" style="max-width:100%"></label>
      </div>
      <div class="actions">
        <button type="button" class="btn primary" id="session-run" disabled>Compare scans</button>
        <button type="button" class="btn" id="session-clear">Cancel or clear</button>
        <button type="button" class="btn" id="session-export" disabled>${icon('download',16)} Export aggregate JSON</button>
      </div>
      <progress id="session-progress" aria-label="Scan checks" hidden></progress>
      <p id="session-status" role="status">Select both inputs to begin.</p>
      <p class="small muted">No project history is created. The report omits files, labels, codes, hashes, individual measurements and matrices.
        Counts and aggregate estimates can still disclose information about small groups. Review before sharing.</p>
      ${guide()}
    </section>
    <section id="session-results" class="card" hidden></section></div>`;
  const get=id=>$('#session-'+id,main);
  const manifest=get('manifest'),files=get('files'),run=get('run'),clear=get('clear'),save=get('export'),
    progress=get('progress'),status=get('status'),results=get('results');
  let worker,report;
  const observer=new MutationObserver(()=>{if(!run.isConnected) stop();});
  function stop() {
    worker?.terminate();
    worker=null;
    observer.disconnect();
    manifest.disabled=files.disabled=false;
    run.disabled=!manifest.files.length||!files.files.length;
    progress.hidden=true;
  }
  function reset() {
    stop();
    report=null;
    results.hidden=true;
    results.replaceChildren();
    save.disabled=true;
    status.textContent=run.disabled?'Select both inputs to begin.':'Ready to check study files.';
  }
  function choose() {
    const select=get('group');
    get('comparison').innerHTML=sessionPanel(report,select.value);
    get('selection').textContent=get('estimate').textContent;
  }
  manifest.onchange=files.onchange=reset;
  get('template').onclick=()=>download('session-manifest.csv',SESSION_HEADER+'\n','text/csv;charset=utf-8');
  clear.onclick=()=>{
    manifest.value=files.value='';
    reset();
    status.textContent='Cleared the study files and results.';
  };
  save.onclick=()=>{if(report) download('session-review.json',JSON.stringify(report,null,2)+'\n');};
  run.onclick=()=>{
    reset();
    if(run.disabled) return;
    run.disabled=manifest.disabled=files.disabled=true;
    progress.value=0;
    progress.max=files.files.length;
    progress.hidden=false;
    status.textContent='Verifying scan files and acquisition settings…';
    try {
      const job=worker=new Worker(new URL('../../../lib/session-review-worker.mjs',import.meta.url),{type:'module'});
      observer.observe(document.body,{subtree:true,childList:true});
      job.onerror=job.onmessageerror=()=>{
        if(job===worker) { reset(); status.textContent='Local worker unavailable. Use HTTPS or localhost.'; }
      };
      job.onmessage=({data})=>{
        if(job!==worker||!run.isConnected) return;
        if(data.done) {
          progress.max=data.total;
          progress.value=data.done;
          status.textContent=`Checked ${data.done} of ${data.total} scan processing steps.${data.done===data.total?' Finishing participant resampling…':''}`;
          return;
        }
        stop();
        if(data.error) { status.textContent=data.error; return; }
        report=data.result;
        results.innerHTML=sessionSummary(report);
        results.hidden=false;
        if(report.pooled) {get('group').onchange=choose;choose();}
        save.disabled=false;
        status.textContent=`Checked ${report.scans} scans from ${report.people} people. ${report.pooled?'Comparisons ready.':'Coverage only.'}`;
      };
      job.postMessage({manifest:manifest.files[0],files:[...files.files]});
    } catch {
      reset();
      status.textContent='Unable to start the private study review.';
    }
  };
}
