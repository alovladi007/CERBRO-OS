import { $, pageHead, table, download, esc } from '../ui.mjs';
import { readSleepRouting, routingDigest } from '../../../lib/sleep-routing.mjs';

const n=x=>x.toLocaleString('en-US');
const signed=x=>(x>0?'+':'')+x.toFixed(2);
const margins=[0.05,0,0.2];

function strip(label,a) {
  // The cells are a count, never ordered or aligned by participant.
  const cells=[['var(--accent)',a.correct],['var(--bad)',a.falseAlarms],['var(--line-strong)',a.abstainUnchanged]];
  return `<div style="margin:14px 0">
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px"><strong>${label}</strong>
    <span>${a.correct} correct · ${a.falseAlarms} wrong · ${a.abstainUnchanged} undecided</span></div>
    <div aria-hidden="true" style="display:grid;grid-template-columns:repeat(22,minmax(0,1fr));gap:3px;margin-top:6px">
    ${cells.map(([color,k])=>('<i style="height:18px;border-radius:2px;background:'+color+'"></i>').repeat(k)).join('')}
    </div></div>`;
}

function summary(row) {
  const {personal:a,pooled:b,paired:p,differencePoints:d,intervalPoints:ci}=row;
  const direction=row.direction==='1to2'?'Reference 1 → target 2':'Reference 2 → target 1';
  return `<div class="eyebrow">${ci?'Primary comparison':'Sensitivity check'} · ${direction} · Margin ${row.margin.toFixed(2)}</div>
    <h2>Personal minus pooled · ${signed(d)} percentage points</h2>
    <p>${ci?'The 95% paired interval spans '+signed(ci[0])+' to '+signed(ci[1])+' points. It includes zero.':
      'This setting reuses the same nights. No interval was specified for this comparison.'}</p>
    ${strip('Personal reference',a)}
    ${strip('Other 21 people',b)}
    <p class="small muted">Each cell represents one person. Rows are grouped by outcome. The positions do not identify individuals.</p>
    <h3>Where the decisions differ</h3>
    <p>Both references worked for ${p.bothCorrect} people. The personal reference alone worked for ${p.personalOnly}, the pooled reference alone for ${p.pooledOnly}, and neither for ${p.neitherCorrect}.</p>
    ${table(['Challenge','Personal','Pooled'],[
      ['False alarm on unchanged order',a.falseAlarms,b.falseAlarms],
      ['Missed the imposed exchange',a.missedSwaps,b.missedSwaps],
      ['Undecided on unchanged order',a.abstainUnchanged,b.abstainUnchanged],
      ['Undecided on exchange',a.abstainSwapped,b.abstainSwapped],
      ['Correct on both presentations',a.correct,b.correct]],{numeric:[1,2]})}
    <p class="small">Each challenge uses the same 22 people. Exchanging the two inputs reverses the sign of the cost difference. An incorrect decision causes both a false alarm and a missed exchange for that person. Undecided pairs score zero.</p>`;
}

export async function renderSleepRouting(main) {
  const mount=document.createElement('div');
  main.replaceChildren(mount);
  mount.setAttribute('role','status');
  mount.textContent='Checking the cross-night evidence…';
  let source;
  try { source=await readSleepRouting(); }
  catch {
    if (mount.isConnected) mount.textContent='The cross-night evidence could not be verified. Results and export are unavailable.';
    return;
  }
  if (!mount.isConnected) return;
  const {report:r,raw}=source;
  main.innerHTML=pageHead('Research / Signal reliability','Identifying EEG leads across nights',
    'Can a recording from the same person help distinguish two EEG leads on a different night? Test the original order and a deliberate exchange without a synchronized reference.',
    '<a class="btn" href="#research-labs/routing-native">Synchronized comparison</a><button class="btn primary" id="sn-export">Export all six results</button>')+
    `<section class="card"><div class="eyebrow">Sleep Telemetry · 22 people · 44 nights</div>
      <h2>Does using the same person help?</h2>
      <p>Using night code 1 as the reference, the personal rule resolved 17 of 22 pairs at the primary margin. A template from the other 21 people resolved 19. Both avoided wrong assignments by declining some cases. Changing the direction reversed the ranking.</p>
      <div class="grid2">
        <label class="field">Reference and target<select id="sn-direction">
          <option value="1to2">Code 1 to code 2</option><option value="2to1">Code 2 to code 1</option>
        </select></label>
        <label class="field">Minimum cost difference<select id="sn-margin">
          <option value="0.05">0.05 · Primary margin</option><option value="0">0 · Decide unless tied</option>
          <option value="0.2">0.20 · Require more separation</option>
        </select></label>
      </div>
      <div class="actions"><button id="sn-reset" class="btn">Show primary comparison</button></div>
    </section>
    <section class="card" id="sn-results" aria-live="polite" aria-atomic="true"></section>
    <section class="card"><h2>What the two recordings share</h2>
      <p>The leads are Fpz-Cz and Pz-Oz. Each is summarized by how much the signal changes over 10, 100 and 500 milliseconds. The algorithm sees two numerical coordinates per lead. It cannot use the target label, clock, sleep stage or eye channel to pick an order.</p>
      <p>Personal matching uses the same two sets of coordinates in either direction. Its cost is symmetric. The pooled template changes when the reference night changes. Codes describe the file pairing and do not establish treatment or chronology.</p>
      <details id="sn-method"><summary>Signal checks, pairing and uncertainty</summary>
        <p>Two independent readers agreed on ${n(r.sumsChecked)} sums of squared differences across ${n(r.epochs)} complete 30-second windows, covering ${n(r.eegValues)} EEG measurements. The files also contained ${n(r.tailSeconds)} seconds beyond the last complete windows.</p>
        <p>When either lead had zero energy at any lag, both were excluded for that window. This removed ${n(r.zeroEnergy)} windows, leaving ${n(r.retained)}. The routing check includes unrated periods and uses different exclusions from the stage classifier.</p>
        <p>For each lag divide the sum of squared differences by the number of available pairs. Take the natural log of each successive ratio, then the median across eligible windows for each coordinate. Compare the sum of absolute coordinate differences under each possible assignment. Choose the lower cost only when the gap strictly exceeds the selected margin.</p>
        <p>The interval uses 10,000 paired resamples of people. It holds the reference templates fixed. Rebuilding those templates could introduce additional variation.</p>
        <p>Known labels supplied the expected order. A software exchange cannot verify a physical wiring fault or justify a change to a live device.</p>
        <p><a href="https://doi.org/10.13026/C2X676" rel="noopener noreferrer" target="_blank">${esc(r.attribution)}</a> · ${esc(r.license)}</p>
        <p class="small" style="overflow-wrap:anywhere">Evidence SHA-256 <code>${routingDigest}</code></p>
      </details>
      <div class="actions"><a class="btn" href="#research-labs/sleep-validation">Review sleep staging</a>
        <a class="btn" href="#research-labs/signal-audit">Inspect a paired recording</a></div>
    </section>`;
  const from=$('#sn-direction',main), margin=$('#sn-margin',main), result=$('#sn-results',main);
  const update=()=>{
    const selected=r.comparisons.find(c=>c.direction===from.value && c.margin===Number(margin.value));
    if (!selected || !margins.includes(selected.margin) || margin.value==='') {
      result.textContent='Select a published direction and margin.';
      return;
    }
    result.innerHTML=summary(selected);
  };
  from.onchange=margin.onchange=update;
  $('#sn-reset',main).onclick=()=>{from.value='1to2';margin.value='0.05';update();};
  $('#sn-export',main).onclick=()=>download('Cerebro-Sleep-Routing.json',raw);
  update();
}
