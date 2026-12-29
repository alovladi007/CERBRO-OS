import { $, pageHead, table, download, notice } from '../ui.mjs';
import { PEDIATRIC_INDEX as source, PEDIATRIC_BYTES, reviewPediatric } from '../../../lib/pediatric-review.mjs';

const pct=x => (100*x).toFixed(1)+'%';

function bounds(band) {
  const [lo,hi]=band.usableBounds95;
  const x=v=>5+190*v;
  return '<svg viewBox="0 0 200 24" width="180" height="24" aria-hidden="true">' +
    '<path d="M5 12 H195" stroke="currentColor" opacity=".22" stroke-width="2"/>' +
    '<path d="M'+x(lo)+' 6v12 M'+x(lo)+' 12 H'+x(hi)+' M'+x(hi)+' 6v12" stroke="currentColor" stroke-width="2"/>' +
    '<circle cx="'+x(band.usableFraction)+'" cy="12" r="4.5" fill="#008b82"/></svg>';
}

function results(report) {
  const withheld=name=>[name,'Withheld','—','—','—','—'];
  return '<h2>Held-out recording coverage</h2><p>The dot marks the mean usable fraction. The line shows the simultaneous 95% bounds on a 0–100% scale.</p>' +
    table(['Entry age (years)','Families','People','Usable','95% bounds','Coverage'],report.bands.map(row=>row.withheld ?
      withheld(row.band) : [row.band,row.families,row.people,pct(row.usableFraction),row.usableBounds95.map(pct).join(' – '),bounds(row)]),
    {numeric:[1,2,3,4]}) +
    '<h3>Where planned recording time went</h3>' +
    table(['Entry age (years)','Recorded','Missing','Rejected','Usable'],report.bands.map(row=>row.withheld ?
      withheld(row.band).slice(0,5) : [row.band,...[row.recordedFraction,row.missingFraction,row.rejectedFraction,row.usableFraction].map(pct)]),
    {numeric:[1,2,3,4]}) +
    '<p>All fractions use planned time. Recorded time includes usable and rejected time. Rounding can affect the final decimal.</p>' +
    notice('Empty age groups and those with fewer than five families look the same. Families with siblings can appear in more than one age group. Do not sum across groups.','warn') +
    '<details><summary>Interpret the bounds and weighting</summary>' +
    '<p>First combine all recordings for a person. Average individual fractions within each family and age group, then average the family means. Each family has equal weight.</p>' +
    '<p>Hoeffding bounds use independent families as the sampling unit, with a Bonferroni adjustment across four fixed groups. Bounds can be wide in small samples. ' +
    'Related families or shared recruitment effects may undermine independence. These bounds do not correct selection bias.</p>' +
    '<p>Protocol SHA-256 <code style="overflow-wrap:anywhere">'+report.protocolSha256+'</code></p>' +
    '<p>Manifest SHA-256 <code style="overflow-wrap:anywhere">'+report.sourceSha256+'</code></p></details>';
}

function publicPanel() {
  return '<section class="card"><div class="eyebrow">Public metadata · CHB-MIT Scalp EEG Database</div>' +
    '<h2>Age coverage in the published index</h2>' +
    '<p>This separate audit counts people by age at first observation. A returning person counts once. It excludes adults at entry and cases without a published age.</p>' +
    table(['Entry age (years)','People','Listed recordings','With file clocks'],
      source.bands.map(b=>b.withheld ? [b.band,'Withheld','—','—'] : [b.band,b.people,b.listed,b.withClocks]),{numeric:[1,2,3]}) +
    '<p>File clocks indicate that start and end times are listed. The source supplies no family links for this analysis. ' +
    'These data cannot establish signal quality or support family-level uncertainty estimates.</p>' +
    '<details><summary>Review the source and checksums</summary>' +
    '<p>'+source.attribution+' <a href="https://doi.org/10.13026/C2K01R" rel="noreferrer">10.13026/C2K01R</a>. '+source.license+'.</p>' +
    '<p>Published checksum manifest <code style="overflow-wrap:anywhere">'+source.manifestSha256+'</code></p>' +
    '<p>Published roster <code style="overflow-wrap:anywhere">'+source.rosterSha256+'</code></p>' +
    '<p>Only public metadata was read. No waveform, clinical outcome or family identifier is included.</p>' +
    '<button class="btn" id="pd-source">Export public coverage audit</button></details></section>';
}

function inputHelp() {
  return '<details><summary>Prepare a coverage file</summary><p>Use one UTF-8 JSON object with these fields only. Keep all recording lengths in whole seconds.</p>' +
    table(['Field','Required value'],[
      ['schema','<code>cerbro-pediatric-input-v1</code>'],
      ['sourceSha256, protocolSha256','Two lowercase SHA-256 digests of the source manifest and frozen quality protocol.'],
      ['development','One object per person who informed development or threshold choice. Include person and family codes.'],
      ['heldOut','One object per evaluation participant. Include person, family and ageMonths at enrollment.'],
      ['recordings','One object per planned recording. Include key, person, plannedSeconds, recordedSeconds and usableSeconds.'],
    ]) + '<p>Use completed months from 0 through 215, or null for an unavailable age within an approved pediatric cohort. Keep repeat recordings under one person and siblings under one family. ' +
    'Use stable pseudonyms with 1–64 letters, numbers, underscores or dashes. Case does not distinguish codes.</p>' +
    '<p>Keep missed visits in the plan with zero recorded and usable seconds. Set usability rules before examining the held-out data. ' +
    'Use authorized de-identified summaries only. Omit names, birth dates, free text, diagnoses and waveform files.</p></details>';
}

export function renderPediatricReview(main) {
  main.innerHTML=pageHead('Research / Pediatric neuroscience','Review recording coverage',
    'Compare planned, missing and usable recording time across age groups while keeping families together.',
    '<a class="btn" href="#research-labs/pediatric">Age trend exercise</a>') +
    '<div class="stack" id="pd-review"><section class="card"><h2>Assess a local cohort</h2>' +
    '<p>Research only. No clinical or developmental conclusions. This page checks the declared family split locally. ' +
    'The file stays in this tab and is never saved to the project.</p>' +
    '<label class="field">Coverage JSON · up to 4 MiB<input type="file" id="pd-file" accept=".json,application/json"></label>' +
    '<div class="actions"><button id="pd-export" class="btn primary" disabled>Export aggregate review</button>' +
    '<button id="pd-clear" class="btn">Clear local review</button></div>' +
    '<p class="small muted">The export omits person and family codes. It retains protocol and source digests. Review disclosure risk before sharing, especially across repeated reports.</p>' +
    '<p role="status" id="pd-status"></p>'+inputHelp()+'</section>' +
    '<section id="pd-result" class="card" hidden></section>'+publicPanel()+'</div>';
  const scope=$('#pd-review',main), el=id=>$('#pd-'+id,scope);
  let current=null, revision=0;
  function reset() {
    revision++;
    current=null;
    el('export').disabled=true;
    el('result').hidden=true;
    el('result').replaceChildren();
    el('status').textContent='';
  }
  function regions() {
    for (const area of scope.querySelectorAll('.table-wrap')) {
      area.tabIndex=0;
      area.setAttribute('role','region');
      area.setAttribute('aria-label',Array.from(area.querySelectorAll('th'),h=>h.textContent).join(', '));
    }
  }
  regions();
  el('clear').onclick=()=>{reset(); el('file').value=''; el('status').textContent='Local review cleared.';};
  el('file').onchange=async()=>{
    reset();
    const generation=revision, file=el('file').files[0];
    if (!file) return;
    el('file').value='';
    el('status').textContent='Checking the declared family split…';
    try {
      if (!file.size || file.size>PEDIATRIC_BYTES) throw Error('Choose a nonempty JSON file of at most 4 MiB.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      if (generation!==revision) return;
      const report=reviewPediatric(bytes);
      el('result').innerHTML=results(report);
      el('result').hidden=false;
      regions();
      if (report.bands.every(b=>b.withheld)) {
        el('status').textContent='All age groups are withheld. Aggregate export is disabled.';
        return;
      }
      current=report;
      el('export').disabled=false;
      el('status').textContent='No overlap in the declared split. Family identities, permissions and digests are unverified.';
    } catch (err) {
      if (generation!==revision) return;
      reset();
      el('status').textContent=err.message || 'Invalid coverage file.';
    }
  };
  el('export').onclick=()=>{if(current) download('pediatric-coverage.json',JSON.stringify(current,null,2));};
  el('source').onclick=()=>download('chbmit-age-coverage.json',JSON.stringify(source,null,2));
}
