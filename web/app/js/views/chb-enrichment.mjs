import { $, pageHead, metric, table, download, notice } from '../ui.mjs';
import { readCHBEnrichment } from '../../../lib/chb-enrichment.mjs';

const count=x=>x.toLocaleString('en-US',{maximumFractionDigits:2});
const percent=(x,digits=2)=>(100*x).toFixed(digits)+'%';
const rate=x=>x.toFixed(4);
const signed=x=>(x>0 ? '+' : '−')+Math.abs(x).toFixed(5);
const range=(interval,format)=>interval.map(format).join(' to ');
const names={
  eligible:'All eligible files',
  uniformPairs:'Two random files per person',
  balancedPairs:'Random positive and negative',
  observed:'First positive and negative',
};
const steps={
  netDifference:['Benchmark vs all eligible files','This is the total difference in annotated events per recorded file-clock hour.'],
  fileAllocation:['Assign two files per person','This gives everyone the same file count. Durations and numbers of events can still differ.'],
  eventPairing:['Require an event-positive file','The second rule requires a positive and a negative from every person. That choice accounts for most of the enrichment.'],
  firstInList:['Take the first eligible pair','Taking the first eligible files in release order reduced the gap compared with drawing a random positive and negative.'],
};

function intro(r) {
  const {designs:d,observedFractions:f,contrast:c}=r;
  return '<section class="card"><div class="eyebrow">Public annotation inventory · CHB-MIT 1.0.0</div>' +
    '<h2>Requiring an event in every pair changed the sample</h2>' +
    '<p>The detector benchmark used one file with annotated events and one without for each of '+
    r.people+' people. We compared those files with the eligible recordings for the same people.</p>' +
    '<div class="metrics">' +
    metric('Event density',c.rateRatio.estimate.toFixed(2)+'×','Benchmark vs eligible file time') +
    metric('File time selected',percent(f.seconds),count(d.observed.seconds)+' of '+count(d.eligible.seconds)+' seconds') +
    metric('Events selected',percent(f.events),d.observed.events+' of '+d.eligible.events+' annotated events') +
    metric('Files selected',percent(f.files),d.observed.files+' of '+d.eligible.files+' eligible files') + '</div>' +
    '<p>Resampling participants gave a 95% interval of '+range(c.rateRatio.mixInterval95,x=>x.toFixed(3)+'×')+
    ' for the event density ratio. The comparison uses the recording durations in the summaries. Only the benchmark files have verified signal durations here.</p>' +
    notice('This audit examines how recordings were selected. The detector did not evaluate the remaining '+
      r.missing.files+' files. No clinical or routine monitoring performance can be inferred.','warn')+'</section>';
}

function designCard(r) {
  const effects=['fileAllocation','eventPairing','firstInList','netDifference'];
  return '<section class="card"><h2>Separate the selection effects</h2>' +
    '<label class="field">Comparison<select id="ce-step">'+Object.entries(steps).map(([key,[name]])=>
      '<option value="'+key+'">'+name+'</option>').join('')+'</select></label>' +
    '<div id="ce-comparison"></div>' +
    '<details id="ce-accounting"><summary>Inspect all four designs and their denominators</summary>'+
    table(['Selection rule','Files','Positive files','Events','Seconds','Events/hour'],Object.entries(names).map(([key,name])=>{
      const d=r.designs[key];
      return [name,count(d.files),count(d.positiveFiles),count(d.events),count(d.seconds),rate(d.eventsPerHour)];
    }),{numeric:[1,2,3,4,5]})+
    '<p>The two random rows contain expected counts. Fractional values arise by averaging over all possible pairs. '+
    'Each rate divides the expected total events by expected total file hours. First means first in the published list.</p>'+
    table(['Ordered change','Events/hour','95% participant interval'],effects.map(key=>
      [steps[key][0],signed(r.contrast[key].estimate),range(r.contrast[key].mixInterval95,signed)]),{numeric:[1,2]})+
    '<p>These three ordered changes sum to the total before rounding. Their intervals cannot be added. '+
    'Changing the order of the comparison could change the individual contributions.</p></details></section>';
}

function compareView(panel,evidence,key) {
  const {from,to,estimate,mixInterval95}=evidence.compare(key);
  const rows=[from,to].map(name=>{
    const d=evidence.report.designs[name], [low,high]=d.mixInterval95;
    const x=n=>6+288*n/.7;
    return '<p><strong>'+names[name]+'</strong> · '+rate(d.eventsPerHour)+' events/hour<br>'+
      '<span class="small muted">95% interval '+range(d.mixInterval95,rate)+'</span></p>'+
      '<svg aria-hidden="true" width="100%" height="26" viewBox="0 0 300 26" preserveAspectRatio="none">'+
      '<path d="M6 13 H294" stroke="currentColor" stroke-width="1" opacity=".25"/>'+
      '<path d="M'+x(low)+' 13 H'+x(high)+'" stroke="currentColor" stroke-width="6" opacity=".5"/>'+
      '<path d="M'+x(d.eventsPerHour)+' 3 v20" stroke="currentColor" stroke-width="3"/></svg>';
  });
  panel.innerHTML='<div class="metrics">'+metric('Change in events per hour',signed(estimate),'Second rule minus first')+
    metric('95% participant interval',range(mixInterval95,signed),'10,000 paired draws')+'</div>'+
    '<p role="status">'+steps[key][1]+'</p>'+rows.join('')+
    '<p class="small muted">The vertical mark shows each rate. The horizontal bar shows variation when whole people are resampled. '+
    'Both plots run from 0 to 0.7 events per hour. The change uses the same people in both rules.</p>';
}

function drawCard(r) {
  return '<section class="card"><h2>How often would random pairs contain at least '+r.designs.observed.events+' events?</h2>'+
    '<p>Keep all '+r.people+' people and draw two distinct files per person. Change the pairing rule to see the exact distribution of event counts.</p>'+
    '<label class="field">Random selection<select id="ce-pairing"><option value="uniformPairs">Any two different files</option>'+
    '<option value="balancedPairs">One with events and one without</option></select></label>'+
    '<div id="ce-distribution"></div>'+
    '<p>These probabilities come from counting possible pairs within each person and combining the counts across people. '+
    'This range varies the files while keeping the people fixed. The actual benchmark used a deterministic rule, so these probabilities carry no significance test.</p></section>';
}

function showDistribution(panel,r,key) {
  const d=r.designs[key].eventCountDesign;
  const probability=percent(d.probabilityAtLeastObserved);
  panel.innerHTML='<div class="metrics">'+metric('Probability of at least '+r.designs.observed.events+' events',probability,names[key])+
    metric('Median event count',d.median,'Central 95% range '+d.interval95.join(' to '))+
    metric('Possible totals',d.minimum+' to '+d.maximum,d.distinctTotals+' distinct event counts')+'</div>'+
    '<progress aria-label="Probability of at least '+r.designs.observed.events+' events" max="1" value="'+d.probabilityAtLeastObserved+
    '" style="width:100%">'+probability+'</progress>';
}

function boundsCard({report:r,evaluation:e}) {
  const b=r.performanceOuterBounds;
  return '<section class="card"><h2>What remains unknown?</h2>'+
    '<p>Of '+e.events+' evaluated events, '+e.matched+' matched and '+e.missed+' were missed. The other '+
    r.missing.events+' annotated events have no detector result. Their recordings also have no observed alarm counts.</p>'+
    table(['Measure','Selected files','Outer bounds over eligible files'],[
      ['Event sensitivity',percent(e.sensitivity),range(b.sensitivity,x=>percent(x,3))],
      ['Alarm precision',percent(e.precision),range(b.precision,x=>percent(x,5))],
      ['False alarms/hour',e.falseAlarmsPerHour.toFixed(3),range(b.falseAlarmsPerHour,x=>x.toFixed(3))],
    ],{numeric:[1,2]})+
    notice('These conditional extremes have no confidence level. They need not be jointly achievable or realistic. '+
      'They assume the remaining file durations and annotations are complete.','warn')+
    '<details id="ce-requirements"><summary>Check what a sensitivity target would require</summary>'+
    '<p>Choose a whole percentage. The calculation counts how many additional matches a target would need across all '+
    r.designs.eligible.events+' annotated events. It assigns no outcomes to unreviewed files.</p>'+
    '<label class="field">Minimum sensitivity (%)<input type="number" inputmode="numeric" min="0" max="100" step="1" value="90" id="ce-target"></label>'+
    '<p id="ce-feasibility" role="status"></p>'+
    '<p>The first alarm cannot begin before second 63. Merging overlapping and touching alarms leaves at least six seconds between distinct starts. '+
    'Summing those structural limits allows up to '+count(b.additionalAlarmCap)+' more alarms. This explains the very wide upper bound on false alarms.</p></details></section>';
}

function feasibility(node,evidence,percentValue) {
  try {
    const {minimumTotal,needed,cap,status}=evidence.minimumMatches(percentValue);
    const reading=status==='excluded' ? 'The known misses rule this target out.' :
      status==='unknown' ? 'The available evidence cannot establish whether the target is met.' :
        'Existing matches already cover this low threshold.';
    node.textContent=percentValue+'% requires at least '+minimumTotal+' matches in total and '+needed+
      ' additional matches. At most '+cap+' more matches are possible. '+reading;
  } catch (error) { node.textContent=error.message; }
}

function sourceCard({report:r,sha256}) {
  return '<section class="card"><h2>Verify the analysis</h2>'+
    '<p>The app checked both the sampling result and the original signal aggregate against their published SHA-256 digests. '+
    'The export contains only the sampling study. The target above is a local arithmetic check.</p>'+
    '<button class="btn" id="ce-export">Export sampling study</button>'+
    '<details id="ce-source"><summary>Methods and data source</summary>'+
    '<p>The secondary protocol was fixed after the original results were known. We retained the same person groups and eligible files, including the original handling of a returning participant. '+
    'Paired percentiles resample the same 15 people with replacement. Exact event-count distributions assume independent pair draws across people.</p>'+
    '<p>Guttag J. (2010), <a href="https://doi.org/10.13026/C2K01R" rel="noreferrer">CHB-MIT Scalp EEG Database 1.0.0</a>, PhysioNet. '+
    '<a href="https://physionet.org/content/chbmit/view-license/1.0.0/" rel="noreferrer">Open Data Commons Attribution License 1.0</a>.</p>'+
    '<p>Protocol commit <code style="overflow-wrap:anywhere">'+r.protocolCommit+'</code></p>'+
    '<p>Sampling aggregate SHA-256 <code style="overflow-wrap:anywhere">'+sha256+'</code></p>'+
    '<p>Signal aggregate SHA-256 <code style="overflow-wrap:anywhere">'+r.signalAggregateSha256+'</code></p></details></section>';
}

export async function renderCHBEnrichment(main) {
  main.innerHTML=pageHead('Research / Epilepsy','How file selection changes an EEG benchmark',
    'Compare the same participants under four file-selection rules.',
    '<a class="btn" href="#research-labs/event-review">Review seizure events</a>')+
    '<div class="stack" id="ce-audit"><p role="status">Checking the two study aggregates…</p></div>';
  const root=$('#ce-audit',main), el=id=>$('#ce-'+id,root);
  let evidence;
  try { evidence=await readCHBEnrichment(); }
  catch (error) { root.textContent=error.message || 'Study verification failed.'; return; }
  if (!root.isConnected) return;
  const r=evidence.report;
  root.innerHTML=intro(r)+designCard(r)+drawCard(r)+boundsCard(evidence)+sourceCard(evidence);
  for (const region of root.querySelectorAll('.table-wrap')) {
    region.tabIndex=0;
    region.setAttribute('role','region');
    region.setAttribute('aria-label',region.querySelector('th').textContent+' comparison');
  }
  const comparison=()=>compareView(el('comparison'),evidence,el('step').value);
  const pairing=()=>showDistribution(el('distribution'),r,el('pairing').value);
  const target=()=>feasibility(el('feasibility'),evidence,el('target').valueAsNumber);
  el('step').onchange=comparison;
  el('pairing').onchange=pairing;
  el('target').oninput=target;
  el('export').onclick=()=>download('CHB-ENRICHMENT-RESULTS.json',evidence.text);
  comparison();
  pairing();
  target();
}
