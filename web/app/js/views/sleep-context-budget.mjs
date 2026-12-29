import {$,download,metric,esc} from '../ui.mjs';
import {contextBudgetText} from '../../../lib/sleep-context-budget-evidence.mjs';
import {verifiedContextBudget,contextComparison,contextBudgetDigest} from '../../../lib/sleep-context-budget.mjs';

const labels={packed:'Pack by priority',rank:'Rank in order',matched:'Match packed count · uncapped',
  expanded:'Expand earlier requests · uncapped'};
const format=n=>n.toLocaleString('en-US');
const rate=x=>x===null?'Unavailable':(x*100).toFixed(2)+'%';
const points=x=>(x>0?'+':'')+x.toFixed(2)+' pp';
const time=s=>Math.floor(s/3600)+' h '+Math.floor(s%3600/60)+' min '+s%60+' s';
const released='https://github.com/alovladi007/CERBRO-OS/blob/d0647a195bf7d373e1627dfea16d1475d213dbc3/docs/';
const plan='https://github.com/alovladi007/CERBRO-OS/blob/c6a9324fd499d761ee98706117b7853379da62c0/docs/';

function chart(r,key) {
  const max=Math.max(...Object.values(r.policies).map(p=>p.displayed));
  const width=n=>(100*n/max).toFixed(4)+'%';
  return '<figure id="context-chart" style="margin:16px 0">'+Object.keys(labels).map(k=>{
    const p=r.policies[k];
    return `<div style="margin:12px 0">
      <div class="inline" style="justify-content:space-between"><strong>${key===k?'Selected · ':''}${labels[k]}</strong>
      <span class="small">${format(p.selected)} focal + ${format(p.context)} context = ${format(p.displayed)} displayed</span></div>
      <svg width="100%" height="18" aria-hidden="true" style="display:block">
        <rect y="4" height="10" width="100%" fill="var(--line)"/>
        <rect y="4" height="10" width="${width(p.selected)}" fill="var(--accent)"/>
        <rect y="4" height="10" x="${width(p.selected)}" width="${width(p.context)}" fill="var(--muted)"/>
        <rect height="18" x="${width(r.counts.budget)}" width="2" fill="currentColor"/>
      </svg></div>`;
  }).join('')+`<figcaption class="small muted">Each bar starts with focal selections, then adds context-only epochs.
    The tick marks the sum of the nightly limits (${format(r.counts.budget)} epochs).
    The last two comparisons exceeded the limit every night.</figcaption></figure>`;
}

function policy(r,key,average) {
  const p=r.policies[key],item=contextComparison(r,key,average),people=average==='person';
  const explanation={
    rank:'Try each supported request from smallest margin to largest. Skip any that no longer fit and continue, including additions that require no new display time.',
    packed:'Maximize the sum of priority weights within the display limit. Overlapping neighborhoods leave room for more focal reviews.',
    matched:'Keep the same number of focal reviews as packing within each night. Take those with the smallest margins, regardless of display cost.',
    expanded:'Start with the previous small-margin queue. Drop requests that lack context and leave their places empty. Display the rest regardless of cost.'
  }[key];
  const cost=item.capped?`Within budget on every night. ${format(p.unused)} displayed epochs left unused.`:
    `Uncapped comparison. ${format(p.excess)} extra epochs (${time(item.secondsOver)}) over budget across ${p.nightsOver} nights.`;
  return `<p><strong>${labels[key]}.</strong> ${explanation}</p>
    <div class="metrics">
    ${metric(people?'Mean coverage':'Pooled coverage',rate(item.coverage),format(item.denominator)+(people?' people':' disagreements'))}
    ${metric(people?'Mean yield':'Pooled yield',rate(item.yield),format(item.yieldDenominator)+(people?' people with focal reviews':' focal selections'))}
    ${metric('Signal displayed',time(p.displaySeconds),format(p.episodes)+' continuous episodes')}
    </div>
    <p><strong>${cost}</strong></p>
    <p>Across all nights, ${format(p.found)} of ${format(r.counts.errors)} disagreements fell on focal selections.
    Of the ${format(item.missed)} missed, ${format(p.missedSupported)} had both neighbors and ${format(p.missedUnsupported)} lacked support.</p>
    ${chart(r,key)}`;
}

export function contextPanel(r) {
  const {primary:p,means:m,counts:c,policies:q,decomposition:d}=r;
  const main=`${points(p.differencePoints)} (95% interval ${p.intervalPoints.map(points).join(' to ')})`;
  return `<section class="card" id="context-budget" style="overflow-wrap:anywhere">
    <div class="eyebrow">Follow-up · same 44 nights</div>
    <h2>What if each selection needs its neighbors?</h2>
    <p>This time the nightly 10% limit covers <strong>all displayed signal</strong>.
    Each focal epoch needs the 30 seconds before it and after it. Overlap counts once.
    An epoch shown only as context earns no credit. Gaps and recording boundaries break continuity.</p>
    <p id="context-primary">With the same display time, grouping uncertain epochs covered
    <strong>${rate(m.packed.coverage)}</strong> of disagreements per person, versus <strong>${rate(m.rank.coverage)}</strong>
    in rank order. The paired difference was <strong>${main}</strong>.
    Coverage rose for ${p.improved} people, fell for ${p.worsened} and tied for ${p.tied}.</p>
    <p>Mean yield fell from ${rate(m.rank.yield)} to ${rate(m.packed.yield)}.
    The grouped queue contained ${format(q.packed.selected-q.rank.selected)} additional focal selections.
    Equal displayed duration cannot establish equal human effort.</p>
    <div class="form-grid">
      <label class="field" style="grid-template-columns:minmax(0,1fr)">Context policy
        <select id="context-queue" aria-controls="context-workload">${Object.entries(labels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="field" style="grid-template-columns:minmax(0,1fr)">Weighting
        <select id="context-average" aria-controls="context-workload">
          <option value="person">Each person equally</option><option value="pooled">Pooled epochs</option>
        </select></label>
    </div>
    <p id="context-status" class="small" role="status"></p><div id="context-workload"></div>
    <details id="context-details"><summary>Why the uncapped comparisons differ</summary>
      <p>At the same number of focal reviews, choosing the highest priorities alone found
      ${format(q.matched.found-q.packed.found)} more disagreements than packing. It exceeded the budget on
      all ${q.matched.nightsOver} nights. Mean coverage changed by ${points(d.matchedMinusRankPoints)}
      from capped ranking to matching the packed count, then by ${points(d.packedMinusMatchedPoints)}
      from the matched queue to packing. Only the two capped rules share the display budget.</p>
      <p>Of ${format(c.epochs)} retained epochs, ${format(c.supported)} had both neighbors.
      The remaining ${format(c.unsupported)} included ${format(c.unsupportedErrors)} disagreements.
      The earlier small-margin queue requested ${format(c.budget)} focal reviews.
      Of these, ${format(c.priorUnsupported)} lacked support, including ${format(c.priorUnsupportedErrors)} of the earlier
      ${format(q.expanded.found+c.priorUnsupportedErrors)} disagreements. Expanding that queue leaves
      ${format(q.expanded.selected)} supported requests.</p>
      <p>The queue saw only recording positions, recording length and model scores. Historical annotations affected eligibility.
      The primary comparison combines both nights per person before averaging over ${r.people} people. Its 10,000 paired bootstrap draws
      resample people with both nights, conditional on the same recordings, ratings, eligibility and fitted models.
      The weighting control changes descriptive rates only.</p>
      <p>Both capped queues used the earliest position to break equal margins. Packing optimized the sum of descending integer priorities.
      Ties favored more foci, then shorter display, then the earliest tuple. An episode is a continuous run of displayed signal.</p>
      <p>The first process was interrupted under memory pressure and produced no report. Two fresh runs agreed byte for byte.
      This page checks the receipt and aggregate identities. Rechecking the nightly choices and participant interval requires the private replay.</p>
      <p class="small"><a href="${plan}SLEEP-CONTEXT-BUDGET-PLAN.md" target="_blank" rel="noopener noreferrer">Frozen method</a>
      · <a href="${released}SLEEP-CONTEXT-BUDGET-RESULTS.md" target="_blank" rel="noopener noreferrer">Results and execution record</a></p>
      <p class="small">Export SHA-256 <code class="review-digest">${contextBudgetDigest}</code></p>
    </details>
    <p class="small muted">${esc(r.limits)} ${esc(r.attribution)} ${esc(r.license)}.</p>
    <div class="actions"><button id="context-export" class="btn" type="button">Export context comparison JSON</button></div>
  </section>`;
}

export async function loadContext() {
  try {
    const report=await verifiedContextBudget();
    return {report,html:contextPanel(report)};
  } catch {
    return {html:'<p role="alert">The separate context comparison failed its evidence check. It is unavailable.</p>'};
  }
}

export function wireContext(main,report) {
  if (!report) return;
  const get=id=>$('#context-'+id,main),queue=get('queue'),average=get('average');
  function change() {
    const x=contextComparison(report,queue.value,average.value);
    get('workload').innerHTML=policy(report,queue.value,average.value);
    get('status').textContent=labels[queue.value]+' · '+average.selectedOptions[0].textContent+
      ' · '+rate(x.coverage)+' coverage · '+rate(x.yield)+' yield.';
  }
  queue.onchange=average.onchange=change;
  get('export').onclick=()=>download('Cerebro-Sleep-Context-Budget.json',contextBudgetText);
  change();
}
