import { $, download, metric, notice, table } from '../ui.mjs';
import { donorDigest, donorForecasts, donorGroups, donorLinks, donorScenarios, verifiedDonors } from '../../../lib/state-donors.mjs';

const fixed=(n,d=9)=>n.toFixed(d).replace('-','−');
const signed=(x,d=5)=>(x>0?'+':'')+fixed(x,d);
const percent=n=>fixed(n*100,5)+'%';
const points=n=>signed(n*100)+' points';
const range=(ci,fmt)=>ci.map(fmt).join(' to ');
const label={local:'Local',external:'External'};
const options=obj=>Object.entries(obj).map(([id,name])=>`<option value="${id}">${name}</option>`).join('');
const link=(key,name)=>`<a href="${donorLinks[key]}" target="_blank" rel="noopener noreferrer">${name}</a>`;

// The one interval belongs to the original-order comparison using all external groups.
function intervalPlot({primary,jackknife}) {
  const [lo,hi]=jackknife.statistics.penalty.conditional95;
  const x=v=>48+50*v*100;
  return `<svg aria-hidden="true" focusable="false" width="100%" viewBox="0 0 328 91" fill="currentColor" font-size="12">
    <path d="M48 8V54" stroke="var(--ink-2)" stroke-dasharray="2 2"/>
    <path d="M${x(lo)} 20v16m0 -8H${x(hi)}m0 -8v16" stroke="var(--accent)" stroke-width="2.5"/>
    <circle cx="${x(primary.estimates.penalty)}" cy="28" r="6" fill="var(--accent)" stroke="var(--bg-elev)"/>
    ${[-.5,0,1,2,3,4,5].map(t=>`<line x1="${x(t/100)}" y1="48" x2="${x(t/100)}" y2="54" stroke="currentColor"/>
      <text text-anchor="middle" x="${x(t/100)}" y="67">${String(t).replace('-','−')}</text>`).join('')}
    <text text-anchor="middle" x="164" y="86">Percentage points of gain</text>
  </svg>`;
}

function mainFinding(r) {
  const stats=r.jackknife.statistics;
  return `<p>Using twelve people from other acquisition groups reduced the estimated gain by
    <strong id="donor-primary">${points(r.primary.estimates.penalty)}</strong>. The approximate 95% interval
    includes zero. The direction is uncertain, and the data cannot establish equivalence.</p>
    <div class="grid2 fc-grid">
      <div><h3>External penalty · Primary comparison</h3>
        ${intervalPlot(r)}
        <div id="donor-interval" class="small">${range(stats.penalty.conditional95,n=>signed(100*n))} percentage points</div>
        <p class="small muted">Values above zero favor local donors. The dashed line marks zero. This interval
          is conditional on the four observed groups.</p></div>
      <div><h3>One target group</h3>
        <p>We withheld one scan from each of the same 26 people. Each forecast combined their own
          calibration history with a reference from either twelve local peers or twelve outside donors.</p>
        <p class="small">Only the 64-channel 3 T group supplied targets. The 46 people from the other
          three groups each supplied one possible donor scan. This tests a change in the source of the
          reference. Performance on repeat scans at a new center remains unknown.</p></div>
    </div>`;
}

function comparison({id,row,intervals}) {
  const estimates=row.estimates;
  const note=id==='primary'?'Original released order. Use four donors per outside group.':
    id==='reverse'?'Withhold the original first entry. Rebuild every history and local reference. The outside groups are unchanged.':
    `Exclude ${donorGroups[row.omitted]} and use six donors per remaining outside group. The targets and local donors are unchanged.`;
  const ci=key=>intervals?range(intervals[key].conditional95,percent):'Point estimate only';
  return `<div class="eyebrow">${intervals?'Primary comparison':'Descriptive check · No interval'}</div>
    <h3>${donorScenarios[id]}</h3><p class="small">${note}</p>
    <div class="metrics">
      ${metric('Gain with local donors',percent(estimates.localGain),ci('localGain'))}
      ${metric('Gain with outside donors',percent(estimates.externalGain),ci('externalGain'))}
      ${metric('Local minus outside gain',points(estimates.penalty),'Percentage points')}
    </div>
    <p class="small">Both gains compare the combined forecast with personal history.
      The outside forecast adds ${fixed(estimates.absoluteDifference,10)} to mean squared error (MSE) relative to the local one.
      ${intervals?`The approximate 95% interval for this difference is ${range(intervals.absoluteDifference.conditional95,x=>signed(x,10))}.
        The two gain intervals and the absolute difference are descriptive.`:
        'This check uses the same people and cannot change the primary comparison.'}</p>`;
}

// Keep the same zero origin and 0.05 MSE limit across all ten views.
function errorBars({row,selected,forecast}) {
  const entries=[['History',row.mse.history,0],['Most recent',row.mse.recent,0],
    ...selected.map(x=>[label[x.source],x.meanPrediction,x.sampling])];
  return `<h3>${donorForecasts[forecast]} · Expected MSE</h3>
    ${entries.map(([name,mean,sampling])=>`<div class="fc-key"><span>${name}</span><b>${fixed(mean+sampling)}</b></div>
      <svg width="100%" height="10" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <rect width="100" height="9" fill="var(--bg-sunken)"/>
        <rect width="${mean*2000}" height="9" fill="var(--${sampling?'accent':'ink-2'})"/>
        <rect x="${mean*2000}" width="${sampling*2000}" height="9" fill="var(--chart-2)"/>
      </svg>`).join('')}
    <div class="fc-key muted" aria-hidden="true"><span>0</span><span>0.05</span></div>
    <p class="small">Shorter is better. The final segment of each donor bar adds the cost of selecting a subset.
      History and most recent use personal scans alone.</p>`;
}

function terms({row,selected,forecast}) {
  const [local,external]=selected;
  const beats=source=>source.expected<row.mse.history?'lower':'higher';
  return `<h3>Where does the error come from?</h3>
    ${selected.map(x=>`<div class="fc-key"><b>${label[x.source]}</b><span>${beats(x)} MSE than history</span></div>
      <div class="fc-key"><span>Average prediction</span><b>${fixed(x.meanPrediction,10)}</b></div>
      <div class="fc-key"><span>Panel selection</span><b>+${fixed(x.sampling,10)}</b></div>`).join('')}
    <p class="small">${forecast==='combined'?
      'Each reference has the weight of a single additional calibration scan. The average local prediction uses all 25 eligible peers.':
      'This view removes personal history from the two donor forecasts. The gain comparison above always uses personal history with the reference.'}
      We average the losses across all eligible panels, including the extra error from selecting twelve people.</p>
    <p class="small muted">Expected external minus local MSE is ${signed(external.expected-local.expected,10)}.</p>`;
}

export function donorPanels(selection) {
  const {id,forecast,row,selected:[local,external]}=selection;
  return {comparison:comparison(selection),bars:errorBars(selection),terms:terms(selection),
    status:`${donorScenarios[id]}. ${donorForecasts[forecast]}. Expected MSE ${fixed(local.expected)} local, ${fixed(external.expected)} external. Combined gain difference ${points(row.estimates.penalty)}.`};
}

function body(r) {
  return `${mainFinding(r)}
    <p class="method-note">This separate analysis always uses Desikan fMRI. The atlas, signal and scenario controls above
      apply only to the earlier replay. The primary comparison above stays fixed as you explore the checks.</p>
    <label class="field">Explore order and donor groups
      <select id="donor-scenario" aria-controls="donor-comparison donor-bars donor-terms">${options(donorScenarios)}</select>
    </label>
    <div id="donor-comparison"></div>
    <label class="field">Which forecasts should the error chart show?
      <select id="donor-forecast" aria-controls="donor-bars donor-terms">${options(donorForecasts)}</select>
    </label>
    <div class="grid2 fc-grid"><div id="donor-bars"></div><div id="donor-terms"></div></div>
    <p class="sr-only" role="status" id="donor-status"></p>
    <details id="donor-values"><summary>Combined forecasts in all five scenarios</summary>
      ${table(['Scenario','History MSE','With local donors','With outside donors','Local gain','External gain','Penalty'],
        [r.primary,...r.sensitivity].map((s,i)=>[Object.values(donorScenarios)[i],fixed(s.mse.history),fixed(s.mse.localCombined),
          fixed(s.mse.externalCombined),percent(s.estimates.localGain),percent(s.estimates.externalGain),points(s.estimates.penalty)]),
        {numeric:[1,2,3,4,5,6]})}
      <p class="small">Gains are one minus the ratio of mean losses across people. The penalty divides external minus local
        combined MSE by history MSE. Only the first row has an interval.</p>
    </details>
    <details id="donor-method"><summary>Donor pools, participant deletions and verification</summary>
      <p>We reused the 72 people and 121 sessions of the paired connectivity study.
        Three of the 26 targets have one prior scan in release order and 23 have two.
        Personal history averages those scans. Each local donor contributes their first calibration scan,
        excluding the target person. The external pools are independent selections without replacement.</p>
      ${Object.entries(donorGroups).map(([k,v])=>`<div class="fc-key"><span>${v}</span><b>${r.coverage.groups[k]} people</b></div>`).join('')}
      <p>We averaged squared errors over 2,278 edges, then equally over people.
        The uncertainty calculation removed each person once across all roles and rebuilt the forecasts.
        This stratified jackknife used 72 deletions. Its normal approximation can be unstable in small groups.</p>
      <p class="small">The earlier all-peer results were already known. All eight original error checks matched.
        A second calculation using panel inclusion probabilities verified the five scenarios.
        Two offline executions produced identical aggregates.</p>
      <p class="small">Published SHA-256<br><code>${donorDigest}</code></p>
      <p class="small">${link('plan','Frozen plan')} · ${link('results','Results and replay')} ·
        ${link('method','Python verifier')} · ${link('report','Aggregate JSON')} · ${link('paper','Wirsich et al.')}</p>
    </details>
    <p class="method-note">Release order and donor availability have no verified timeline.
      Scanner, population and processing differences can coincide. The same people contribute to multiple analyses.
      These findings cannot validate a personal simulation or predict performance in a new population.</p>
    <div class="actions"><button type="button" class="btn small" id="donor-export">Export donor study JSON</button>
      <button type="button" class="btn small" id="donor-reset">Restore primary view</button></div>`;
}

export function enableDonors(details) {
  const host=$('#donor-body',details);
  let requested=false;
  details.ontoggle=async()=>{
    if(!details.open||requested) return;
    requested=true;
    host.innerHTML='<p role="status">Checking the donor comparison…</p>';
    let evidence;
    try { evidence=await verifiedDonors(); }
    catch {
      if(host.isConnected) host.innerHTML=notice('Unable to verify the donor comparison against the earlier replay.','warn');
      return;
    }
    if(!host.isConnected) return;
    host.innerHTML=body(evidence.report);
    const get=id=>$('#donor-'+id,host);
    const wrapper=$('.table-wrap',host);
    wrapper.tabIndex=0;
    wrapper.setAttribute('role','region');
    wrapper.setAttribute('aria-label','History and combined forecasts for every donor scenario');
    function update() {
      const ids=['comparison','bars','terms'];
      try {
        const panels=donorPanels(evidence.review(get('scenario').value,get('forecast').value));
        for(const id of ids) get(id).innerHTML=panels[id];
        get('status').textContent=panels.status;
      } catch {
        for(const id of ids) get(id).replaceChildren();
        get('status').textContent='Unknown donor selection. Restore the primary view.';
        get('comparison').innerHTML=notice(get('status').textContent,'warn');
      }
    }
    get('scenario').onchange=get('forecast').onchange=update;
    get('reset').onclick=()=>{
      get('scenario').value='primary';
      get('forecast').value='combined';
      update();
      get('scenario').focus();
    };
    get('export').onclick=()=>download('STATE-DONORS-RESULTS.json',evidence.text);
    update();
  };
  if(details.open) void details.ontoggle();
}
