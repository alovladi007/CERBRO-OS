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

export async function renderDiffusion(main) {
  main.innerHTML = pageHead('Research / Network simulation', 'Diffusion on group networks',
    'Start a random walk in one cortical region, called a parcel. Compare where the walk could end up on two maps of the same group.',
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
    <section class="card" id="diffusion-method" hidden></section>`;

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
  await switchAtlas();
}
