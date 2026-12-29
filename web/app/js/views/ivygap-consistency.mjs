import {$,download,esc,metric,notice} from '../ui.mjs';
import {consistencyDigest,consistencyLinks,countingExample,outcomes,verifiedConsistency}
  from '../../../lib/ivygap-consistency.mjs';

const rules=Object.freeze({pooled:'Pooled same-label',binary:'Binary union'});
const link=(url,label)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;

function outcomesTable({primary,specificity}) {
  const partitions=[primary,specificity.matchedPrimary,specificity.constrained];
  return `<div class="table-wrap" role="region" tabindex="0" aria-label="Counting rule outcomes">
    <table aria-label="Mutually exclusive audit outcomes">
      <thead><tr><th scope="col">Outcome</th><th class="num" scope="col">Primary</th>
        <th class="num" scope="col">Matched primary</th><th class="num" scope="col">With specificity</th></tr></thead>
      <tbody>${Object.entries(outcomes).map(([key,name])=>`<tr>
        <th scope="row" style="border-color:var(--line)">${name}</th>
        ${partitions.map(row=>`<td class="num">${row.counts[key]}</td>`).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">Eligible rows</th>${partitions.map(row=>`<td class="num">${row.support}</td>`).join('')}</tr></tfoot>
    </table></div>`;
}

function auditBody(r) {
  const {coverage:c,prior,results}=r;
  const {primary:p,specificity:{constrained:s}}=results;
  const n=p.support, count=p.counts.pooledOnly;
  return `<div class="eyebrow">Follow-up audit · Same published measurements</div>
    <h2 id="ia-audit-title">What counts as shared tumor?</h2>
    <p>Two workflows can mark the same location as tumor but assign it different tissue labels.
      Would the whole-tumor figures make sense if the source counted only matches on the same label?</p>
    <p><strong>${count} of ${n} eligible rows</strong> fit that explanation alone. We cannot tell which
      calculation the original software used. All ${prior.failedIdentities} earlier failures stand.
      <strong>Whole-tumor estimates and the paired comparison remain withheld.</strong></p>
    <div class="metrics">
      ${metric('Pooled same-label only',count+' / '+n,'Compatible rows')}
      ${metric('Binary union only',p.counts.binaryOnly+' / '+n,'Compatible rows')}
      ${metric('Also require specificity',s.counts.pooledOnly+' / '+s.support,'Pooled same-label only')}
    </div>
    <div class="grid2">
      <div><label class="field">Counting rule
        <select id="ia-count-rule" aria-controls="ia-audit-result ia-demo">
          <option value="pooled">Pooled same-label</option><option value="binary">Binary union</option>
        </select></label>
        <div id="ia-audit-result"></div>
        <p class="small">Only the intersection used for whole-tumor Dice and Jaccard changes.
          Precision, sensitivity and accuracy keep their binary definitions.</p>
      </div>
      <div><label class="field">Generated example
        <select id="ia-example" aria-controls="ia-demo">
          <option value="disagree">One tissue label differs</option>
          <option value="agree">All labels match</option>
        </select></label>
        <figure id="ia-demo" style="margin:12px 0"></figure>
      </div>
    </div>
    <p class="sr-only" id="ia-audit-status" role="status"></p>
    <details id="ia-audit-method"><summary>Eligibility, specificity and all six outcomes</summary>
      <p>${c.table} of ${c.paired} paired cases appear in the table. Three zero-Dice regional entries
        came from one row, so the joint audit excluded that row once. No further rows were lost to
        missing data or nonpositive precision or sensitivity. All ${p.reachingAdditions} remaining rows
        passed the checks for each region and for the regions together.</p>
      <p>The matched primary column uses only rows with specificity for every region. All ${s.support}
        had those measurements. Adding specificity left each classification unchanged.
        The three columns cover the same people.</p>
      ${outcomesTable(results)}
      <h3>What the audit assumes</h3>
      <p>All fractions refer to one common measurement domain including background. Enhancing and
        nonenhancing tumor together form tumor core. Adding edema gives whole tumor. Merging labels
        can increase overlap only where the two workflows had different labels available to match.</p>
      <p>Each printed fraction had a fixed allowance of ±0.000001, within zero and one.
        The source's rounding policy is unknown. The operator used exact fractions to check a feasible
        solution or prove a contradiction. The earlier check already ruled out binary consistency.
        This follow-up asks whether the alternative works across all regions together.</p>
      <p>The browser verifies the aggregate digest, links to the earlier decision and reconciles the counts.
        Checking individual mathematical proofs requires the privately staged source table.
        This study adds no scans, verifies no mask geometry and cannot establish clinical performance.</p>
      <p>${link(consistencyLinks.plan,'Frozen protocol')} · ${link(consistencyLinks.results,'Results and two-run verification')} ·
        ${link(consistencyLinks.operator,'Exact arithmetic code')} · ${link(consistencyLinks.receipt,'Published JSON')}</p>
      <p class="small">Two independent processes produced identical bytes. Export SHA-256
        <code class="review-digest">${consistencyDigest}</code></p>
    </details>
    <p class="method-note">New consistency checks on Pati et al. (2020),
      ${link('https://doi.org/'+r.doi,'IvyGAP-Radiomics v2')} ·
      ${link('https://creativecommons.org/licenses/by/3.0/',r.license)} ·
      ${link(r.policy,'TCIA use and privacy')}. The export contains only the verified aggregate.
      Changing the example has no effect on it.</p>
    <button class="btn" type="button" id="ia-audit-export">Export counting audit JSON</button>`;
}

function diagram({a,b,included}) {
  const cols=a.length;
  const rect=(x,y,bg)=>`<rect x="${x}" y="${y}" width="32" height="28" rx="4" fill="var(--${bg})"/>`;
  const text=(x,y,value)=>`<text x="${x}" y="${y}" text-anchor="middle" fill="currentColor">${value}</text>`;
  const cells=a.map((name,i)=>{
    const x=38+i*36,changed=a[i]!==b[i],color=changed?'warn-soft':'bg-sunken';
    const mark=name==='BG'?'–':included[i]?'✓':'×';
    return `<g>${rect(x,2,color)}${text(x+16,21,name)}${rect(x,36,color)}${text(x+16,55,b[i])}
      ${changed?`<rect x="${x-1}" y="1" width="34" height="64" fill="none" rx="5" stroke="var(--warn)" stroke-width="1.5"/>`:''}
      ${rect(x,70,included[i]?'accent-soft':color)}${text(x+16,89,mark)}</g>`;
  }).join('');
  return `<svg aria-hidden="true" focusable="false" viewBox="0 0 ${38+36*cols} 102"
    width="100%" style="display:block;max-width:430px;margin:8px 0;font:600 13px var(--font-mono)">
    ${text(16,21,'A')}${text(16,55,'B')}${text(16,89,'In?')}${cells}</svg>`;
}

export function countingPanels(report,rule,example) {
  const toy=countingExample(rule,example);
  const {counts,support}=report.results.primary;
  const compatible=(rule==='pooled'?counts.pooledOnly:counts.binaryOnly)+counts.both;
  const meaning=rule==='pooled'
    ?'First compare each tissue label, then add the matches. A location must have the same tumor label in both workflows.'
    :'First merge the tumor labels in each workflow. A location counts whenever both workflows mark tumor there.';
  const explanation=example==='disagree'
    ?`At the outlined location, A marks enhancing tumor and B marks nonenhancing tumor. ${rules[rule]}
      counting ${rule==='pooled'?'excludes':'includes'} that location.`
    :'Both workflows agree on the six tumor labels. Either rule gives the same count.';
  const result=`${compatible} of ${support} eligible rows fit this rule.`;
  const generated=`${toy.matched} of ${toy.tumor} tumor locations count.`;
  return {
    result:`<h3>Published table · ${rules[rule]}</h3><p>${meaning}</p><p><strong>${result}</strong></p>`,
    demo:`<figcaption><strong>Generated example · ${generated}</strong></figcaption>${diagram(toy)}
      <p class="small">${explanation} Neither rule counts the two background locations.</p>
      <p class="small muted">A and B are invented workflows. ET means enhancing tumor, NET nonenhancing tumor,
        ED edema and BG background. The bottom row marks included locations with a check.</p>`,
    status:`${rules[rule]}. ${result} Generated example. ${generated} ${explanation}`
  };
}

export async function enableConsistency(panel,agreement) {
  let verified;
  try { verified=await verifiedConsistency(agreement); }
  catch {
    panel.innerHTML=notice('Counting audit unavailable. Its verification failed. The earlier whole-tumor result remains withheld.','warn');
    return;
  }
  panel.innerHTML=auditBody(verified.report);
  const rule=$('#ia-count-rule',panel), example=$('#ia-example',panel);
  function paint() {
    const {result,demo,status}=countingPanels(verified.report,rule.value,example.value);
    $('#ia-audit-result',panel).innerHTML=result;
    $('#ia-demo',panel).innerHTML=demo;
    $('#ia-audit-status',panel).textContent=status;
  }
  rule.onchange=example.onchange=paint;
  $('#ia-audit-export',panel).onclick=()=>download('Cerebro-IvyGAP-Consistency.json',verified.raw);
  paint();
}
