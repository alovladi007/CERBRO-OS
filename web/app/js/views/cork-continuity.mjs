import {$,esc,notice,pageHead,download,metric} from '../ui.mjs';
import {verifiedCorkContinuity,corkContinuityDigest,corkComparison,quietMinute} from '../../../lib/cork-continuity.mjs';

const scopes={primary:'All eligible hours',paired:'People in both groups',first:'First listed hour',
  complete:'All 60 minutes usable',hz200:'200 Hz recordings',hz256:'256 Hz recordings'};
const measures={observed:'Adjacent pairs above expectation',shuffled:'After shuffling seconds',
  observedMinusShuffled:'Observed minus shuffled',level:'Median amplitude'};
const number=x=>x.toLocaleString('en-US');
const score=x=>x.toFixed(3);
const interval=stat=>stat.bootstrap95 ? stat.bootstrap95.map(score).join(' to ') : 'Unavailable';
const options=labels=>Object.entries(labels).map(([value,text])=>'<option value="'+value+'">'+text+'</option>').join('');

function plot(values,unit) {
  const tracks=[['Grade 1',values.grade1],['Grades 2–3',values.grades23],['Difference',values.difference]];
  const extent=tracks.flatMap(([,item])=>[item.value,...(item.bootstrap95||[])]);
  const min=Math.min(0,...extent),max=Math.max(0,...extent),pad=(max-min)*.06 || 1;
  const position=x=>100*(x-min+pad)/(max-min+2*pad)+'%';
  const marks=tracks.map(([label,item])=>{
    const ci=item.bootstrap95,color=label==='Difference'?'var(--accent)':'var(--ink-2)';
    return '<div style="margin:16px 0"><div style="display:flex;flex-wrap:wrap;gap:4px;justify-content:space-between">'+
      '<strong>'+label+' · '+score(item.value)+'</strong><span class="small">95% interval '+interval(item)+'</span></div>'+
      '<svg width="100%" height="24" style="display:block" aria-hidden="true">'+
      '<line y1="12" x2="100%" y2="12" stroke="currentColor" opacity=".14"/>'+
      '<line x1="'+position(0)+'" x2="'+position(0)+'" y1="1" y2="23" stroke="currentColor" stroke-dasharray="3 2"/>'+
      (ci?'<line x1="'+position(ci[0])+'" x2="'+position(ci[1])+'" y1="12" y2="12" stroke="'+color+'" stroke-width="4" stroke-linecap="round"/>':'')+
      '<circle cx="'+position(item.value)+'" cy="12" r="6" fill="'+color+'" stroke="var(--bg-elev)" stroke-width="1.5"/></svg>'+
      (item.undefinedDraws?'<p class="small muted">'+number(item.undefinedDraws)+' resamples lacked support.</p>':'')+'</div>';
  }).join('');
  return '<figure id="cork-plot" style="margin:16px 0"><figcaption><strong>'+unit+'</strong> · Grades 2–3 minus grade 1. '+
    'Dots show means or their difference. Lines show person bootstrap intervals. The dashed mark is zero.</figcaption>'+
    marks+'<div class="small muted" style="display:flex;justify-content:space-between"><span>'+score(min-pad)+
    '</span><span>'+score(max+pad)+'</span></div></figure>';
}

function referenceFrame(s) {
  const format=g=>g.people+' people · '+g.hours+' hours · '+number(g.minutes)+' minutes';
  return '<div class="grid2"><div><h3>Grade 1</h3><p>'+format(s.grade1)+'</p></div>'+
    '<div><h3>Grades 2–3</h3><p>'+format(s.grades23)+'</p></div></div>'+
    '<p class="small">There are '+s.either+' distinct people across both groups. '+s.both+' contributed to both.</p>';
}

function comparison(r,key,measure) {
  const row=corkComparison(r,key,measure),m=row.values;
  const unit=measure==='level'?'Microvolts':'Pairs per minute';
  const notes={
    observed:'We subtract 2.2 random-order pairs from each minute’s observed count. More pairs mean the quiet seconds cluster together.',
    shuffled:'We rearranged seconds once in each minute and counted adjacent pairs above the same expectation. This tests timing while holding the number of quiet seconds fixed.',
    observedMinusShuffled:'The original and shuffled measurements use the same minutes. Their difference is a timing check, without a significance-test interpretation.',
    level:'This comparison uses the median one-second root mean square amplitude per hour. Its scale differs from the timing comparison.'
  };
  const scopeNotes={
    primary:'Each person receives equal weight within each group. We average their eligible hours first. Some people contributed to both groups.',
    paired:'This comparison uses only people who contributed at least one eligible hour to both groups. It averages their within-person differences.',
    first:'Only the smallest original hour number for each person is eligible. We never promote a later hour if the first failed the checks.',
    complete:'All 60 minutes in each contributing hour passed every check.',
    hz200:'The 200 Hz recordings used the mean of C3 and C4 as their original reference.',
    hz256:'The 256 Hz recordings used FCz as their original reference.'
  };
  const support=referenceFrame(row.support);
  if(!m) return '<h3>'+scopes[key]+' · withheld</h3><p>'+scopeNotes[key]+'</p>'+support+
    notice('At least five people are required per sensitivity group. No mean, difference or interval is released for this selection.','warn');
  return '<h3>'+scopes[key]+'</h3><p>'+scopeNotes[key]+'</p>'+support+'<p>'+notes[measure]+'</p>'+
    plot(m,unit)+'<p class="small muted">The 10,000 resamples preserve each person’s hours across all groups. '+
    'An interval requires 9,500 draws with contributors. Its width cannot account for site, reference or grading differences.</p>';
}

function example(length) {
  const {marks,pairs,excess}=quietMinute(length);
  return '<svg width="100%" height="24" aria-hidden="true" style="display:block">'+
    marks.map((q,i)=>'<rect x="'+i*100/60+'%" width="1.3%" y="'+(q?1:9)+'" height="'+(q?22:6)+
      '" fill="'+(q?'var(--accent)':'var(--muted)')+'"/>').join('')+'</svg>'+
    '<p><strong>'+pairs+' adjacent pairs</strong> · '+excess.toFixed(1)+' relative to the random-order expectation. '+
    'The 12 quiet seconds form '+12/length+' '+(length===12?'run':'runs')+' of '+length+' '+(length===1?'second':'seconds')+'.</p>';
}

function signalCoverage(r) {
  const c=r.coverage,q=c.quality,g=r.grade4;
  const field=key=>number(q[key]);
  const level=g.status==='reported'?'Mean excess '+score(g.observed.value)+' pairs per minute, 95% interval '+interval(g.observed)+
    '. '+g.observed.undefinedDraws+' of 10,000 resamples had no contributor.':
    'Estimate withheld because fewer than five people contributed.';
  return '<section class="card" id="cork-coverage"><h2>Which seconds contributed?</h2>'+
    '<div class="metrics">'+metric('People',c.eligible.people+' / '+c.all.people,'At least one eligible hour')+
    metric('Hours',c.eligible.hours+' / '+c.all.hours,'At least 45 usable minutes')+
    metric('Usable seconds',number(c.availableSeconds),'Of '+number(c.seconds)+' recorded')+
    metric('Included minutes',number(c.eligible.minutes),'Of '+number(c.all.hours*60)+' planned')+'</div>'+
    '<p>We rejected '+field('rejected')+' seconds. The checks flagged '+field('rail')+' at a digital limit, '+
    field('flatInput')+' with a constant input and '+field('flatLead')+' with a constant bipolar trace. Flags can overlap. '+
    'The checks can miss artifacts or remove genuine low activity.</p>'+
    '<p>We excluded '+field('invalidMinutes')+' incomplete minutes and '+field('ties')+' minutes with a tie at the quiet cutoff. '+
    'Another '+number(c.all.minutes-c.eligible.minutes)+' minutes came from hours below the 45-minute minimum. '+
    'No transition spans a minute boundary or a missing second.</p>'+
    '<h3>Grade 4 · separate summary</h3><p>'+g.support.people+' people · '+g.support.hours+' hours · '+
    number(g.support.minutes)+' minutes. '+level+'</p><p>We kept the inactive grade separate because its signal could have little temporal contrast.</p></section>';
}

function provenance(r) {
  const digest=(name,value)=>'<p>'+esc(name)+' <code class="review-digest">'+esc(value)+'</code></p>';
  const link=(url,label)=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(label)+'</a>';
  const rates=r.coverage.rates;
  return '<section class="card"><h2>Study design and verification</h2>'+
    '<p>Two experts independently graded each hour, resolving differences together. Their consensus included continuity, amplitude, '+
    'sleep–wake cycling, symmetry and other features. These grades provide no labels for individual seconds and cannot verify suppression. '+
    'This study supports research on measurements only.</p>'+
    '<p>The original researchers selected hours with fewer artifacts. These are separate excerpts from one neonatal unit. '+
    'The measurements cannot establish clinical performance, explain what caused grade differences or show how the signals changed between excerpts.</p>'+
    '<p>'+esc(r.source)+' '+link('https://doi.org/'+r.doi,'Version 2.0')+' · '+
    link('https://creativecommons.org/licenses/by/4.0/',r.license)+' · '+link('https://doi.org/'+r.descriptor,'Data descriptor')+
    '. This analysis derives group measures of clustering, amplitude and uncertainty.</p>'+
    '<details id="cork-checks"><summary>Signal processing and evidence fingerprints</summary>'+
    '<p>We used eight calibrated inputs to form six bipolar differences, F3–C3, C3–O1, C3–T3 and their right-side counterparts. '+
    rates[200].hours+' hours were recorded at 200 Hz and '+rates[256].hours+' at 256 Hz. Each second was processed independently. '+
    'The amplitude is the median across those differences of the root mean square voltage in the 1–30 Hz Fourier bins.</p>'+
    '<p>The standard EDF files contain no separate annotation clock. The check uses header timing, record counts and sample counts. It cannot detect gaps already removed before export.</p>'+
    '<p>The acquisition program streamed the original archive once for analysis and verified its full digest, member checksums, '+
    'timing and linkage to two tables. The offline replay starts from private hourly summaries. The browser checks the aggregate '+
    'fingerprint, counts, support rules and arithmetic. Neither offline check rereads the waveforms.</p>'+
    digest('Study plan',r.protocol)+Object.entries(r.files).map(([name,value])=>digest(name+' SHA-256',value)).join('')+
    digest('Export SHA-256',corkContinuityDigest)+'</details>'+
    '<div class="actions"><button class="btn primary" id="cork-export" type="button">Export full aggregate JSON</button>'+
    '<a class="btn" href="#research-labs/continuity-review">Local continuity review</a></div></section>';
}

export async function renderCorkContinuity(main) {
  let r;
  try {r=await verifiedCorkContinuity();}
  catch {
    main.innerHTML=notice('The Cork EEG summary failed verification. Reopen the complete release.','warn');
    return;
  }
  const d=r.primary.measures.observed.difference;
  main.innerHTML=pageHead('Neurocritical care · Cork NICU','Do quiet seconds cluster together?',
    'We compared 169 one-hour EEG recordings from 53 newborns. In each usable minute we identified the 12 seconds with the lowest amplitude.',
    '<a class="btn" href="#research-labs">Research labs</a>')+
    '<div class="stack" id="cork-review"><section class="card"><h2>Primary difference in adjacent quiet pairs</h2>'+
    '<p class="result-big">'+score(d.value)+' <small>pairs per minute</small></p>'+
    '<p>Grades 2–3 minus grade 1, with a person bootstrap 95% interval of '+interval(d)+' pairs per minute. '+
    'The groups include '+r.primary.support.grades23.people+' and '+r.primary.support.grade1.people+' people respectively, '+
    'with '+r.primary.support.both+' contributing to both.</p>'+
    notice('Quiet is relative to the surrounding minute. The hourly grades describe several background features. '+
      'This analysis cannot measure suppression or classify individual recordings.','warn')+
    '<h3>Try a synthetic minute</h3><p>The tall marks indicate quiet seconds. Their number stays at 12. '+
    'For a random ordering we expect 2.2 adjacent quiet pairs. Longer runs create more pairs even at the same quiet fraction.</p>'+
    '<label class="field">Quiet run duration<select id="cork-run" aria-controls="cork-example">'+
    [1,2,3,4,6,12].map(n=>'<option value="'+n+'"'+(n===3?' selected':'')+'>'+n+' '+(n===1?'second':'seconds')+'</option>').join('')+
    '</select></label><div id="cork-example" role="status"></div></section>'+
    '<section class="card"><h2>Inspect the recorded evidence</h2>'+
    '<p>The primary comparison gives each person equal weight within a group. It requires at least ten people per group. '+
    'Choose all eligible hours to inspect the timing and amplitude controls.</p>'+
    '<div class="grid2"><label class="field">Included recordings<select id="cork-scope" aria-controls="cork-result">'+
    options(scopes)+'</select></label><label class="field">Measurement<select id="cork-measure" aria-controls="cork-result">'+
    options(measures)+'</select></label></div><div id="cork-result"></div><p class="small muted" id="cork-status" role="status"></p></section>'+
    '<section class="card" id="cork-choice" style="overflow-wrap:anywhere"></section>'+
    signalCoverage(r)+provenance(r)+'</div>';
  const root=$('#cork-review',main),scope=$('#cork-scope',root),measure=$('#cork-measure',root),run=$('#cork-run',root);
  function refresh() {
    measure.disabled=scope.value!=='primary';
    if(measure.disabled) measure.value='observed';
    const x=corkComparison(r,scope.value,measure.value);
    $('#cork-result',root).innerHTML=comparison(r,scope.value,measure.value);
    $('#cork-status',root).textContent=scopes[scope.value]+' · '+measures[measure.value]+' · '+
      (x.values?'Difference '+score(x.values.difference.value)+(measure.value==='level'?' µV':' pairs per minute'):'Withheld');
  }
  run.onchange=()=>{$('#cork-example',root).innerHTML=example(Number(run.value));};
  scope.onchange=measure.onchange=refresh;
  $('#cork-export',root).onclick=()=>download('Cerebro-Cork-Continuity.json',JSON.stringify(r));
  run.onchange();
  refresh();
  const followup=$('#cork-choice',root);
  try {
    const {mountHourChoice}=await import('./cork-hour-choice.mjs');
    await mountHourChoice(followup,r);
  } catch {
    followup.innerHTML=notice('The single-hour comparison could not be verified. The earlier study remains available.','warn');
  }
}
