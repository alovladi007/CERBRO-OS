import { $, pageHead, metric, table, download, notice } from '../ui.mjs';
import { pairSection, wirePairs } from './imagery-pairs.mjs';
import { wireReplay } from './eeg-replay.mjs';
import { evidence as e } from '../../../lib/motor-imagery-evidence.mjs';

const pct = x => (x*100).toFixed(1)+'%';
const ci = row => row.bootstrap95.map(pct).join(' – ');
const delta = v => (v>0?'+':'')+(v*100).toFixed(2);
const points = row => delta(row.change)+' pp ('+row.bootstrap95.map(delta).join(' to ')+')';
const names = {post:'EEG after cue',pre:'EEG before cue',sequence:'Cue history only',
  frozen:'General model · run 12',personal:'Personal model · run 12'};
const models = e.models;
const labels = ['8–13 Hz','13–20 Hz','20–30 Hz'];
const x = v => 184+(v-.4)*980;

function compare(keys) {
  const h = 50*keys.length+45;
  return `<svg width="100%" viewBox="0 0 700 ${h}" role="img" aria-label="Mean balanced accuracy and paired participant bootstrap intervals" style="display:block;max-width:920px;margin:auto">
    ${[.4,.5,.6,.7,.8].map(v=>`<path d="M${x(v)} 4V${h-30}" stroke="currentColor" opacity="${v===.5?.8:.16}" stroke-dasharray="${v===.5?'4 4':'none'}"/>
    <text x="${x(v)}" y="${h-9}" fill="currentColor" text-anchor="middle">${Math.round(v*100)}%</text>`).join('')}
    ${keys.map((key,i)=>{
      const row = models[key], [lo,hi] = row.bootstrap95;
      return `<g transform="translate(0 ${i*50+30})" fill="currentColor">
        <text y="5" font-size="14">${names[key]}</text><path d="M${x(lo)} 0H${x(hi)}" stroke="currentColor" stroke-width="3"/>
        <circle cx="${x(row.balancedAccuracy)}" r="6"/><text x="690" text-anchor="end" y="5" font-weight="600">${pct(row.balancedAccuracy)}</text></g>`;
    }).join('')}</svg>`;
}

export function renderImagery(main) {
  const a = e.audit, f = e.exploratory, t = f.transitions;
  main.innerHTML = pageHead('Human EEG / Motor imagery','Left or right fist?',
    'People imagined moving a fist in response to a visual target. Can an EEG model predict the instructed side in someone new?')
    + '<p><a href="#research-labs">All laboratories</a> · <a href="#research-labs/physionet">Compare resting EEG</a> · <a href="#research-labs/eeg-transfer">External transfer study</a></p>'
    + `<section class="card">
      <div class="eyebrow">PhysioNet · EEGMMIDB · Runs 04, 08 and 12</div>
      <div class="grid3">${metric('EEG after cue',pct(models.post.balancedAccuracy),'95% interval '+ci(models.post))}
      ${metric('Cue history only',pct(models.sequence.balancedAccuracy),'No EEG input')}
      ${metric('Unseen participants',e.test,e.testTrials.toLocaleString('en-US')+' test trials')}</div>
      <h2>Cue history predicted the answer more often than EEG</h2>
      ${compare(['post','pre','sequence'])}
      <p>The sequence model knew only the previous instruction and the trial number. The EEG models used left–right power differences near C3 and C4. The dashed line marks 50%. Each person counts equally.</p>
      <p class="small muted">After versus before the cue, the difference was ${points(e.differences.timing)}. This paired interval includes zero. Bars show 95% participant bootstrap intervals. pp = percentage points.</p>
    </section>`
    + notice('The visual target and instructed hand always point the same way. These results cannot establish control by thought alone or support a clinical decision.','warn')
    + `<section class="card"><h2>Inspect predictions</h2>
      <label class="field">Evaluation<select id="mi-model">${Object.keys(names).map(k=>`<option value="${k}">${names[k]}</option>`).join('')}</select></label>
      <div id="mi-detail" aria-live="polite"></div>
      <p class="small muted">The table pools trials. For the headline score we average left and right recall within each person, then average across people. Only post-cue EEG on all three runs was the primary test.</p>
    </section>
    ${pairSection}
    <section class="card"><h2>What changes with personal calibration?</h2>
      ${compare(['frozen','personal'])}
      <p>Both models predict run 12 only. The general model learned from ${e.train} other people. The personal model learned from the same person’s runs 04 and 08. The paired change was ${points(e.differences.personalization)}. The interval includes zero.</p>
    </section>
    <section class="card"><div class="eyebrow">Exploratory follow-up · same test people</div>
      <h2>How much did the instructions alternate?</h2>
      <p>${pct(t.switch.total/(t.repeat.total+t.switch.total))} of retained cues with a preceding instruction switched sides. Each run starts with no history.</p>
      ${table(['Instruction','Trials','EEG before · correct','EEG after · correct'],['repeat','switch'].map(k=>[k==='switch'?'Switch':'Repeat',t[k].total,pct(t[k].pre/t[k].total),pct(t[k].post/t[k].total)]))}
      <h3>Does the new EEG window help once history is known?</h3>
      <p>Adding post-cue EEG to a logistic model with cue history and pre-cue EEG lowered log loss from ${f.controlLoss.toFixed(4)} to ${f.extendedLoss.toFixed(4)} nats per trial. The mean improvement was ${f.improvement.toFixed(4)} (95% interval ${f.bootstrap95.map(v=>v.toFixed(4)).join(' – ')}). Lower loss means better probability estimates. We chose this check after seeing the sequence result.</p>
    </section>
    <section class="card"><h2>Motor-region power by frequency</h2>
      <label class="field">Two-second window<select id="mi-window"><option value="post">0.75–2.75 s after the cue</option><option value="pre">2.25–0.25 s before the cue</option></select></label>
      <div id="mi-power"></div><p class="small muted">Values are left minus right local power in dB, first averaged within person and side. Positive values indicate greater power on the left. Both windows use the same retained trials.</p>
    </section>
    <section class="card"><h2>From recordings to trials</h2>
      ${table(['Stage','Count','Reason'],[
        ['Verified recordings',e.files,'109 people × three runs'],
        ['Incompatible recordings',a.invalidRuns,'128 Hz instead of 160 Hz'],
        ['Task cues',a.cues,'Excludes rest annotations'],
        ['Timing exclusions',a.timing,'Incomplete or misaligned windows'],
        ['Amplitude exclusions',a.amplitude,'Local contrast outside 1–300 µV peak to peak'],
        ['Participant exclusions',a.excluded, a.excludedTrials+' otherwise usable trials removed'],
        ['Training',e.train+' people',e.trainTrials+' trials'],
        ['Evaluation',e.test+' people',e.testTrials+' trials']])}
      <p>Each participant needed at least three usable cues per side in every run. We kept the original participant split from the resting EEG study. An independent laboratory has yet to replicate these results.</p>
      <button class="btn" id="mi-export">Export aggregate results</button>
    </section>
    <section class="card"><h2>Reproduce the study locally</h2>
      <p>Select the 327 imagery recordings and SHA256SUMS.txt. Original EDF and losslessly packed .edf.z caches are supported. If both are present, the original takes priority. The browser verifies their hashes and recomputes the trial counts, power and five classification results. Intervals, sign flips and exploratory logistic results come from the Python analysis.</p>
      <label class="field">Local release files<input type="file" id="mi-files" accept=".edf,.edf.z,.txt" multiple></label>
      <div id="mi-folder-label" hidden><label class="field">Or select the release folder
        <input id="mi-folder" type="file" webkitdirectory multiple></label></div>
      <p class="small muted">A folder can contain other runs. Only the required recordings and checksum index are read. Choose a single release. Clear the selection to release local files.</p>
      <button class="btn" id="mi-release" disabled>Clear selection</button>
      <div class="actions"><button class="btn primary" id="mi-run" disabled>Reproduce analysis</button>
      <button class="btn" id="mi-cancel" disabled>Cancel</button><button class="btn" id="mi-record" disabled>Save verification locally</button>
      <button class="btn" id="mi-back">Go to paired counts</button></div>
      <progress id="mi-progress" max="109" value="0" aria-label="Participants processed"></progress><p id="mi-status" role="status"></p>
      <p class="small">Files remain on this device. Uses information from <a href="https://doi.org/${e.doi}">${e.attribution}</a>, made available under <a href="${e.licenseUrl}">Open Data Commons Attribution 1.0</a>.</p>
      <p><a href="https://github.com/alovladi007/CERBRO-OS/blob/${e.protocol}/docs/MOTOR-IMAGERY-PROTOCOL.md">Frozen protocol</a> · <a href="https://github.com/alovladi007/CERBRO-OS/blob/${f.amendment}/docs/MOTOR-IMAGERY-CONTROLS.md">Exploratory plan</a></p>
    </section>`;
  const get = id => $('#mi-'+id,main), model=get('model'), windowSelect=get('window');
  model.onchange = () => {
    const r = models[model.value];
    get('detail').innerHTML = table(['Instructed side','Predicted left','Predicted right'],
      r.confusion.map((v,i)=>[i?'Right':'Left',...v]),{numeric:[1,2]})
      + `<div class="grid3">${metric('Above 50%',r.above,'people')}${metric('Exactly 50%',r.tied,'people')}${metric('Below 50%',r.below,'people')}</div>
        <p>Balanced accuracy ${pct(r.balancedAccuracy)} · 95% interval ${ci(r)}.</p>`
      + (model.value==='post' ? `<p>Participant sign-flip p = ${e.signFlipP.toFixed(5)} against 50%. This test assumes symmetric participant differences. It does not distinguish sources of the signal.</p>` : '');
  };
  windowSelect.onchange = () => {
    const power = e.power[windowSelect.value];
    get('power').innerHTML = table(['Band','Left cue','Right cue'],labels.map((label,k)=>
      [label,...power.map(a=>(10*a[k]).toFixed(2)+' dB')]));
  };
  model.onchange();
  windowSelect.onchange();
  get('export').onclick = () => download('CERBRO-Motor-Imagery.json',JSON.stringify(e,null,2));
  wireReplay(main,get,e,new URL('../../../lib/motor-imagery-worker.mjs',import.meta.url),
    'motor-imagery-verification','Trial counts, power, transitions and five model summaries agree. Paired counts are ready.',wirePairs(get),'imagery');
}
