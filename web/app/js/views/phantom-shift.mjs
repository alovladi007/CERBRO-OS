import { $, pageHead, metric, table, download, notice } from '../ui.mjs';
import { readPhantomShift } from '../../../lib/phantom-shift-evidence.mjs';
import { WALKING_BYTES, auditWalkingTransfer } from '../../../lib/phantom-shift-audit.mjs';

import {readSteps,auditWalkingSteps} from '../../../lib/phantom-steps.mjs';

const number = x=>x.toLocaleString('en-US');
const percent = (n,d)=>(100*n/d).toFixed(2)+'%';
const uv = x=>x.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+' µV';
const families = {
  step:['Offset step','Add 100 µV to one channel. Only that channel must cross its DC limit.'],
  swap:['Channel swap','Exchange the fluctuations of two outputs, preserving each channel’s own startup mean.'],
  delay:['Timing delay','Replace one output with its value 16 samples earlier (31.25 ms). No circular wrapping.'],
  gain:['Gain change','Scale fluctuations about one channel’s startup mean by 1.5.'],
  flat:['Flat channel','Hold one output at its startup mean.'],
};

function scrolling(root) {
  for (const panel of root.querySelectorAll('.table-wrap')) {
    panel.tabIndex=0;
    panel.setAttribute('role','region');
    panel.setAttribute('aria-label',panel.querySelector('th').textContent+' comparison');
  }
}

function overview(r) {
  const {raw,adjusted} = r.transfer.Walking, {stress:s} = r;
  return '<section class="card"><div class="eyebrow">Measured phantom signals · OpenNeuro ds004784</div>' +
    '<h2>Startup correction reduced error and hid persistent bias</h2>' +
    '<div class="metrics">'+metric('Walking · raw RMSE',uv(raw.rmseUv),'Seconds 5–30') +
    metric('After correction',uv(adjusted.rmseUv),'Fixed five-second startup estimate') +
    metric('Still over adjusted limits',percent(adjusted.excess,r.comparisonSamplesPerCondition),
      number(adjusted.excess)+' of '+number(r.comparisonSamplesPerCondition)+' measurements') +
    metric('Offset steps isolated',s.families.step.exact+' of '+s.families.step.windows,'Injected five-second windows')+'</div>' +
    notice('Every unmodified Walking window triggered an offset flag. A +100 µV bias present from startup disappeared after correction. '+
      'These results cannot identify hardware failure or qualify a physical device.','warn') +
    '<p>Brain supplied the fit. Only Eyes set the limits. Walking tested transfer on a previously studied recording. ' +
    'All three 30-second segments share one programmed waveform. The digital changes below reuse Walking.</p></section>';
}

function transferCard() {
  return '<section class="card"><h2>Compare measured conditions</h2>' +
    '<p>For each output the correction subtracts its average prediction error over the first five seconds. ' +
    'Both procedures use the remaining 25 seconds. Each uses its own 99th-percentile absolute-error limit from Eyes.</p>' +
    '<label class="field">Condition<select id="ps-condition"><option>Walking</option><option>Eyes</option><option>Brain</option></select></label>' +
    '<div id="ps-transfer"></div></section>';
}

function transferView(panel,r,name) {
  const x = r.transfer[name];
  const note = {
    Walking:'Walking is a transfer check on the same phantom. The original full-length replay exceeded every original limit.',
    Eyes:'These data set both limit sets. The 1% excess rate here follows from the choice of percentile.',
    Brain:'The original fit used Brain. Startup correction increased the root mean squared error here.',
  };
  const max = r.comparisonSamplesPerCondition/5;
  const bars = (a,b)=>'<svg width="150" height="18" viewBox="0 0 150 18" aria-hidden="true">' +
    '<rect width="150" height="18" fill="currentColor" opacity=".08"/>' +
    '<rect y="1" width="'+150*a/max+'" height="6" fill="currentColor" opacity=".52"/>' +
    '<rect y="11" width="'+150*b/max+'" height="6" fill="currentColor"/></svg>';
  panel.innerHTML = '<p id="ps-interpretation" role="status">'+note[name]+'</p>' +
    '<div class="metrics">'+metric('Root mean squared error',uv(x.raw.rmseUv),'Before correction')+
    metric('Adjusted RMSE',uv(x.adjusted.rmseUv),'After correction') +
    metric('Raw excesses',number(x.raw.excess),percent(x.raw.excess,r.comparisonSamplesPerCondition)) +
    metric('Adjusted excesses',number(x.adjusted.excess),percent(x.adjusted.excess,r.comparisonSamplesPerCondition))+'</div>' +
    table(['Output','Startup offset','Raw limit','Adjusted limit','Adjusted RMSE','Adjusted excesses'],
      r.channels.map((label,i)=>[label,uv(x.startupOffsetUv[i]),uv(r.limits.rawUv[i]),uv(r.limits.adjustedUv[i]),
        uv(x.adjusted.channelRmseUv[i]),number(x.adjusted.channelExcess[i])+' / 12,800']),{numeric:[1,2,3,4,5]}) +
    '<details id="ps-windows"><summary>Inspect the five measurement windows</summary>' +
    '<p>Each window contains '+number(max)+' channel measurements. Top bars show raw excesses and bottom bars show adjusted excesses, ' +
    'on the same scale from zero to all measurements.</p>' +
    table(['Time','Raw count','Adjusted count','Adjusted RMSE','Over limit'],
      x.raw.windowExcess.map((n,i)=>[(i+1)*5+'–'+(i+2)*5+' s',number(n),number(x.adjusted.windowExcess[i]),
        uv(x.adjusted.windowRmseUv[i]),bars(n,x.adjusted.windowExcess[i])]),{numeric:[1,2,3]}) +
    '</details>';
  scrolling(panel);
}

function faultCard(r) {
  const s = r.stress;
  const dynamic = Object.entries(s.families).filter(([name])=>name!=='step').map(([,item])=>item);
  const total = key=>dynamic.reduce((n,f)=>n+f[key],0);
  return '<section class="card"><h2>Identify controlled changes</h2>' +
    '<p>The shape test localized the exact change and affected channels in '+total('exact')+' of '+total('windows')+
    ' constructed windows. The offset test isolated zero of '+s.families.step.windows+' step windows. ' +
    'The tested transformations were also the candidate shapes, and the same recording was copied for every trial.</p>' +
    '<label class="field">Digital change<select id="ps-family">'+Object.entries(families).map(([name,[label]])=>
      '<option value="'+name+'">'+label+'</option>').join('')+'</select></label>' +
    '<div id="ps-family-result"></div>' +
    '<details id="ps-controls"><summary>Inspect the unchanged and persistent-offset controls</summary>' +
    '<p>The DC test evaluates the window’s average residual after startup correction. The shape test subtracts each window mean. ' +
    'Unmodified Walking produced '+s.unmodified.dc+' DC flags and '+s.unmodified.shape+' shape flags across five windows.</p>' +
    table(['Window start','Shape flag','Outputs over DC limit'],s.unmodified.byWindow.map(w=>
      [w.startSeconds+' s',w.shape==='none' ? 'None' : w.shape,w.dc.join(', ') || 'None'])) +
    '<p>All '+s.unchangedOutsideWindows+' pre-change and recovery comparisons matched unmodified Walking. ' +
    'So did all five sham windows and '+s.unchangedPersistentBiasWindows+' comparisons after adding +100 µV from the start. ' +
    'The correction removes a constant bias before scoring.</p></details></section>';
}

function familyView(panel,r,key) {
  const x = r.stress.families[key];
  panel.innerHTML = '<p role="status">'+families[key][1]+' The change runs from second 10 up to second 25.</p>' +
    '<div class="metrics">'+metric('Exact localization',x.exact+' of '+x.windows,x.scenarios+' scenarios × 3 windows') +
    metric('Wrong channels',x.wrongChannels,x.wrongClass+' wrong class · '+x.missed+' missed flags') +
    metric('Shape flags',x.shape,'Window mean removed') +
    metric('DC flags',x.dc,x.both+' simultaneous shape flags')+'</div>' +
    '<p>'+(key==='step' ? 'The DC test flagged other channels too, preventing isolated attribution.' :
      'A correct result requires the exact change and channels. Concurrent DC flags also occurred without any injection.')+'</p>';
}

function stepCard(r) {
  const x=r.primary, u=r.unmodified;
  return '<section class="card" id="ps-steps"><div class="eyebrow">Follow-up · signed voltage changes</div>'+
    '<h2>Accurate timing came with hundreds of extra detections</h2>'+
    '<p>The primary test added +100 µV to each output separately between seconds 10 and 25. '+
    'Comparing adjacent quarter-second means located both ends of every step at the right sample. '+
    'It also flagged changes throughout the unmodified recording.</p>'+
    '<div class="metrics">'+metric('Primary edges matched',x.matched+' of '+x.edges,'Across four digital copies')+
    metric('Extra detections',number(x.extra),'Across those four copies')+
    metric('Unmodified Walking',number(u.detections),'One 30-second recording')+'</div>'+
    '<label class="field">Step magnitude<select id="ps-magnitude">'+
    Object.keys(r.byMagnitudeUv).map(v=>'<option value="'+v+'">±'+v+' µV</option>').join('')+'</select></label>'+
    '<div id="ps-edges" role="status"></div>'+
    '<details><summary>How specific was the rule?</summary>'+
    '<p>Each magnitude used the same signal, four possible channels, two signs and three timing patterns. An edge had to match '+
    'the sign and channel within 125 ms. Limits came from the maximum change in the Eyes recording. '+
    'All 18 comparison copies had detections. Unchanged channels already had detections, so these counts cannot identify a response to the added change.</p>'+
    table(['Other change','Copies flagged','Detections'],Object.entries(r.otherChanges).map(([key,v])=>
      [families[key][0],v.flagged+' of '+v.scenarios,number(v.detections)]),{numeric:[1,2]})+
    table(['Channel','Eyes limit','Unmodified detections'],r.channels.map((label,i)=>
      [label,uv(r.thresholdUv[i]),u.perChannel[i]]),{numeric:[1,2]})+
    '<p>A constant offset from the start left the results unchanged. These tests reused one Walking excerpt. '+
    'They cannot identify a physical failure or estimate performance on another device.</p></details>'+
    '<button class="btn small" id="ps-steps-export">Export step results</button></section>';
}

function stepView(panel, group) {
  const maximum=1000*group.maxErrorSamples/512;
  panel.innerHTML='<p>Across '+group.scenarios+' digital copies, '+group.matched+' of '+group.edges+' edges matched. '+
    'The largest timing error among matches was '+Number(maximum.toFixed(2))+' ms.</p>'+
    '<p><strong>'+number(group.extra)+' extra detections</strong> · '+group.clean+
    ' copies had both correct edges without extras.</p>';
}

function verificationCard(r,digest) {
  return '<section class="card"><h2>Verify Walking on this device</h2>' +
    '<p>The bundled aggregate passed its digest and arithmetic checks. To reproduce the transfer calculation, select the original ' +
    '<code>Walking.npz</code> from the replay kit. This checks the original file hash, applies the published Brain fit and frozen Eyes limits, ' +
    'then reruns the 22 digital changes, five controls and the separate step study when available. It cannot independently refit Brain or retune Eyes.</p>' +
    '<label class="field">Walking recording<input type="file" id="ps-file" accept=".npz"></label>' +
    '<p class="small muted">File contents stay in this tab. The app saves no local samples or new project runs.</p>' +
    '<p role="status" id="ps-status"></p><div class="actions"><button class="btn" id="ps-clear">Cancel and clear</button>' +
    '<button class="btn primary" id="ps-export">Export published aggregate</button></div>' +
    '<details id="ps-method"><summary>Study design, sources and verification</summary>' +
    '<p>The model maps ten programmed brain sources to four measured outputs with a linear fit and intercept. ' +
    'The '+number(r.measuredSamples)+' measured samples span three 30-second conditions at 512 Hz. ' +
    'Replaying faults adds no measurements. A usable startup period and a synchronized reference are assumed.</p>' +
    '<p>The 18 shape templates compete by improvement in mean squared error across affected outputs. The best score must exceed ' +
    r.limits.shapeUvSquared+' µV², selected on Eyes. The DC limit for each output is its largest absolute adjusted window mean in Eyes. ' +
    'Both tests skip the first 16 samples of each five-second window for common delay support.</p>' +
    '<p>The observations share channels, time and a programmed source. No independent device or uncertainty estimate is available. ' +
    'Serial number, firmware, external reference and approved tolerances remain unverified.</p>' +
    '<p>Downey RJ and Ferris DP. <a href="https://doi.org/10.18112/openneuro.ds004784.v1.0.4" rel="noreferrer">OpenNeuro ds004784 v1.0.4</a> ' +
    '(CC0). <a href="https://doi.org/10.3390/s23198214" rel="noreferrer">Sensors 2023, 23, 8214</a>.</p>' +
    '<p>Protocol commit <code style="overflow-wrap:anywhere">'+r.protocolCommit+'</code></p>' +
    '<p>Aggregate SHA-256 <code style="overflow-wrap:anywhere">'+digest+'</code></p>' +
    '<label class="field">Check the original transfer JSON<input id="ps-report" type="file" accept=".json,application/json"></label>' +
    '<p id="ps-report-status" role="status"></p></details></section>';
}

function wire(root,evidence,steps) {
  const el = name=>$('#ps-'+name,root);
  const showTransfer = () => transferView(el('transfer'),evidence.report,el('condition').value);
  const showFamily = () => familyView(el('family-result'),evidence.report,el('family').value);
  el('condition').onchange = showTransfer;
  el('family').onchange = showFamily;
  if (steps) {
    el('magnitude').onchange=()=>stepView(el('edges'),steps.report.byMagnitudeUv[el('magnitude').value]);
    el('magnitude').onchange();
    el('steps-export').onclick=()=>download('PHANTOM-STEPS-RESULTS.json',steps.text);
  }
  showTransfer();
  showFamily();
  scrolling(root);
  let active=null, generation=0;
  el('export').onclick = () => download('PHANTOM-SHIFT-RESULTS.json',evidence.text);
  el('clear').onclick = () => {
    active?.abort();
    active=null;
    generation++;
    el('file').value=el('report').value='';
    el('status').textContent='Local verification cleared.';
    el('report-status').textContent='';
  };
  el('file').onchange = async () => {
    active?.abort();
    const file=el('file').files[0], status=el('status');
    el('file').value='';
    if (!file) { status.textContent=''; return; }
    active=new AbortController();
    const task=active;
    status.textContent='Checking the original Walking recording…';
    try {
      if (file.size!==WALKING_BYTES) throw Error('Choose the original Walking.npz from the public replay kit.');
      const bytes=await file.arrayBuffer();
      const result=await auditWalkingTransfer(bytes,{signal:task.signal,onProgress(done,total) {
        if (!root.isConnected) task.abort();
        if (!task.signal.aborted) status.textContent='Checking digital changes and controls · '+done+' of '+total;
      }});
      let followUp='';
      if (steps) {
        const audit=await auditWalkingSteps(bytes,{signal:task.signal,onProgress(done,total) {
          if (!root.isConnected) task.abort();
          if (!task.signal.aborted) status.textContent='Checking signed steps · '+done+' of '+total;
        }});
        followUp=' Also reproduced '+audit.scenarios+' signed step scenarios with '+number(audit.extra)+' extra detections.';
      }
      if (!task.signal.aborted) status.textContent='Walking verified locally. '+number(result.adjustedExcess)+
        ' adjusted excesses. All '+result.scenarios+' digital changes and '+result.controls+' controls reproduced.'+followUp;
    } catch (err) {
      if (!task.signal.aborted) status.textContent=err.message || 'Local verification failed.';
    } finally {
      if (task===active) active=null;
    }
  };
  el('report').onchange = async () => {
    const file=el('report').files[0], current=++generation, status=el('report-status');
    el('report').value='';
    status.textContent='';
    if (!file) return;
    try {
      if (file.size!==evidence.text.length) throw Error('Size mismatch');
      const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      await readPhantomShift(raw);
      if (current===generation) status.textContent='Exact published aggregate verified.';
    } catch {
      if (current===generation) status.textContent='The selected bytes differ from the published aggregate.';
    }
  };
}

export async function render(main) {
  main.innerHTML=pageHead('Engineering','Phantom transfer checks',
    'Compare changes in signal shape and baseline across a physical head phantom and controlled digital copies.',
    '<a class="btn" href="#phantom-replay">Original replay</a>')+
    '<div class="stack" id="ps-shift"><p role="status">Verifying the published study…</p></div>';
  const root=$('#ps-shift',main);
  let evidence;
  try { evidence=await readPhantomShift(); }
  catch (err) { root.textContent=err.message || 'The published study could not be verified.'; return; }
  if (!root.isConnected) return;
  const r=evidence.report;
  const steps=await readSteps().catch(()=>null);
  if (!root.isConnected) return;
  root.innerHTML=overview(r)+transferCard()+faultCard(r)+
    (steps?stepCard(steps.report):notice('The follow-up step report failed verification. Only the original transfer checks are available.','warn'))+
    verificationCard(r,evidence.sha256);
  wire(root,evidence,steps);
}
