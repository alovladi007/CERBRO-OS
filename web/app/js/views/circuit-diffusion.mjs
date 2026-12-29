import { $, $$, download, esc, metric, pageHead, table } from '../ui.mjs';
import { loadCircuit, protocol, times, trace } from '../../../lib/circuit-diffusion.mjs';

const plan = 'https://github.com/alovladi007/CERBRO-OS/blob/' + protocol + '/docs/CIRCUIT-DIFFUSION-PLAN.md';
const paper = 'https://doi.org/10.1016/j.neuroimage.2021.117864';
const licenseUrl = 'https://creativecommons.org/licenses/by/4.0/';
const changes = 'Group averaging, clipping negative weights, degree normalization and random walk simulation.';
const pct = (v, digits = 2) => v > 0 && v * 100 < 10 ** -digits
  ? '<' + (10 ** -digits).toFixed(digits) + '%' : (v * 100).toFixed(digits) + '%';
const link = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
const side = (i, n) => i < n / 2 ? 'Left' : 'Right';
const parcel = (c, i) => {
  const name = c.labels[i].slice(c.name === 'desikan' ? (i < c.n / 2 ? 5 : 6) : 1);
  return (i + 1) + ' · ' + side(i, c.n) + ' ' + name.replaceAll('_', ' ');
};
const options = (c, except = -1) => c.labels.map((_, i) => i === except ? '' :
  `<option value="${i}">${esc(parcel(c, i))}</option>`).join('');
const rank = (row, key) => row[key].map((_, i) => i)
  .filter(i => i !== row.source && row[key][i] > 0)
  .sort((i, j) => row[key][j] - row[key][i] || i - j).slice(0, 5);

function destinations(c, row, key, label) {
  const items = rank(row, key);
  return `<div><h3>${label}</h3><div class="fc-ranks" data-ranking="${key}">${items.map(i =>
    `<button type="button" data-destination="${i}" aria-controls="diffusion-values" aria-pressed="false">
      <span>${esc(parcel(c, i))}</span><b>${esc(pct(row[key][i], 3))}</b></button>`).join('')}</div></div>`;
}

// Two ordinal plots with a common, labelled probability scale. All non-source bars
// represent the original mass, including when a large fraction is still at the start.
function hemisphere(c, row, start, scale) {
  const name = side(start, c.n) + ' hemisphere';
  const count = c.n / 2, left = 45, right = 326, width = (right - left) / count;
  const top = 12, mid = 72, bottom = 132, step = scale ? (mid - top) / scale : 0;
  const center = j => left + (j + .5) * width;
  const axis = [top, mid, bottom].map(y => `<path class="${y === mid ? 'axis' : 'grid'}" d="M${left} ${y}H${right}"/>
    <text class="tick" x="${left - 5}" y="${y + 4}" text-anchor="end">${y === mid ? '0' : scale ? pct(scale, 1) : ''}</text>`).join('');
  const numbers = [0, 1, 2, 3, 4].map(k => {
    const j = Math.round((count - 1) * k / 4);
    return `<text class="tick" text-anchor="${k === 4 ? 'end' : k ? 'middle' : 'start'}"
      x="${center(j)}" y="151">${start + j + 1}</text>`;
  }).join('');
  const bars = Array.from({ length:count }, (_, j) => {
    const i = j + start, x = center(j), w = width * .76;
    const a = row.alpha[i] * step, b = row.fmri[i] * step;
    if (i === row.source) return `<g data-start="${i}"><title>${esc(parcel(c, i))} · Start</title>
      <path d="M${x} ${top}V${bottom}" stroke="var(--muted)" stroke-dasharray="2 2"/>
      <circle cx="${x}" cy="0" r="7" fill="var(--ink)"/>
      <text x="${x}" y="3.5" text-anchor="middle" font-size="10" fill="var(--bg-elev)">S</text></g>`;
    return `<g data-parcel="${i}">
      <title>${esc(parcel(c, i))} · Alpha EEG ${esc(pct(row.alpha[i], 3))} · fMRI ${esc(pct(row.fmri[i], 3))}</title>
      <rect data-marker="" x="${x - width / 2}" width="${width}" y="${top - 3}" height="${bottom - top + 6}"
        fill="var(--accent-soft)" stroke="var(--ink)" opacity="0"/>
      <rect x="${x - w / 2}" width="${w}" y="${mid - a}" height="${a}" fill="var(--chart-3)"/>
      <rect x="${x - w / 2}" width="${w}" y="${mid}" height="${b}" fill="var(--chart-2)"/>
      <rect x="${x - width / 2}" width="${width}" y="${top}" height="${bottom - top}" fill="transparent"/>
    </g>`;
  }).join('');
  return `<div><h3>${name}</h3><svg class="chart" role="img" viewBox="0 -10 336 168"
    aria-label="${name}, parcels ${start + 1} to ${start + count}. Alpha EEG above the line, fMRI below. Values in the parcel table.">
    ${axis}${bars}${numbers}</svg></div>`;
}

function method(c) {
  const count = key => c.positive[key].toLocaleString('en-US');
  return `<h2>What the model assumes</h2>
    <p>Each step follows a positive association on a group map. We set negative weights and self-connections
    to zero and divide by the total outgoing weight at each parcel. This leaves ${count('alpha')} positive
    EEG connections and ${count('fmri')} positive fMRI connections. The walk loses information about
    negative associations and absolute connection strength.</p>
    <p>Both atlases use the same 121 sessions from 72 people, with equal weight for each of four centers.
    This educational model cannot show axonal traffic, predict a person’s response to stimulation or guide clinical care.</p>
    <details id="diffusion-math"><summary>Calculation and map fingerprint</summary>
      <p>The starting parcel has probability one. For a transition matrix <em>P</em> with columns summing
      to one, the distribution at time <em>t</em> is <code>exp(t(P − I)) eᵢ</code>.
      The calculation sums Poisson terms 0 through 96 in double precision and checks that each
      distribution sums to one within 10<sup>−10</sup>. No final rescaling is applied.</p>
      <p>To compute total variation distance, remove the starting parcel from each distribution, divide by its remaining
      mass and take half the sum of the absolute differences. The result describes this starting parcel only.</p>
      <p>Map SHA-256<br><code>${esc(c.pin)}</code></p>
    </details>
    <hr class="divider">
    <h3>Data and attribution</h3>
    <p class="small">${esc(c.attribution)} ${changes}</p>
    <p class="small">${link('https://doi.org/' + c.doi, 'Zenodo v1')} · ${link(licenseUrl, c.license)} ·
      ${link(paper, 'Study paper')} · ${link(plan, 'Analysis plan')} ·
      <a href="#research-labs/atlas-alignment">Compare the group maps</a></p>`;
}

function record(c, row, inspected) {
  const { name, pin, n, labels, positive, attribution, doi, license } = c;
  return {
    schema:'cerebro-circuit-diffusion-v1', protocol, plan,
    data:{ doi, attribution, license, licenseUrl, paper, changes, people:72, sessions:121, equalWeightCenters:4 },
    atlas:{ name, pin, n, labels, positive, indexBase:0 },
    selection:{ source:row.source, inspected, t:row.t },
    model:{
      formula:'exp(t(P - I)) e_i', time:'dimensionless expected number of jumps', times,
      transition:'P = W D^-1. Symmetric weights clipped at zero, zero diagonal, weighted degrees D.',
      poissonTerms:[0, 96], inclusive:true, precision:'binary64', massTolerance:1e-10, finalRescaling:false,
      probabilities:'Unconditional mass by atlas index. Self mass includes returns.',
      tv:'Half L1 distance after removing source and normalizing each remaining distribution. Undefined at t=0.',
      ranking:'Highest positive probability outside source, ties by ascending atlas index.',
    },
    trace:row,
    limits:'One starting parcel on two group maps. No individual, physiological or clinical prediction.',
  };
}

// The paired study has its own model time and keeps the mass at the starting parcel.
const scopes = {
  equalGroup:'Equal group weights', equalPerson:'Equal person weights',
  '64Ch1_5T':'1.5 T · 64 channels', '64Ch3T':'3 T · 64 channels',
  '64Ch7T':'7 T · 64 channels', '256Ch3T':'3 T · 256 channels'
};
const count = value => value.toLocaleString('en-US');
const distance = value => value.toFixed(8);
const signed = value => (value > 0 ? '+' : '') +
  (value && Math.abs(value) < 1e-8 ? value.toExponential(2) : distance(value)).replace('-', '−');
const range = bounds => bounds.map(signed).join(' to ');
const pairedRows = (report, item) => [
  ...['equalGroup', 'equalPerson'].map(site => ({ site, people:report.people,
    orderedMismatches:report.orderedMismatches, means:item[site] })),
  ...item.groups
];

function pairingChart(series, selected, interval, label) {
  // Use an independent symmetric scale per reference. All times share that scale.
  const extent = Math.max(1e-6, ...series.map(row => Math.abs(row.value)), ...(interval || []).map(Math.abs));
  const limit = 1.1 * extent;
  const x = value => (138 + 89 * value / limit).toFixed(3);
  const text = series.map(({ time, value }) => 'Time ' + time + ', ' + signed(value) +
    (time === 1 && interval ? ', approximate 95% interval ' + range(interval) : '')).join('. ');
  const rows = series.map(({ time, value }, index) => {
    const active = time === selected;
    const fill = active ? 'var(--accent)' : 'var(--ink-2)';
    const whisker = time === 1 && interval ? `<path d="M${x(interval[0])} 0H${x(interval[1])}
      M${x(interval[0])} -5v10M${x(interval[1])} -5v10" stroke="${fill}" stroke-width="2" data-cp-interval=""/>` : '';
    return `<g transform="translate(0,${36 + index * 26})" data-cp-time="${time}" font-weight="${active ? 700 : 400}">
      ${active ? '<rect y="-12" width="332" height="24" rx="4" fill="var(--accent-soft)"/>' : ''}
      <path d="M49 0H227" class="grid"/><path d="M138 -13v26" class="marker"/>
      <text x="6" y="4">${time}</text>${whisker}
      <circle cx="${x(value)}" r="${active ? 4.5 : 3.5}" fill="${fill}"/>
      <text x="326" y="4" text-anchor="end" font-family="var(--font-mono)">${signed(value)}</text></g>`;
  }).join('');
  return `<svg class="chart" role="img" aria-label="${esc(label + '. ' + text)}" viewBox="0 0 332 158"
      style="max-width:430px" font-size="12" fill="currentColor">
    <g class="tick"><text x="6" y="14">Time</text><text x="49" y="14">${signed(-limit)}</text>
      <text x="138" y="14" text-anchor="middle">0</text><text x="227" y="14" text-anchor="end">${signed(limit)}</text>
      <text x="326" y="14" text-anchor="end">Difference</text></g>${rows}</svg>`;
}

function pairedEffect(report, scope, time, key) {
  const first = key === 'primary';
  const reference = first ? 'Other people’s EEG' : 'Peer fMRI template';
  const series = report.times.map(item => ({ time:item.time,
    value:pairedRows(report, item).find(row => row.site === scope).means[key] }));
  const value = series.find(row => row.time === time).value;
  const interval = scope === 'equalGroup' ? report.jackknife[key].interval : null;
  const bounds = time === 1 && interval;
  const nearer = value > 0 ? 'Paired EEG was closer on average.' : value < 0 ?
    (first ? 'Other people’s EEG was closer on average.' : 'The peer fMRI template was closer on average.') :
    'The mean distances were equal.';
  const conclusion = !time ? 'Identity check. Both walks start at the same parcel.' :
    !bounds ? nearer :
    bounds[0] <= 0 && bounds[1] >= 0 ? 'Inconclusive. The interval includes zero.' :
      nearer + (bounds[0] > 0 ? ' The interval lies above zero.' : ' The interval lies below zero.');
  return `<div id="cp-${key}">
    <div class="eyebrow">${bounds ? (first ? 'Primary comparison' : 'Secondary comparison') :
      time ? 'Descriptive comparison' : 'Numerical check'} · Time ${time}</div>
    <h3>${reference} minus paired EEG</h3>
    <p class="result-big" style="font-size:clamp(26px,4vw,38px)" id="cp-${key}-value">${signed(value)}</p>
    <p class="small" id="cp-${key}-interval">${bounds ? 'Approximate 95% interval<br><strong>' + range(bounds) + '</strong>' :
      'No interval for this selection.'}</p><p>${conclusion}</p>
    ${pairingChart(series, time, interval, reference + ' minus paired EEG')}</div>`;
}

function pairingResults(report, scope, time) {
  const rows = pairedRows(report, report.times.find(item => item.time === time));
  const { people, orderedMismatches, means } = rows.find(row => row.site === scope);
  const weighting = scope === 'equalGroup' ? 'Each group counts one quarter, with equal weights inside each group.' :
    scope === 'equalPerson' ? 'Each person counts equally, so larger groups contribute more.' :
      'This comparison uses only the selected acquisition group.';
  const distances = table(['Weighting or group', 'People', 'Ordered mismatches', 'Paired EEG', 'Other EEG',
    'Peer fMRI', 'Other EEG − paired', 'Peer fMRI − paired'], rows.map(row => {
    const m = row.means;
    return [scopes[row.site] + (row.site === scope ? ' <span class="tag accent">Selected</span>' : ''),
      row.people, count(row.orderedMismatches), distance(m.paired), distance(m.mismatched),
      distance(m.template), signed(m.primary), signed(m.secondary)];
  }), { numeric:[1, 2, 3, 4, 5, 6, 7] });
  const body = `<p id="cp-counts"><strong>${people} people · ${count(orderedMismatches)} ordered mismatches</strong><br>
      ${weighting} Mismatches share participants.</p>
    <div class="metrics">${metric('Paired EEG', distance(means.paired), 'Same person')}
      ${metric('Other EEG', distance(means.mismatched), 'Mean of peer distances')}
      ${metric('Peer fMRI', distance(means.template), 'Distance to peer average')}</div>
    <p>Each difference subtracts the paired EEG distance before rounding. Positive values favor paired EEG.</p>
    <div class="grid2 fc-grid">${pairedEffect(report, scope, time, 'primary')}
      ${pairedEffect(report, scope, time, 'secondary')}</div>
    <p class="small muted">Each chart has its own scale. The highlighted row marks the selected time.
      ${scope === 'equalGroup' ? 'The bar at time 1 marks the approximate 95% interval.' :
        'Intervals were calculated only at time 1 with equal group weights.'}</p>
    <h3>All acquisition groups at time ${time}</h3>
    <p class="small">Scroll across the table to compare both differences. The same people contribute to both weighting rules.</p>
    ${distances}`;
  const interval = key => time === 1 && scope === 'equalGroup' ?
    ', approximate 95% interval ' + range(report.jackknife[key].interval) : '';
  return { body, status:`${scopes[scope]}. Time ${time}. Other EEG minus paired ${signed(means.primary)}${interval('primary')}.
    Peer fMRI minus paired ${signed(means.secondary)}${interval('secondary')}.` };
}

function pairingPanel(report, digest) {
  const planUrl = 'https://github.com/alovladi007/CERBRO-OS/blob/' + report.protocol + '/docs/CIRCUIT-PAIRING-PLAN.md';
  return `<div class="eyebrow">Paired study · Desikan · ${report.regions} parcels</div>
    <h2 id="cp-title" tabindex="-1">Is a person’s EEG closer to their fMRI than a peer’s EEG?</h2>
    <p id="cp-overview"><strong>The planned comparison was inconclusive.</strong>
      The interval for the difference between paired and other EEG included zero.
      In the secondary comparison, the peer fMRI template was closer than paired EEG on average.</p>
    <p>The same ${report.people} people contributed ${report.sessions} simultaneous EEG and fMRI sessions.
      We averaged sessions within each person and compared their fMRI walk with three references from their acquisition group.</p>
    <p>Smaller distances mean more similar walks. This study includes returns to the start and averages across all
      ${report.regions} starting parcels. The group simulator above excludes the start from its distance.
      Its atlas, parcel and time controls are independent.</p>
    <div class="grid2 fc-grid">
      <label class="field">Paired model time<select id="cp-time" aria-controls="cp-results">
        ${report.times.map(({ time }) => `<option value="${time}"${time === 1 ? ' selected' : ''}>${time} · ${time === 1 ?
          'Planned comparison' : time ? 'Sensitivity' : 'Identity check'}</option>`).join('')}</select></label>
      <label class="field">Weighting or acquisition group<select id="cp-scope" aria-controls="cp-results">
        ${Object.entries(scopes).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></label>
    </div>
    <p class="small muted">Time is unitless. The planned test uses time 1 and equal weights for all four groups.</p>
    <div id="cp-results"></div><div id="cp-status" class="sr-only" role="status" aria-atomic="true"></div>
    <p>For each person, we measured the distance to every other person’s EEG in the same group and averaged those distances.
      For peer fMRI we averaged those peers’ walks first, then measured the distance.
      That reference benefits from averaging and uses a different modality.
      An advantage over other EEG alone cannot establish an advantage over peer fMRI.</p>
    <details id="cp-method"><summary>Distances, uncertainty and verification</summary>
      <p>For each starting parcel we took half the sum of absolute differences in destination probabilities.
        This total variation distance runs from 0 for identical distributions to 1 for no overlap.
        Times 0.25, 4 and 16 are sensitivity checks. At time zero all walks coincide.</p>
      <p>Both approximate 95% intervals use ${report.jackknife.deletions} leave-one-person-out calculations.
        Each deletion removes the person as a target and a peer, rebuilds the comparisons and preserves equal
        group weights. The jackknife intervals condition on these groups and processed graphs.
        They have no adjustment for multiple comparisons or earlier analyses of these people.</p>
      <p>We used ${count(report.edges)} connections per graph from alpha-band EEG or fMRI.
        We set negative weights and self-connections to zero and normalized outgoing weights at each parcel.
        Across all participants we counted ${report.isolated.eeg} isolated EEG parcels and ${report.isolated.fmri} isolated fMRI parcels.
        A walk starting at an isolated parcel stays there.
        The Poisson series through order ${report.checks.order} agreed with an independent eigensolution
        within 10<sup>−10</sup>. The browser checks the published aggregate. It has no individual walks.</p>
      <p class="small">Wirsich et al. · ${link('https://doi.org/10.5281/zenodo.3905103', 'Zenodo v1')} ·
        ${link(licenseUrl, 'CC BY 4.0')} · ${link(paper, 'Study paper')} · ${link(planUrl, 'Paired analysis plan')}</p>
      <p class="small">Aggregate SHA-256<br><code class="review-digest">${esc(digest)}</code></p>
    </details>
    <p class="small">This exploratory comparison of simultaneous recordings cannot establish personal identification,
      predict a future session or show physical neural transmission. It cannot guide clinical care.</p>
    <div class="actions"><button type="button" class="btn small" id="cp-reset">Restore planned comparison</button>
      <button type="button" class="btn small" id="cp-export">Export paired study JSON</button></div>`;
}

async function loadPairing(main, host) {
  const jump = $('#cp-jump', main);
  const get = name => $('#cp-' + name, host);
  try {
    const { checkedPairing, pairingDigest, pairingText } = await import('../../../lib/circuit-pairing.mjs');
    const report = await checkedPairing();
    if (!main.contains(host)) return;
    host.innerHTML = pairingPanel(report, pairingDigest);
    host.setAttribute('aria-labelledby', 'cp-title');
    const time = get('time'), scope = get('scope');
    function update() {
      const { body, status } = pairingResults(report, scope.value, Number(time.value));
      get('results').innerHTML = body;
      const region = $('.table-wrap', get('results'));
      region.tabIndex = 0;
      region.setAttribute('role', 'region');
      region.setAttribute('aria-label', 'Distances and differences at time ' + time.value);
      get('status').textContent = status;
    }
    time.onchange = scope.onchange = update;
    get('reset').onclick = () => {
      time.value = '1';
      scope.value = 'equalGroup';
      update();
      time.focus();
    };
    get('export').onclick = () => download('CIRCUIT-PAIRING-RESULTS.json', pairingText);
    update();
    jump.onclick = () => {
      get('title').focus({ preventScroll:true });
      get('title').scrollIntoView({ block:'center' });
    };
    jump.disabled = false;
  } catch {
    if (!main.contains(host)) return;
    jump.remove();
    host.removeAttribute('aria-labelledby');
    host.innerHTML = '<p role="status">The paired study could not be verified. Its comparisons and export are unavailable. Group maps are checked separately.</p>';
  }
}

export async function renderDiffusion(main) {
  main.innerHTML = pageHead('Research / Network simulation', 'Diffusion on group networks',
    'Start a random walk in one cortical region, called a parcel. Compare where the walk could end up on two maps of the same group.',
    '<button type="button" class="btn" id="cp-jump" disabled>Compare paired EEG and fMRI</button>' +
    '<a class="btn" href="#research-labs/connectome">Connectivity atlas</a>') +
    `<section class="card" id="diffusion-panel">
      <div class="form-grid">
        <label class="field">Cortical atlas<select id="diffusion-atlas">
          <option value="desikan">Desikan · 68 parcels</option><option value="destrieux">Destrieux · 148 parcels</option>
        </select></label>
        <label class="field">Starting parcel<select id="diffusion-source" disabled></select></label>
      </div>
      <div class="inline"><strong class="small">Model time</strong>
        <div class="seg" role="group" aria-label="Model time" id="diffusion-time">${times.map(time =>
          `<button type="button" data-time="${time}" aria-pressed="${time === 1}" disabled>${time}</button>`).join('')}</div>
        <button class="btn small" id="diffusion-reset" type="button">Reset</button>
      </div>
      <p class="small muted">Time is unitless. It gives the expected number of jumps. Try 0 to see the starting state.</p>
      <div id="diffusion-status" role="status" aria-atomic="true"></div>
      <div id="diffusion-view" hidden>
        <div id="diffusion-metrics" class="metrics" role="status" aria-atomic="true"></div>
        <h2>Where does the walk go?</h2>
        <p id="diffusion-guide"></p>
        <div class="align-key">
          <span><i style="background:var(--chart-3)"></i>Alpha EEG · above</span>
          <span><i style="background:var(--chart-2)"></i>fMRI · below</span>
          <span><b>S</b> · starting parcel</span>
        </div>
        <div id="diffusion-parcels" class="grid2"></div>
        <p class="small muted">Parcel numbers follow atlas order. Both charts share a scale that updates with each
          simulation. Select a bar or use the menu to compare the same parcel on both maps.</p>
        <div class="grid2 fc-grid">
          <label class="field">Inspect destination<select id="diffusion-inspect" aria-controls="diffusion-values"></select></label>
          <div><div id="diffusion-values" role="status" aria-atomic="true"></div>
            <button type="button" class="btn small" id="diffusion-advance">Start from this parcel</button>
          </div>
        </div>
        <hr class="divider">
        <div id="diffusion-ranking"></div>
        <details id="diffusion-all"><summary id="diffusion-summary"></summary>
          <p class="small muted">Probabilities include the start. Each column sums to 100% before display rounding.</p>
          <div id="diffusion-table"></div>
        </details>
        <div class="actions"><button type="button" class="btn primary" id="diffusion-export" disabled>Export method record JSON</button>
          <span class="small muted">Selected walk, all parcels and source references</span></div>
      </div>
    </section>
    <section class="card" id="diffusion-method" hidden></section>
    <section class="card" id="cp-review"><p role="status">Checking the paired study…</p></section>`;

  const panel = $('#diffusion-panel', main);
  const get = name => $('#diffusion-' + name, main);
  const atlas = get('atlas'), source = get('source'), inspect = get('inspect');
  const timeButtons = $$('[data-time]', get('time'));
  let request = 0, c, row, t = 1;

  function choose(i) {
    inspect.value = String(i);
    get('values').innerHTML = `<strong>${esc(parcel(c, i))}</strong>
      <p class="small">Alpha EEG ${esc(pct(row.alpha[i], 3))} · fMRI ${esc(pct(row.fmri[i], 3))}</p>`;
    for (const g of $$('[data-parcel]', panel))
      $('[data-marker]', g).setAttribute('opacity', Number(g.dataset.parcel) === i ? '1' : '0');
    for (const button of $$('[data-destination]', panel))
      button.setAttribute('aria-pressed', String(Number(button.dataset.destination) === i));
  }

  function block(message) {
    row = c = null;
    get('view').hidden = get('method').hidden = true;
    get('export').disabled = source.disabled = true;
    source.replaceChildren();
    for (const button of timeButtons) button.disabled = true;
    get('status').textContent = message;
  }

  function draw() {
    try {
      const i = Number(source.value);
      row = trace(c, i, t);
      for (const button of timeButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.time) === t));
      get('metrics').innerHTML = metric('EEG at start', esc(pct(row.alphaSelf))) +
        metric('fMRI at start', esc(pct(row.fmriSelf))) + metric('Distance', row.tv === null ? 'Undefined' : row.tv.toFixed(4));
      get('guide').textContent = t === 0 ?
        'All probability is at the starting parcel. There are no other destinations yet, so the distance is undefined.' :
        'The charts show the probability of each other destination. The start includes returns. Distance compares only walks ending elsewhere, from 0 for identical distributions to 1 for no overlap.';
      let peak = 0;
      for (let j = 0; j < c.n; j++) if (j !== i) peak = Math.max(peak, row.alpha[j], row.fmri[j]);
      const scale = Math.ceil(1000 * peak) / 1000;
      get('parcels').innerHTML = hemisphere(c, row, 0, scale) + hemisphere(c, row, c.n / 2, scale);
      get('ranking').innerHTML = t === 0 ? '' : `<h2>Top destinations</h2>
        <p class="small">Select a parcel to inspect it above. Each list ranks the five highest probabilities outside the start. Atlas order breaks ties.</p>
        <div class="grid2 fc-grid">${destinations(c, row, 'alpha', 'Alpha EEG')}${destinations(c, row, 'fmri', 'fMRI')}</div>`;
      get('summary').textContent = 'All ' + c.n + ' parcels in atlas order';
      get('table').innerHTML = table(['No.', 'Atlas label', 'Alpha EEG', 'fMRI'],
        c.labels.map((label, j) => [j + 1, esc(label) + (j === i ? ' <span class="tag">Start</span>' : ''),
          esc(pct(row.alpha[j], 4)), esc(pct(row.fmri[j], 4))]), { numeric:[0, 2, 3] });
      const region = $('.table-wrap', get('table'));
      region.tabIndex = 0;
      region.setAttribute('role', 'region');
      region.setAttribute('aria-label', 'Probabilities by parcel');
      const previous = inspect.value;
      inspect.innerHTML = options(c, i);
      const target = previous !== '' && Number(previous) !== i ? Number(previous) : rank(row, 'alpha')[0] ?? Number(inspect.value);
      choose(target);
      get('status').textContent = '';
      get('view').hidden = get('method').hidden = false;
      get('export').disabled = source.disabled = false;
      for (const button of timeButtons) button.disabled = false;
    } catch {
      block('The probability calculation could not be verified. Reset to try again.');
    }
  }

  async function switchAtlas() {
    const serial = ++request;
    block('Checking the group maps…');
    try {
      const circuit = await loadCircuit(atlas.value);
      if (serial !== request || !main.contains(panel)) return;
      c = circuit;
      source.innerHTML = options(c);
      inspect.replaceChildren();
      get('method').innerHTML = method(c);
      draw();
    } catch {
      if (serial === request && main.contains(panel)) block('The group maps could not be verified. Reopen a complete release.');
    }
  }

  atlas.onchange = switchAtlas;
  source.onchange = draw;
  inspect.onchange = () => choose(Number(inspect.value));
  for (const button of timeButtons) button.onclick = () => { t = Number(button.dataset.time); draw(); };
  get('parcels').onclick = event => {
    const bar = event.target.closest('[data-parcel]');
    if (bar) choose(Number(bar.dataset.parcel));
  };
  get('ranking').onclick = event => {
    const button = event.target.closest('[data-destination]');
    if (button) choose(Number(button.dataset.destination));
  };
  get('advance').onclick = () => {
    source.value = inspect.value;
    draw();
    source.focus();
  };
  get('reset').onclick = () => {
    t = 1;
    atlas.value = 'desikan';
    get('all').open = false;
    atlas.focus();
    switchAtlas();
  };
  get('export').onclick = () => {
    if (row) download('circuit-diffusion.json', JSON.stringify(record(c, row, Number(inspect.value)), null, 2) + '\n');
  };
  const paired = $('#cp-review', main);
  await switchAtlas();
  if (main.contains(paired)) await loadPairing(main, paired);
}
