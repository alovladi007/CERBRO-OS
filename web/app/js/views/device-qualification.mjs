import { $, pageHead, notice, metric, table, esc, download, icon } from '../ui.mjs';
import {
  freezeDevice, qualifyDevice, forgetDevice, verifyDeviceReceipt
} from '../../../lib/device-qualification.mjs';

const docs='https://github.com/alovladi007/CERBRO-OS/blob/9cf0e01986c94999cc0db8288c3d737f1beb63c7/docs/DEVICE-QUALIFICATION.md';
const ids=['registration','runs','receipt'];
const numbers=value=>value==null?'—':Number(value.toPrecision(7)).toString().replace('-','−');
const fmtRange=range=>range.map(numbers).join(' to ');
const verdict=row=>row.withinLimits===null?'Unscored':row.withinLimits?'Within limits':'Outside limits';
const origin=kind=>kind==='synthetic'?'Synthetic inputs':'Operator-declared bench inputs';
const count=n=>n.toLocaleString('en-US');
const byteLimit=id=>id==='receipt'?512*1024:16*1024*1024;

export function blankBenchInputs() {
  const equipment={
    device:{model:'',serial:'',firmware:''},
    reference:{model:'',serial:'',firmware:'',certificate:'',calibratedAt:'',expiresAt:''},
    settings:{sampleHz:null,referenceUnit:'',measuredUnit:'',gain:null,filters:'',montage:''}
  };
  const stream=()=>({channels:[''],unit:'',rows:[[null,null]]});
  const acquisition=()=>({session:'',operator:'',startedAt:'',sourceSha256:'',
    equipment:structuredClone(equipment),reference:stream(),measured:stream(),markers:[['',null,null]]});
  const plan={origin:'',approvedAt:'',limitSource:'',equipment,minSamples:null,
    channels:[{reference:'',measured:'',peakUv:null,rmsUv:null,trendUvPerSecond:null,
      minCalibrationSpanUv:null,minSpanFraction:null,gainRange:[null,null],maxOffsetUv:null}],
    timingLimits:{maxStepErrorMs:null,maxPairSkewMs:null,maxClockPpm:null,
      maxTriggerDelayMs:null,maxTriggerResidualMs:null,minMarkerCoverage:null}};
  return {registration:{schema:'cerebro-bench-private-v1',plan,calibration:acquisition(),
    validation:acquisition(),frozenAt:''},runs:[acquisition()]};
}

const ruleNames={
  'sample-count':'unequal sample counts','sample-budget':'insufficient samples','sample-skew':'sample skew',
  'reference-step':'reference sample spacing','measured-step':'device sample spacing',
  'reference-period':'reference period','measured-period':'device period',
  'marker-coverage':'marker coverage','marker-drift':'marker drift','trigger-delay':'trigger delay',
  'trigger-residual':'trigger timing residual','calibration-span':'calibration span',
  'positive-trend':'rising residual','negative-trend':'falling residual',
  range:'outside calibrated range',excitation:'insufficient reference span',peak:'peak error',
  rms:'RMS error',gain:'gain',offset:'offset',calibration:'calibration',validation:'validation',
  'duplicate-measured-content':'identical measured values'
};
const rules=items=>items.map(key=>esc(ruleNames[key]??key)).join(', ')||'None';
const statusText={
  'single-session':'One later acquisition. A repeat is needed to assess recurrence.',
  'same-team-repeat':'Same-team repeat. The second operator code was used in an earlier phase.',
  'different-operator-declared':'Different operator declared. Operator identity and independence remain unverified.',
  'duplicate-measured-content':'Measured values match an earlier acquisition. A separate repeat has not been established.'
};
const patterns={
  'single-session':'Single session','no-exceedance':'Both sessions within limits',
  'first-only':'Only the first session exceeded a limit','repeat-only':'Only the repeat exceeded a limit',
  'different-criteria':'Different limits exceeded','same-criterion-exceeded':'A limit was exceeded in both sessions'
};

function inputPanel(id,label) {
  return `<div class="review-sign">
    <label class="field">${label} · JSON
      <input id="dq-${id}" type="file" accept=".json,application/json" autocomplete="off">
    </label>
    <details id="dq-${id}-edit"><summary>Paste JSON instead</summary>
      <label class="field">Private ${label.toLowerCase()}
        <textarea class="code" id="dq-${id}-json" rows="7" maxlength="${byteLimit(id)}"
          spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off"></textarea>
      </label>
      <p class="small muted">Typing here clears the file selection. Selecting a file clears the pasted text.</p>
    </details>
  </div>`;
}

const page=()=>pageHead('Engineering / Private bench review','Device qualification',
  'Check a frozen calibration against one or two later acquisitions from the same instrument. Review timing and signal failures separately.',
  '<a class="btn" href="#twin-registry">Twin registry</a><button type="button" class="btn" id="dq-clear">Clear private inputs</button>')+
  `<div class="stack" id="dq-work">
    ${notice('<strong>Bench data only.</strong> No equipment has been independently verified. Inputs stay in this view until cleared or closed. The workflow creates no project history. Keep source files under lab control.','warn')}
    <section class="card">
      <h2>Prepare the private records</h2>
      <p>Start with the two blank JSON outlines or bring completed records. No acceptance limits are supplied.
        Use separate calibration and validation sessions, followed by a later test.</p>
      <div class="actions">
        <button type="button" class="btn small" id="dq-registration-template">${icon('download',14)} Blank registration</button>
        <button type="button" class="btn small" id="dq-runs-template">${icon('download',14)} Blank session list</button>
        <a href="${docs}" rel="noreferrer" target="_blank">Full input contract</a>
      </div>
      <details id="dq-guide" class="method-note"><summary>How to fill in the outlines</summary>
        <p>Set <code>origin</code> to <code>synthetic</code> or <code>operator-declared-bench</code>. Replace every blank and null.
          Use UTC times with milliseconds. Enter the original device and reference details separately for every acquisition.
          Supply the source file or session manifest SHA-256 in lowercase.</p>
        <p>Repeat the channel mapping for each signal. Declare the gain range, offset, peak, RMS and trend limits
          before calibration. Use V, mV or µV. Signal limits use microvolts. Both clocks must use the same nominal sample rate.</p>
        <p>Each row starts with elapsed milliseconds followed by readings in that stream’s channel order.
          Provide at least three increasing marker triples with a unique event code, reference milliseconds and device milliseconds.
          For a repeat, append a second complete acquisition to the session list.</p>
      </details>
    </section>
    <section class="card">
      <div class="grid2">
        <div><div class="eyebrow">01 / Calibration and validation</div><h2>Freeze the registration</h2>
          <p class="small muted">One private object · 16 MiB maximum</p>
          ${inputPanel('registration','Registration')}
          <button type="button" class="btn primary" id="dq-freeze" disabled>Check and freeze</button>
        </div>
        <div><div class="eyebrow">02 / Held-out measurements</div><h2>Score later sessions</h2>
          <p class="small muted">An array of one or two sessions · 16 MiB maximum</p>
          ${inputPanel('runs','Later sessions')}
          <button type="button" class="btn primary" id="dq-score" disabled>Compare with frozen limits</button>
        </div>
      </div>
      <div class="verdict" id="dq-status" role="status">Choose a registration to begin.</div>
      <div id="dq-preview" hidden></div>
    </section>
    <section class="card" id="dq-results" hidden></section>
    <section class="card">
      <div class="eyebrow">03 / Reproduction</div>
      <div class="grid2">
        <div><h2>Take the aggregate receipt</h2>
          <p class="small">Includes timing, limits, channel numbers, failures and a randomized fingerprint.
          Excludes identifiers and recordings. Aggregate measurements can still identify a setup.</p>
          <div class="actions"><button type="button" class="btn" id="dq-export" disabled>${icon('download',16)} Export receipt</button>
            <button type="button" class="btn" id="dq-finish">Clear this review</button></div>
        </div>
        <div><h2>Verify a saved receipt</h2>
          <p class="small">Select the matching private registration and sessions above, then supply the receipt. Replaying the same files checks the calculation.</p>
          ${inputPanel('receipt','Receipt')}
          <button type="button" class="btn" id="dq-verify" disabled>Recompute and compare</button>
          <p class="small" id="dq-verification" role="status"></p>
        </div>
      </div>
    </section>
  </div>`;

function timingTable(entries) {
  return table(['Phase','Reference n','Device n','Max skew ms','Reference ppm','Device ppm',
    'Markers','Coverage','Median delay ms','95th abs. ms','Peak abs. ms','Drift ppm','Max residual ms','Timing limits exceeded'],
    entries.map(([name,{timing:t}])=>[name,count(t.reference.samples),count(t.measured.samples),
      numbers(t.maxPairSkewMs),numbers(t.reference.periodErrorPpm),numbers(t.measured.periodErrorPpm),
      count(t.trigger.count),numbers(t.trigger.coverage*100)+'%',numbers(t.trigger.medianDelayMs),
      numbers(t.trigger.p95AbsDelayMs),numbers(t.trigger.peakAbsDelayMs),numbers(t.trigger.relativeDriftPpm),
      numbers(t.trigger.maxResidualMs),rules(t.violations)]),{numeric:Array.from({length:12},(_,i)=>i+1)});
}

function signalTable(channels) {
  return table(['Channel','Peak µV','RMS µV','Trend µV/s','Mean µV','Detrended RMS µV','Span fraction',
    'Outside range','Over peak','Failed samples','First index','Last index','Criteria exceeded'],
    channels.map(c=>[c.channel,numbers(c.peakUv),numbers(c.rmsUv),numbers(c.trendUvPerSecond),
      numbers(c.meanResidualUv),numbers(c.detrendedRmsUv),numbers(c.spanFraction),c.outside,
      c.overPeak,c.failed,c.firstFailure??'—',c.lastFailure??'—',rules(c.violations)]),
    {numeric:Array.from({length:12},(_,i)=>i)});
}

function reasons(row) {
  const triggered=[...row.timing.violations,...row.violations,...(row.channels??[]).flatMap(c=>c.violations)];
  return triggered.length?rules([...new Set(triggered)]):verdict(row);
}

export function registrationPanel(preview,live=true) {
  const {calibration:a,validation:b,limits}=preview;
  const headline=preview.ready?(live?'Registration frozen in this tab':'Registration checked during replay'):
    'Registration blocked';
  return `<hr class="divider"><div class="eyebrow">${origin(preview.origin)} · ${limits.channels.length} channels · ${numbers(limits.sampleHz)} Hz</div>
    <h2>${headline}</h2>
    ${preview.ready?'':`<p>Review ${rules(preview.blocked)} before evaluating a later session.</p>`}
    <div class="metrics">${metric('Calibration',verdict(a),reasons(a))}
      ${metric('Validation',verdict(b),reasons(b))}${metric('Minimum samples',count(limits.minSamples),'Per stream')}</div>
    <details id="dq-fit"><summary>Calibration, validation and frozen limits</summary>
      <h3>Fitted response</h3>${a.channels?table(['Channel','Input span µV','Gain','Offset µV','Criteria exceeded'],
        a.channels.map(c=>[c.channel,numbers(c.spanUv),numbers(c.gain),numbers(c.offsetUv),rules(c.violations)]),
        {numeric:[0,1,2,3]}):'<p>Fit withheld because the recording did not pass input checks.</p>'}
      <h3>Validation</h3>${b.channels?signalTable(b.channels):'<p>Validation signal scores unavailable.</p>'}
      <h3>Signal limits</h3>${table(['Channel','Allowed gain','Max offset µV','Peak µV','RMS µV','Trend µV/s','Min span µV','Min fraction'],
        limits.channels.map(c=>[c.channel,fmtRange(c.gainRange),numbers(c.maxOffsetUv),numbers(c.peakUv),numbers(c.rmsUv),
          numbers(c.trendUvPerSecond),numbers(c.minCalibrationSpanUv),numbers(c.minSpanFraction)]),{numeric:[0,1,2,3,4,5,6,7]})}
      <h3>Synchronization</h3>${timingTable([['Calibration',a],['Validation',b]])}
      <p class="small">Maximum step error ${numbers(limits.timing.maxStepErrorMs)} ms · Pair skew ${numbers(limits.timing.maxPairSkewMs)} ms ·
        Clock error ${numbers(limits.timing.maxClockPpm)} ppm · Trigger delay ${numbers(limits.timing.maxTriggerDelayMs)} ms ·
        Trigger residual ${numbers(limits.timing.maxTriggerResidualMs)} ms · Minimum coverage ${numbers(limits.timing.minMarkerCoverage*100)}%</p>
    </details>`;
}

function sessionPanel(result,index) {
  const failed=result.channels?.reduce((total,row)=>total+row.failed,0);
  return `<div data-dq-phase="${index}">
    <h3>${index?'Repeat':'First test'} · ${verdict(result)}</h3>
    <p class="small">${reasons(result)}</p>
    <div class="metrics">${metric('Device samples',count(result.timing.measured.samples),'Per channel')}
    ${metric('Marker drift',numbers(result.timing.trigger.relativeDriftPpm),'Parts per million')}
    ${metric('Failed channel samples',failed==null?'Unscored':count(failed),'Range or peak excursions')}</div>
    ${result.channels?`<details><summary>Signal errors and drift by channel</summary>${signalTable(result.channels)}</details>`:
      '<p class="small">Signal scoring withheld. Review timing and sample counts.</p>'}
  </div>`;
}

export function sessionPanelGroup(receipt,verified=false) {
  const {comparison:c,results}=receipt;
  const entries=results.map((result,i)=>[i?'Repeat':'First test',result]);
  return `<div class="eyebrow">${origin(receipt.origin)} · ${verified?'Reproduced from private inputs':'Computed in this tab'}</div>
    <h2 id="dq-outcome">${receipt.withinLimits?'Within declared limits':'Outside declared limits'}</h2>
    <p><strong>${patterns[c.pattern]}.</strong> ${statusText[c.repeatStatus]}</p>
    <div class="${results.length===2?'grid2':'stack'}">${results.map(sessionPanel).join('')}</div>
    <hr class="divider">
    <details id="dq-clock"><summary>Timing and synchronized markers</summary>
      ${timingTable(entries)}
      <p class="small muted">Marker delay is measured time minus reference time. Clock drift is the slope of that delay.
        No realignment or interpolation is applied.</p>
    </details>
    ${c.signals?`<details id="dq-recurrence"><summary>Did the same samples fail?</summary>
      ${table(['Channel','Mean change µV','Trend change µV/s','Same input grid','Both','Either','Overlap'],
        c.signals.map(r=>[r.channel,numbers(r.meanResidualChangeUv),numbers(r.trendChangeUvPerSecond),
          r.sameStimulusGrid?'Yes':'No',r.overlap?.both??'—',r.overlap?.either??'—',
          r.overlap?.jaccard==null?'—':numbers(100*r.overlap.jaccard)+'%']),{numeric:[0,1,2,4,5,6]})}
      <p class="small muted">For identical reference values and sample times, overlap divides the number of failed
        indices in both sessions by the number in either. A dash means there is no comparison or no failed index.</p>
    </details>`:''}
    <p class="method-note">Index counts start at zero. RMS, trend or excitation can breach limits even with no individual sample flagged.
      Detrending never changes the decision. A repeated pattern cannot establish a physical cause.
      Hardware, operator identity and source files remain unverified. This is an engineering check only.</p>`;
}

function accessibleTables(host) {
  for(const wrap of host.querySelectorAll('.table-wrap')) {
    wrap.tabIndex=0;
    wrap.setAttribute('role','region');
    const label=wrap.closest('details')?.querySelector('summary')?.textContent??'Bench measurements';
    const first=[...wrap.querySelectorAll('th')].slice(0,3).map(element=>element.textContent).join(', ');
    wrap.setAttribute('aria-label',label+' · '+first);
  }
}

async function readInput(id,file,text) {
  const limit=byteLimit(id);
  if(file) {
    if(!file.size || file.size>limit) throw Error('The selected file is empty or exceeds its size limit.');
    try {text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}
    catch {throw Error('Select a readable UTF-8 JSON file.');}
  }
  if(text.length>limit || new TextEncoder().encode(text).length>limit)
    throw Error('Pasted JSON exceeds its size limit.');
  try {return JSON.parse(text);}
  catch {throw Error('Invalid JSON. Check the selected record and try again.');}
}

export function renderDeviceQualification(main) {
  main.innerHTML=page();
  const get=id=>$('#dq-'+id,main),work=get('work');
  const input=id=>get(id+'-json');
  const supplied=id=>!!(get(id).files.length || input(id).value.trim());
  const read=id=>readInput(id,get(id).files[0],input(id).value);
  let handle=null,receipt=null,version=0,busy=false;
  function controls() {
    get('freeze').disabled=busy || !supplied('registration');
    get('score').disabled=busy || !handle || !supplied('runs');
    get('verify').disabled=busy || !ids.every(supplied);
    get('export').disabled=busy || !receipt;
    work.setAttribute('aria-busy',String(busy));
  }
  function empty(id) {
    get(id).hidden=true;
    get(id).replaceChildren();
  }
  function invalidate(reset,message='Inputs changed. Recheck before exporting.') {
    version++;
    busy=false;
    receipt=null;
    empty('results');
    if(reset && handle) {forgetDevice(handle);handle=null;}
    if(!handle) empty('preview');
    get('verification').textContent='';
    get('status').textContent=message;
    controls();
  }
  function clear(focus=false) {
    for(const id of ids) {
      get(id).value='';
      input(id).value='';
      get(id+'-edit').open=false;
    }
    invalidate(true,'Private inputs and results cleared.');
    if(focus) get('registration').focus();
  }
  function panel(id,html) {
    get(id).innerHTML=html;
    get(id).hidden=false;
    accessibleTables(get(id));
  }
  async function action(kind) {
    const checking=kind==='verify',freezing=kind==='freeze';
    invalidate(freezing,freezing?'Checking registration…':checking?'Recomputing receipt…':'Checking later sessions…');
    const ticket=version,active=()=>ticket===version && work.isConnected;
    busy=true;
    controls();
    if(checking) get('verification').textContent='Recomputing receipt…';
    try {
      if(!globalThis.crypto?.subtle) throw Error('Open this view on HTTPS or localhost for local verification.');
      if(freezing) {
        const registration=await read('registration');
        if(!active()) return;
        const preview=await freezeDevice(registration);
        if(!active()) {forgetDevice(preview);return;}
        handle=preview.ready?preview:null;
        panel('preview',registrationPanel(preview));
        get('status').textContent=preview.ready?'Registration frozen. Supply one or two later sessions.':
          'Registration blocked. Review the calibration and validation checks.';
      } else {
        const runs=await read('runs');
        if(!active()) return;
        let result;
        if(checking) {
          const [registration,saved]=await Promise.all([read('registration'),read('receipt')]);
          if(!active()) return;
          result=await verifyDeviceReceipt(registration,runs,saved);
        } else result=await qualifyDevice(handle,runs);
        if(!active()) return;
        if(checking) {
          panel('preview',registrationPanel(result.registration,!!handle));
          get('verification').textContent='Receipt reproduced from the supplied private records.';
        }
        panel('results',sessionPanelGroup(result,checking));
        receipt=result;
        get('status').textContent=(checking?'Receipt reproduced. ':'Scoring complete. ')+
          (receipt.withinLimits?'Within declared limits.':'Outside declared limits.');
      }
      for(const id of ids) get(id+'-edit').open=false;
    } catch(error) {
      if(!active()) return;
      const message=error?.constructor===Error?error.message:'Review failed. Check the input format and limits.';
      get('status').textContent=message;
      if(checking) get('verification').textContent=message;
    } finally {
      if(active()) {busy=false;controls();}
    }
  }

  for(const id of ids) {
    get(id).onchange=()=>{input(id).value='';invalidate(id==='registration');};
    input(id).oninput=()=>{get(id).value='';invalidate(id==='registration');};
  }
  for(const id of ['registration','runs']) get(id+'-template').onclick=()=>{
    download('Cerebro-Blank-'+id+'.json',JSON.stringify(blankBenchInputs()[id],null,2));
  };
  for(const id of ['freeze','score','verify']) get(id).onclick=()=>action(id);
  get('export').onclick=()=>{
    if(receipt && !busy) download('Cerebro-Device-Receipt.json',JSON.stringify(receipt,null,2));
  };
  get('clear').onclick=get('finish').onclick=()=>clear(true);
  // The shell swaps the view in place. Discard the handle and pending work on navigation.
  const observer=new MutationObserver(()=>{
    if(!work.isConnected) {
      observer.disconnect();
      window.removeEventListener('pagehide',leave);
      version++;
      if(handle) forgetDevice(handle);
      handle=null;
      receipt=null;
      for(const node of work.querySelectorAll('input,textarea')) node.value='';
    }
  });
  const leave=()=>{if(work.isConnected) clear();};
  observer.observe(main,{childList:true});
  window.addEventListener('pagehide',leave);
  controls();
}

export { renderDeviceQualification as render };
