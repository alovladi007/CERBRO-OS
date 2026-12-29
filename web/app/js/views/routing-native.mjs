import { $, pageHead, table, metric, download } from '../ui.mjs';
import { readNative, conditions, nativeDigest } from '../../../lib/routing-native.mjs';

const points = n => (n > 0 ? '+' : '') + n.toFixed(2);
const effect = pair => points(pair.changePP) + ' pp';
const interval = pair => pair.interval95.map(points).join(' to ') + ' pp';

function describe(row, scenario) {
  const {absolute: a, relative: b, paired} = row;
  const fault = Object.hasOwn(paired, 'swap');
  const key = fault ? 'swap' : 'fullyCorrect';
  const q = paired[key];
  const groups = [
    ['fullyCorrect','All decisions correct'],
    ['anyError','At least one wrong assignment'],
    ['anyAbstention','At least one unresolved channel'],
    ['anyIneligible','Any assignment to an ambiguous or substituted input'],
    ['unaffectedComplete','All unaffected channels correct']
  ];
  if (fault) groups.unshift(['swap','Both swapped channels recovered'],
    ['delay','Five-sample delay recovered'],['unresolvedSwap','At least one swap channel unresolved'],
    ['wrongSwap','At least one wrong swap assignment']);
  const counters = groups.filter(([k]) => Object.hasOwn(a,k)).map(([k,l])=>[l,a[k],b[k]]);
  const expected = {
    fault:'The reference and device should match after exchanging C3 and C4 and correcting the delay in FC3.',
    noisy:'The same faults are present with five times the noise amplitude. Compare how often either rule declines to decide.',
    synchronous:'Every channel should match itself at lag zero. Any unresolved channel prevents a complete match.',
    differentRun:'None of the ten signals is synchronous. A correct decision here requires declining every match.',
    substitution:'C3 comes from a different recording. Leave it unresolved and recover the other nine.',
    duplicate:'Two device channels contain noisy copies of C4. Decline both and recover the other eight.',
    identical:'C3 and C4 are identical on both sides. Neither assignment can be identified. Recover the other eight.'
  };
  return `<p>${expected[scenario]}</p>
    <h3>${fault ? 'Both swap channels recovered at lag zero' : 'All ten decisions correct'}</h3>
    <div class="metrics">${metric('Absolute margin',a[key]+' / 109','Original rule')}
      ${metric('Relative margin',b[key]+' / 109','Experimental rule')}
      ${metric('Paired change',effect(q),'Relative minus absolute')}
      ${metric('95% interval',interval(q),'10,000 person-level draws')}</div>
    <p>Both rules succeeded for ${q.both} people. Only the relative rule succeeded for ${q.relativeOnly}, only the absolute rule for ${q.absoluteOnly} and neither for ${q.neither}.</p>
    ${table(['Outcome by person','Absolute','Relative'],counters,{numeric:[1,2]})}
    <p class="small">Each row counts people out of 109. Rows can overlap. A correct control decision may require leaving a channel unresolved. An unresolved channel never counts as a recovered signal.</p>
    <details><summary>Channel counts and additional intervals</summary>
      ${table(['Decisions across 1,090 channels','Absolute','Relative'],
        [['Wrong assignments',a.erroneousChannels,b.erroneousChannels],
        ['Unresolved',a.unresolvedChannels,b.unresolvedChannels],
        ['Claims on ineligible inputs',a.ineligibleClaims,b.ineligibleClaims]],{numeric:[1,2]})}
      ${table(['Paired endpoint','Difference','95% interval'],Object.entries(paired).map(([k,v])=>
        [({swap:'Both swapped channels',delay:'Delay',fullyCorrect:'All decisions'})[k],effect(v),interval(v)]))}
      <p>Differences are in percentage points (pp). Intervals use the same 10,000 whole-person resamples across comparisons. Only the imagery swap with 1 µV noise was the primary endpoint.</p>
    </details>`;
}

export async function renderRoutingNative(main) {
  const {report,raw} = await readNative();
  if (!main.isConnected) return;
  main.innerHTML = pageHead('Research / Signal reliability', 'Recovering a channel swap',
    'Compare two rules on real EEG with known software changes. Each person contributed an imagery run, a movement run and a separate control recording.',
    '<a class="btn" href="#research-labs/signal-audit">Test a paired recording</a><a class="btn" href="#research-labs/sleep-routing">Compare different nights</a><button id="rn-export" class="btn primary">Export comparison</button>')+
    `<section class="card"><div class="eyebrow">109 people · 327 recordings · 10 channels</div>
      <h2>What changed with a relative margin?</h2>
      <p>In the primary test the experimental rule recovered both swapped channels for 50 additional people. With stronger noise it recovered the entire map for only 68 of 109 people in that same run.</p>
      <div class="grid2">
        <label class="field">Recording<select id="rn-run"><option value="08">Imagery · run 08</option><option value="03">Movement · run 03</option></select></label>
        <label class="field">Test condition<select id="rn-condition">${Object.entries(conditions).map(([k,l])=>'<option value="'+k+'">'+l+'</option>').join('')}</select></label>
      </div><div id="rn-summary" aria-live="polite"></div>
    </section>
    <section class="card"><h2>Where the rules disagree</h2>
      <p>Similar scalp signals can have nearly equal correlations. Both rules search first differences for the best channel and lag within eight samples in either direction. Neither accepts correlations below 0.80 or allows two accepted claims on one source.</p>
      <p>The original rule requires a lead of 0.05. The experimental rule requires a 20% reduction in unexplained variation relative to the runner-up and the same winner in at least three quarters of the recording.</p>
      <p>Neither test run produced a wrong control assignment under the experimental rule. For one condition and one run, zero errors in 109 independent people still allows a one-sided 95% upper bound of ${(100*report.zeroUpper95).toFixed(2)}%. The same people appear in both runs.</p>
      <p>The error was introduced in software. Physical faults, unshared clocks and new devices remain untested. The original rule stays the default.</p></section>
    <section class="card"><h2>Why the first comparison stopped</h2>
      <p>The resting control clock differed from the task clock in three people. We stopped the original comparison and specified movement run 07 as the new control for everyone before restarting. The new comparison kept all 109 people at their native rates, 106 at 160 Hz and three at 128 Hz.</p>
      <p>Python and JavaScript agreed on all ${report.decisionsChecked.toLocaleString('en-US')} decisions, including abstentions. The download contains the amended comparison, file digests and all paired results.</p>
      <p class="small" style="overflow-wrap:anywhere">SHA-256 <code>${nativeDigest}</code></p>
      <p class="small">Schalk G (2009). <a href="https://doi.org/10.13026/C28G6P" target="_blank" rel="noopener noreferrer">EEG Motor Movement/Imagery Dataset</a>. PhysioNet, version 1.0.0, ODC-By 1.0. These recordings are part of the full signal audit.</p>
    </section>`;
  const run = $('#rn-run',main), scenario = $('#rn-condition',main);
  const update = () => { $('#rn-summary',main).innerHTML = describe(report.results[run.value][scenario.value],scenario.value); };
  run.onchange = scenario.onchange = update;
  $('#rn-export',main).onclick = () => download('cerebro-routing-comparison.json',raw);
  update();
}
