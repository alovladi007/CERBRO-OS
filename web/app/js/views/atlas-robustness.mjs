import {table,metric,download} from '../ui.mjs';
import {blocks,plan,verifiedComparison} from '../../../lib/atlas-robustness.mjs';
import {evidence} from '../../../lib/connectome-evidence.mjs';

const names=['Within left','Within right','Across sides, nonmatching'];
const f=v=>v===null?'Undefined':v.toFixed(4);
const percent=v=>v===null?'Undefined':(100*v).toFixed(2)+'%';
const number=n=>n.toLocaleString('en-US');
export const robustnessPanel=`<section class="card">
  <div class="eyebrow">Sensitivity · same group maps</div>
  <h2>Does agreement depend on the strongest connections?</h2>
  <p>Separate the connections into three groups. Within each group, account for the typical strength of each region. This gives each region a separate adjustment for connections within and across hemispheres.</p>
  <label class="field">How to compare connections
    <select id="align-transform">
      <option value="original">Use original values</option>
      <option value="clipped">Limit both tails to the 2.5th and 97.5th percentiles</option>
      <option value="ranks">Rank connections within each group</option>
    </select>
  </label>
  <div id="align-blocks" aria-live="polite"></div>
  <h3>Do left-right differences also agree?</h3>
  <p>Pair each connection with its mirror image. Add their adjusted values to measure their shared pattern and subtract them to isolate the difference. Compare EEG with fMRI using cosine similarity from −1 to 1. This table always uses the original values before adjustment.</p>
  <div id="align-mirror"></div>
  <details><summary>How to interpret the mirrored connections</summary>
    <p>Within a hemisphere, pair the left connection with its counterpart on the right. Across hemispheres, pair a connection from left A to right B with left B to right A. Matching regions across sides have only one direct link each and are excluded.</p>
    <p>The difference share gives the percentage of squared residual magnitude in the differences. A small share can make that comparison sensitive to measurement noise. This calculation cannot separate the effects of distance or spatial smoothness. The two atlases cover the same people.</p>
    <a href="https://github.com/alovladi007/CERBRO-OS/blob/${plan}/docs/ATLAS-ROBUSTNESS-PLAN.md">Read the analysis plan</a>
  </details>
  <div class="actions"><button class="btn" id="align-block-export" disabled>Export class and mirror results</button></div>
</section>`;

export function blockTable(report,mode){
  const {scores,equalBlockMean}=report.results[mode];
  const description={original:'Values are unchanged before adjustment.',
    clipped:'Values outside the two percentiles are replaced with the nearest cutoff before adjustment.',
    ranks:'Tied connections receive their average rank before adjustment.'};
  return `<div class="metrics">
    ${metric('Mean adjusted r',f(equalBlockMean),'Each of the three groups counts equally')}
    ${metric('Matching links omitted',report.omittedHomologues,'One per bilateral pair')}
    </div>
    ${table(['Connections','Count','Before adjustment','After adjustment'],blocks.map((key,i)=>{
      const row=scores[key];return [names[i],number(row.n),f(row.raw),f(row.adjusted)];
    }),{numeric:[1,2,3]})}
    <p>${description[mode]} The mean of three correlations differs from a correlation over all connections in the original analysis.</p>`;
}

export function mirrorTable(report) {
  return table(['Mirror pairs','Pairs','Shared similarity','Difference similarity','EEG difference share','fMRI difference share'],
    ['within','cross'].map((k,i)=>{
      const row=report.mirror[k];
      return [i?'Across hemispheres':'Within hemispheres',number(row.pairs),f(row.shared),f(row.difference),
        percent(row.alphaFraction),percent(row.fmriFraction)];
    }),{numeric:[1,2,3,4,5]});
}

export function wireRobustness(get) {
  const mode=get('transform'),output=get('blocks'),mirror=get('mirror'),save=get('block-export');
  let generation=0;
  return async name=>{
    const token=++generation;
    mode.disabled=save.disabled=true;
    save.onclick=mode.onchange=null;
    output.textContent='Checking map fingerprints…';
    mirror.textContent='';
    try{
      const report=await verifiedComparison(evidence.studies[name+'-full'].atlas,name);
      if(token!==generation || !output.isConnected)return;
      mode.onchange=()=>{output.innerHTML=blockTable(report,mode.value);};
      mode.onchange();
      mirror.innerHTML=mirrorTable(report);
      save.onclick=()=>download('Cerebro-'+name+'-Map-Comparison.json',JSON.stringify({...report,
        doi:evidence.doi,attribution:evidence.attribution,license:'CC BY 4.0',
        limitations:'Group maps only. No spatial null model or inference about individuals.'},null,2));
      mode.disabled=save.disabled=false;
    }catch{
      if(token===generation)output.textContent='Could not verify the group maps. Check the study version and secure browser context.';
    }
  };
}
