import {$,pageHead,metric,notice,download} from '../ui.mjs';
import {verifiedSleepTransfer,transferProfile} from '../../../lib/sleep-transfer.mjs';
import {transferScopes,transferMixes,sleepTransferGroup} from '../../../lib/public-sleep-comparisons.mjs';

const labels=['Wake','Stage 1','Stage 2','Deep sleep','REM'];
const n=x=>x.toLocaleString('en-US');
const pct=x=>(100*x).toFixed(1)+'%';
const pp=x=>(x>0?'+':x<0?'−':'')+(100*Math.abs(x)).toFixed(2)+' pp';
const options=items=>Object.entries(items).map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join('');

function dataTable(title,headers,rows) {
  return '<div class="table-wrap" tabindex="0" role="region" aria-label="'+title+'"><table aria-label="'+title+'">'+
    '<thead><tr>'+headers.map((label,i)=>'<th scope="col"'+(i?' class="num"':'')+'>'+label+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(([label,...cells])=>'<tr><th scope="row">'+label+'</th>'+
      cells.map(value=>'<td class="num">'+value+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

// Native text stays readable at phone widths. All five stages use the same scale.
function stageFigure(p) {
  return '<figure class="transfer-figure"><figcaption><strong>Which stages drive the difference?</strong>'+
    '<span class="small muted">Contribution to the selected gap in percentage points</span></figcaption>'+
    '<div class="transfer-axis" aria-hidden="true"><span>−10</span><span>0</span><span>+10</span></div>'+
    p.stages.map(({contribution},i)=>{
      const end=50+500*contribution;
      return '<div class="transfer-bar"><span>'+labels[i]+'</span>'+
        '<svg width="100%" height="24" aria-hidden="true">'+
        '<line x1="0%" x2="100%" y1="12" y2="12" stroke="var(--line)"/>'+
        '<line x1="50%" x2="'+end+'%" y1="12" y2="12" stroke="var(--chart-'+
        (contribution<0?2:1)+')" stroke-width="10"/>'+
        '<line x1="50%" x2="50%" y1="0" y2="24" stroke="var(--ink)"/></svg>'+
        '<span class="mono">'+pp(contribution)+'</span></div>';
    }).join('')+
    '<p class="small muted">A negative bar favors Cassette. A positive bar favors Telemetry.'+
    '. For each stage, subtract its weighted Cassette gain from its weighted Telemetry gain.</p></figure>';
}

function counts(r) {
  return '<details><summary>Check the original counts</summary>'+
    '<p>Gain equals corrections minus new errors, divided by the number of retained 30-second epochs. The weights above do not change these counts.</p>'+
    ['cassette','telemetry'].map((id,i)=>{
      const name=i?'Telemetry':'Cassette';
      return '<h3>'+name+' · '+n(r[id].epochs)+' epochs</h3>'+
        dataTable(name+' paired decisions',['Stage','Epochs','Corrected','New errors','Gain'],
          r[id].rows.map((v,j)=>[labels[j],n(v.epochs),n(v.corrected),n(v.lost),pp(v.gain)]));
    }).join('')+'</details>';
}

function explain(r) {
  return '<h2>Why the observed gains differ</h2>'+
    '<p>The actual gap of <strong>'+pp(r.difference)+'</strong> combines two changes. '+
    'The share of each stage shifted, and the added eye channel performed differently within each stage.</p>'+
    '<div class="metrics">'+metric('Change in stage shares',pp(r.symmetric.composition))+
    metric('Change within stages',pp(r.symmetric.withinStage))+'</div>'+
    '<p class="small muted">Each term averages the two possible orders of changing the shares and the stage gains. The terms explain the observed gap, independent of the selected weighting.</p>'+
    '<details><summary>Check both calculation orders</summary>'+
    dataTable('Two paths between the observed results',['First change','Stage shares','Within stages'],
      [['Shares',r.sharesFirst],['Gains',r.gainsFirst],['Average',r.symmetric]].map(([label,v])=>
        [label,pp(v.composition),pp(v.withinStage)]))+'</details>';
}

function sensitivity({telemetryEpochs,excluded,bounds}) {
  const range=values=>values.map(pp).join(' to ');
  return '<h2>What could missing predictions change?</h2>'+
    '<p>The amplitude screen excluded '+n(excluded)+' of '+n(telemetryEpochs)+' rated Telemetry epochs. '+
    'Allowing each one to help or hurt the model puts the full-recording difference anywhere from <strong>'+
    range(bounds.difference)+'</strong>. Even its sign is uncertain.</p>'+
    '<p class="small muted">These are worst-case limits on all rated epochs. No excluded epoch received a prediction. '+
    'The limits apply to full recordings only and have no confidence level.</p>'+
    '<details><summary>Inspect each range</summary>'+
    dataTable('Worst-case ranges',['Measure','Lower','Upper'],[
      ['Telemetry gain','telemetryGain'],['Observed mix gap','difference'],['Telemetry at Cassette shares','telemetryAtCassetteMix'],
      ['Stage shares','composition'],['Within stages','withinStage']].map(([label,id])=>[label,...bounds[id].map(pp)]))+
    '<p>Different endpoints can require different assumptions. Do not add them.</p></details>';
}

export async function renderSleepTransfer(main,variant='full-observed') {
  const root=document.createElement('div');
  root.id='sleep-transfer';
  root.innerHTML='<p role="status">Checking paired counts and recording coverage…</p>';
  main.replaceChildren(root);
  if(!Object.hasOwn(sleepTransferGroup.variants,variant)) {
    root.innerHTML=notice('Unknown sleep comparison. <a href="#research-labs/sleep-transfer">Open the full recordings</a>.','warn');
    return;
  }
  let report;
  try { report=await verifiedSleepTransfer(); }
  catch {
    root.innerHTML=notice('The installed sleep studies could not be verified. Comparison and export are unavailable.','warn');
    return;
  }
  root.innerHTML=pageHead('Sleep physiology / Sleep-EDF Expanded','Does the eye channel help in both studies?',
    'Compare how much adding eye movements (EOG) to EEG changed agreement with human sleep ratings.',
    '<a class="btn" href="#research-labs/sleep-validation">Sleep validation</a>')+
    '<section class="card"><div class="grid2">'+
    '<label class="field">Recording window<select id="transfer-scope">'+options(transferScopes)+'</select></label>'+
    '<label class="field">Stage weights<select id="transfer-mix">'+options(transferMixes)+'</select></label></div>'+
    '<div id="transfer-summary" role="status" aria-atomic="true"></div>'+
    '<div id="transfer-stages"></div>'+
    '<div class="actions"><a id="transfer-save" class="btn primary">Reproduce and save</a>'+
    '<button type="button" class="btn" id="transfer-export">Export comparison</button></div></section>'+
    '<div class="grid2"><section class="card" id="transfer-explain"></section>'+
    '<section class="card">'+sensitivity(report.allRatedSensitivity)+'</section></div>'+
    '<section class="card"><h2>How to interpret the comparison</h2>'+
    '<p>Sleep Cassette used 153 nights from 78 people, with each person held out of training for their evaluation. '+
    'The Telemetry study applied models refitted on all Cassette data to 44 nights from 22 people. Both studies used linear classifiers.</p>'+
    '<p>Each retained epoch counts once before reweighting. These are pooled changes in agreement. '+
    'People contribute many epochs, so these totals cannot give a participant-level confidence interval. '+
    'Study conditions, people and training samples differ. The comparison cannot assign the change to a single cause.</p>'+
    '<p class="small">Kemp B (2013) · <a href="https://doi.org/10.13026/C2X676" target="_blank" rel="noopener noreferrer">Sleep-EDF Expanded 1.0.0</a> · PhysioNet · ODC-By 1.0. Research use only.</p>'+
    '<details><summary>Source fingerprints</summary><p>The digest covers the ordered list of pinned inputs and the frozen plan. '+
    'The first three hashes use the serialized module data. The remaining hashes use the original files.</p>'+
    '<code>'+report.digest+'</code>'+Object.entries(report.pins).map(([k,v])=>'<p>'+k+'<br><code>'+v+'</code></p>').join('')+'</details></section>';

  const el=id=>$('#transfer-'+id,root);
  const [initialScope,initialMix]=variant.split('-');
  el('scope').value=initialScope;
  el('mix').value=initialMix;
  function draw() {
    const scope=el('scope').value,mix=el('mix').value;
    const p=transferProfile(report,scope,mix),r=report.retained[scope];
    const selected=scope+'-'+mix;
    el('summary').innerHTML='<div class="eyebrow">'+(mix==='observed'?'Observed gain':'Reweighted scenario')+
      ' · percentage points (pp)</div><div class="metrics">'+
      metric('Cassette',pp(p.cassette),n(r.cassette.epochs)+' retained epochs')+
      metric('Telemetry',pp(p.telemetry),n(r.telemetry.epochs)+' retained epochs')+
      metric('Telemetry minus Cassette',pp(p.difference),'Difference in gain')+'</div>'+
      '<p>'+(mix==='observed'?'Each study keeps its own mix of stages. Choose a common weighting to compare the models under the same mix.':
        'Both studies now use '+transferMixes[mix].toLowerCase()+'. Each stage keeps its original gain. No predictions were refitted.')+'</p>'+
      (scope==='sleepContext'?notice('This window uses the first and last rated sleep epochs with 30 minutes on each side. It requires knowing the ratings in advance.','warn'):'');
    el('stages').innerHTML=stageFigure(p)+
      '<details><summary>Compare weights and gains by stage</summary>'+
      dataTable('Weights and recall gains',['Stage','Cassette weight','Telemetry weight','Cassette gain','Telemetry gain'],
        p.stages.map((s,i)=>[labels[i],pct(s.first),pct(s.second),pp(s.cassetteGain),pp(s.telemetryGain)]))+
      '<p>Deep sleep combines stages 3 and 4. The sum of the five contributions equals the difference before rounding.</p></details>'+counts(r);
    el('explain').innerHTML=explain(r);
    el('save').href='#research-labs/reproduce/telemetry/sleepTransfer/'+selected;
    el('export').onclick=()=>download('sleep-transfer-'+selected+'.json',JSON.stringify({
      ...report,selection:{scope,mix},profile:p,units:'fraction',limits:sleepTransferGroup.limits
    },null,2)+'\n');
  }
  el('scope').onchange=el('mix').onchange=draw;
  draw();
}
