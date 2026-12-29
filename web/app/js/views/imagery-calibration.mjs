import {$,esc,pageHead,notice,metric,download} from '../ui.mjs';
import {calibrationComparison,calibrationPairs,imageryCalibrationDigest,verifiedImageryCalibration}
  from '../../../lib/imagery-calibration.mjs';
import {imageryBlendDigest,verifiedImageryBlend} from '../../../lib/imagery-blend.mjs';

const names={donor:'Donor only',personal:'Personal · 1 run',blend:'Blend · 1 run',
  personalTwo:'Personal · 2 runs',blendTwo:'Blend · 2 runs'};
const cases={post:'Central EEG after cue',pre:'Central EEG before cue',anterior:'Anterior EEG after cue',
  realMinusShuffled:'Real vs shuffled labels'};
const warnings={
  post:'The central EEG window starts 0.75 seconds after each cue and lasts two seconds.',
  pre:'This window ends 0.25 seconds before the cue. Earlier instructions and the order of cues may still influence it.',
  anterior:'These ten anterior electrodes can capture brain activity and artifacts. They provide no direct measure of eye movements or gaze.',
  realMinusShuffled:'Only the personal calibration labels were shuffled. The donor and all test labels stayed fixed. '+
    'A shuffled blend can remain informative because the donor learned from genuine labels.'
};
const n=x=>x.toLocaleString('en-US');
const pct=x=>(100*x).toFixed(2)+'%';
const pp=x=>(x>0?'+':'')+(100*x).toFixed(2)+' pp';
const interval=(row,fmt=pp)=>row.bootstrap95.map(fmt).join(' to ');
const sum=x=>x.reduce((a,b)=>a+b,0);

function table(label,headers,rows) {
  return '<div class="table-wrap" tabindex="0" role="region" aria-label="'+label+'"><table aria-label="'+label+'">'+
    '<thead><tr>'+headers.map((h,i)=>'<th scope="col"'+(i?' class="num"':'')+'>'+h+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(([title,...values])=>'<tr><th scope="row" style="white-space:normal;border-color:var(--line)">'+
    title+'</th>'+values.map(value=>'<td class="num">'+value+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

function plot(report) {
  // A common 40–70% scale covers all five post-cue intervals. Text stays readable at mobile widths.
  const x=v=>((v-.4)/.3*100)+'%';
  return '<figure id="ic-plot" style="max-width:740px;margin:16px 0">'+
    '<figcaption>Mean balanced accuracy on run 12. Lines show 95% participant bootstrap intervals. '+
    'The dashed mark shows the 50% reference.</figcaption>'+
    ['donor','personal','blend','personalTwo','blendTwo'].map(key=>{
      const model=report.models.post[key], [lo,hi]=model.bootstrap95;
      return '<div style="margin-top:16px"><strong>'+names[key]+' · '+pct(model.value)+'</strong>'+
        '<span class="small muted"> ('+interval(model,pct)+')</span>'+
        '<svg width="100%" height="22" aria-hidden="true" style="display:block">'+
        '<line x1="0" x2="100%" y1="11" y2="11" stroke="currentColor" opacity=".2"/>'+
        [40,45,50,55,60,65,70].map(t=>'<line x1="'+x(t/100)+'" x2="'+x(t/100)+
          '" y1="1" y2="21" stroke="currentColor" '+(t===50?'stroke-dasharray="3 2"':'opacity=".2"')+'/>').join('')+
        '<line x1="'+x(lo)+'" x2="'+x(hi)+'" y1="11" y2="11" stroke="var(--accent)" stroke-width="4"/>'+
        '<circle cx="'+x(model.value)+'" cy="11" r="6" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="1.5"/></svg></div>';
    }).join('')+'<div class="small muted" aria-hidden="true" style="display:flex;justify-content:space-between">'+
    [40,45,50,55,60,65,70].map(i=>'<span>'+i+'%</span>').join('')+'</div></figure>';
}

function pairNames(scope,key) {
  if(scope==='realMinusShuffled') return [names[key]+' · real',names[key]+' · shuffled'];
  return key.split('-').map(id=>names[id]);
}

function selector(scope) {
  return calibrationPairs[scope].map(key=>'<option value="'+key+'">'+pairNames(scope,key).join(' vs ')+'</option>').join('');
}

function compare(report,scope,key) {
  const {first,second,paired,bySide,shuffled}=calibrationComparison(report,scope,key);
  const [a,b]=pairNames(scope,key);
  const label=scope==='post' && key==='blend-personal'?'Primary comparison':'Secondary comparison';
  const result='<strong>'+pp(paired.value)+'</strong> (95% paired interval '+interval(paired)+')';
  const repeats=shuffled?'Each of the '+n(report.testTrials)+' trials is counted '+paired.repeats+
    ' times in the decision counts to compare the real model with each label shuffle. '+
    'The accuracy estimates average the shuffles within each person first.':'The counts cover the same '+n(report.testTrials)+' cues for both models.';
  return '<div class="eyebrow">'+label+'</div><h3>'+a+' minus '+b+'</h3>'+
    '<p>'+result+'. Positive differences favor the first method. A point (pp) is one percentage point.</p>'+
    '<p class="small muted">'+warnings[scope]+'</p>'+
    '<div class="metrics">'+metric('Better',paired.improved,'people')+metric('Tied',paired.tied,'people')+
      metric('Worse',paired.declined,'people')+metric('Corrections',n(sum(paired.corrected)),'wrong to right')+
      metric('Losses',n(sum(paired.lost)),'right to wrong')+'</div>'+
    table('Mean accuracy by person',['Method','Balanced accuracy','95% interval'],[[a,first],[b,second]].map(([title,row])=>
      [title,pct(row.value),interval(row,pct)]))+
    '<p class="small muted">Accuracy averages the left and right recalls for each person, then gives all '+
      report.targets+' people equal weight. The paired interval uses the differences within people.</p>'+
    '<h3>Which decisions changed?</h3><p>'+repeats+'</p>'+
    table('Paired decisions by instruction',['Decision','Left','Right','Total'],
      [['Both correct','bothCorrect'],['First only correct','corrected'],['Second only correct','lost'],
       ['Both wrong','bothWrong'],['Total','total']].map(([title,field])=>
        [title,n(bySide[0][field]),n(bySide[1][field]),n(bySide[0][field]+bySide[1][field])]))+
    '<p class="small muted">Each decision has equal weight in this table. The mean accuracy above weights people equally. '+
      'Counts can move in a different direction from the paired mean.</p>';
}

const auditSettings={postOne:'After cue · 1 personal run',postTwo:'After cue · 2 personal runs',
  preOne:'Before cue · 1 run',anteriorOne:'Anterior EEG · 1 run'};

function auditComparison(group,key) {
  const {cueTables:t,participantBounds:bounds,signMargins:s}=group;
  const {cells,conflicts,cues,conflictHits:h}=t.pooled;
  const range=values=>values.join(' to ');
  const signed=v=>(v>0?'+':'')+v;
  const choices=cells.followDonorRight+cells.followDonorWrong;
  const setting={
    postOne:'The blend gained 28 correct cues over personal alone and lost three against donor alone.',
    postTwo:'The near tie with the donor hides fewer correct left decisions and more correct right decisions.',
    preOne:'Earlier instructions and cue order may still influence the pre-cue window.',
    anteriorOne:'The changes on left and right nearly cancel. Anterior EEG cannot establish gaze.'
  };
  return '<h3>'+auditSettings[key]+'</h3>'+
    '<p>The donor and personal models disagreed on <strong>'+conflicts+' of '+cues+' cues</strong>. '+
    'The blend classified <strong>'+h.blend+'</strong> correctly, compared with '+h.donor+
    ' for the donor and '+h.personal+' for the personal model. '+setting[key]+'</p>'+
    table('Correct decisions on disputed cues',['Instruction','Disputed','Blend','Donor','Personal','Blend minus donor'],
      [['Left',t.left],['Right',t.right],['Total',t.pooled]].map(([label,row])=>[label,row.conflicts,
        row.conflictHits.blend,row.conflictHits.donor,row.conflictHits.personal,signed(row.netVsDonor)]))+
    '<p>The blend followed the donor on '+choices+' disputed cues ('+cells.followDonorRight+' correct) '+
    'and the personal model on '+(conflicts-choices)+' ('+cells.followPersonalRight+' correct). '+
    'On the remaining cues both were correct '+cells.bothRight+' times and wrong '+cells.bothWrong+' times.</p>'+
    '<h3>How many people did better than with either model?</h3>'+
    '<p><strong>'+range(bounds.strictlyAboveBoth)+' of 40</strong> had higher balanced accuracy with the blend than with both components. '+
    range(bounds.strictlyBelowBoth)+' did worse than both. These bounds reflect the missing overlap in three paired counts. '+
    'They carry no confidence level.</p>'+
    table('Balanced accuracy over all cues for each person',['Blend against','Better','Tied','Worse','Fair signs'],
      [['Personal',s.blendPersonal],['Donor',s.blendDonor]].map(([name,row])=>[name,row.wins,row.ties,
        row.losses,pct(row.fairSignReference.fraction)]))+
    '<p class="small muted">Each person counts once across all their test cues. Personal beat donor for '+
    s.personalDonor.wins+' people, tied for '+s.personalDonor.ties+' and lost for '+s.personalDonor.losses+'. '+
    (key==='postOne'?'Of the 17 who beat the donor with the blend, at most 12 could do as well or better with personal alone. That leaves at least five beating both. ':'')+
    'The fair signs column gives the fraction of independent, equally likely win or loss sequences reaching at least '+
    'the observed wins after removing ties. The shared donor fit and repeated use of these targets make it a descriptive reference only.</p>';
}

async function mountBlend(panel,original){
  let audit;
  try { audit=await verifiedImageryBlend(original); }
  catch {
    panel.innerHTML=notice('The secondary disagreement audit failed verification. Its results are unavailable.','warn');
    return;
  }
  panel.innerHTML='<div class="eyebrow">Exploratory secondary audit</div><h2>When the two models disagree</h2>'+
    '<p>This audit reuses the published counts for the same 40 people. It gives equal weight to each disputed cue. '+
    'The blend averages the two signed scores. A score of zero predicts right.</p>'+
    '<label class="field">Audit setting<select id="ic-blend-condition" aria-controls="ic-blend-results">'+
    Object.entries(auditSettings).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></label>'+
    '<div id="ic-blend-results"></div><p class="small muted" role="status" id="ic-blend-status"></p>'+
    '<button type="button" class="btn" id="ic-blend-export">Export secondary audit JSON</button>'+
    '<p class="small muted">Audit SHA-256 <code class="review-digest">'+imageryBlendDigest+'</code></p>';
  const select=$('#ic-blend-condition',panel);
  select.onchange=()=>{
    const key=select.value, group=audit.report[key];
    $('#ic-blend-results',panel).innerHTML=auditComparison(group,key);
    $('#ic-blend-status',panel).textContent=auditSettings[key]+' · '+group.cueTables.pooled.conflicts+
      ' disputed cues. The audit selector changes only this section.';
  };
  select.onchange();
  $('#ic-blend-export',panel).onclick=()=>download('Cerebro-Imagery-Blend.json',audit.text);
}

function provenance(r) {
  const a=r.acquisition;
  return '<section class="card"><h2>Where the cues came from</h2>'+
    '<p>We screened '+a.screened+' recordings from '+a.candidates+' development participants. '+
    a.invalidRecordings+' recordings failed the original reader checks. Of '+n(a.cues)+' readable cues, '+a.amplitude+
    ' failed the amplitude screen and '+a.droppedWithPerson+' were removed when a participant lacked enough usable trials. '+
    'That left '+n(a.retained)+' trials in '+a.keptRecordings+' recordings.</p>'+
    table('Left and right trial support by role and run',['Group','Run 04','Run 08','Run 12'],
      [['Donors','donor'],['Targets','target']].map(([label,role])=>[label,...['4','8','12'].map(
        run=>r.support[role][run].map(n).join(' / '))]))+
    '<p class="small muted">Each cell gives left / right counts. Donor run 12 served only for integrity and eligibility checks. '+
    'All evaluation used target run 12. Only earlier runs entered model fitting. Eligibility required both sides in all three runs.</p>'+
    '<h3>What the comparison can establish</h3>'+
    '<p>These results use previously studied development recordings. The original holdout remained sealed. '+
    'Repeated runs within one acquisition study cannot establish performance on a different day, device or population. '+
    'The model predicts instructions. Gaze, attention and movement can influence EEG. No independent gaze measurements were available.</p>'+
    '<p>Intervals use 10,000 paired resamples of the 40 target people, conditional on the donor set. '+
    'They have no adjustment for testing multiple comparisons. The 50% reference provides a chance benchmark only.</p>'+
    '<p>'+esc(r.source)+' <a href="https://doi.org/'+esc(r.doi)+'" target="_blank" rel="noopener noreferrer">Dataset DOI</a> · '+esc(r.license)+'</p>'+
    '<details><summary>Verification and fingerprints</summary>'+
    '<p>Offline checks compared two numerical solutions and verified all accepted signal windows. This page checks the published fingerprint, '+
    'trial totals and paired decisions. Recreating the participant intervals requires the private source recordings.</p>'+
    [['Analysis plan',r.protocol],['Release index SHA-256',r.index],['Development tensors SHA-256',r.tensors],
      ['Export SHA-256',imageryCalibrationDigest]].map(([label,value])=>'<p>'+label+' <code class="review-digest">'+esc(value)+'</code></p>').join('')+
    '</details><div class="actions"><button class="btn primary" id="ic-export" type="button">Export full aggregate JSON</button>'+
    '<a class="btn" href="#research-labs/graz-b">Five-session calibration</a></div></section>';
}

export async function renderImageryCalibration(main) {
  let r;
  try {r=await verifiedImageryCalibration();}
  catch {
    main.innerHTML=notice('The imagery comparison failed its integrity checks. Reopen a complete release.','warn');
    return;
  }
  const primary=r.contrasts.post['blend-personal'], donor=r.contrasts.post['blend-donor'];
  main.innerHTML=pageHead('Motor imagery · Development study','How much personal calibration helps',
    'Can examples from other people improve a classifier trained on one person’s left and right hand imagery cues?',
    '<a class="btn" href="#research-labs/motor-imagery">Motor imagery study</a>')+
    '<div class="stack" id="ic-review"><section class="card"><h2>A useful donor baseline</h2>'+
    '<p>Adding a donor model to one personal calibration run improved accuracy by <strong>'+pp(primary.value)+
    '</strong> (95% interval '+interval(primary)+'). '+primary.improved+' people improved and '+primary.declined+' did worse.</p>'+
    '<p>The donor model alone reached <strong>'+pct(r.models.post.donor.value)+'</strong>. '+
    'The blend’s difference from donor alone was '+pp(donor.value)+' ('+interval(donor)+
    '). The data leave the added value of personal calibration uncertain.</p>'+
    '<div class="metrics">'+metric('Donor group',r.donors,'people · runs 04 and 08')+
    metric('Evaluation group',r.targets,'different people')+metric('Later test cues',n(r.testTrials),'run 12 only')+'</div>'+
    plot(r)+'<p>The donor model learns from other people. A personal model uses the target person’s first run (04) or both earlier runs (04 and 08). '+
    'The blend gives equal weight to their signed scores before deciding left or right.</p>'+
    '<p class="small muted">Omitting one donor at a time gave gains of '+pp(r.omitDonor.minimum)+' to '+pp(r.omitDonor.maximum)+
    ' over the one-run personal model. This range measures sensitivity to donor choice.</p></section>'+
    '<section class="card"><h2>Compare the same later cues</h2>'+
    '<p>Switch the input or calibration method to inspect each paired result. Every selection uses the same people and test cues.</p>'+
    '<div class="grid2"><label class="field">Input or control<select id="ic-condition" aria-controls="ic-pair ic-comparison">'+
    Object.entries(cases).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')+'</select></label>'+
    '<label class="field">Methods<select id="ic-pair" aria-controls="ic-comparison"></select></label></div>'+
    '<div id="ic-comparison"></div><p id="ic-status" role="status" class="small muted"></p></section>'+
    '<section class="card"><h2>Signals outside the central window</h2>'+
    '<p>The personal model reached '+pct(r.models.anterior.personal.value)+' on anterior EEG after the cue ('+
    interval(r.models.anterior.personal,pct)+'). Performance there makes it harder to attribute the result to motor signals alone. '+
    'The central blend before the cue reached '+pct(r.models.pre.blend.value)+' ('+interval(r.models.pre.blend,pct)+').</p>'+
    '<p>After shuffling personal labels, the personal model reached '+pct(r.models.shuffled.personal.value)+
    ' and the blend reached '+pct(r.models.shuffled.blend.value)+'. Only the blend kept a donor model trained with real labels.</p></section>'+
    '<section class="card" id="ic-blend"></section>'+provenance(r)+'</div>';
  const root=$('#ic-review',main), scope=$('#ic-condition',root), pair=$('#ic-pair',root);
  function refresh() {
    $('#ic-comparison',root).innerHTML=compare(r,scope.value,pair.value);
    const delta=r.contrasts[scope.value][pair.value];
    $('#ic-status',root).textContent=cases[scope.value]+' · '+pp(delta.value)+' across '+r.targets+' people.';
  }
  scope.onchange=()=>{pair.innerHTML=selector(scope.value);refresh();};
  pair.onchange=refresh;
  scope.onchange();
  $('#ic-export',root).onclick=()=>download('Cerebro-Imagery-Calibration.json',JSON.stringify(r));
  await mountBlend($('#ic-blend',root),r);
}
