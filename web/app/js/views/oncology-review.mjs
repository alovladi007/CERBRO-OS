import { $, pageHead, metric, table, download, notice } from '../ui.mjs';
import { reviewOncology, MAX_ONCOLOGY_BYTES, ONCOLOGY_INPUT } from '../../../lib/oncology-review.mjs';

const count = n => n.toLocaleString('en-US');
const number = n => n == null ? 'Withheld' : n.toLocaleString('en-US',{maximumFractionDigits:4});
const percent = n => n == null ? 'Withheld' : (100*n).toFixed(1) + '%';
const interval = (bounds, fmt) => bounds ? bounds.map(fmt).join(' to ') : 'Unavailable';
const labels = {
  missingOutcome:'No endpoint or last contact', lateEntry:'Entered after landmark',
  deathByLandmark:'Died by landmark', censoredByLandmark:'Follow-up ended by landmark',
  missingMarker:'No molecular row', unknownMarker:'Unknown marker status',
  lateMarker:'Marker result available too late', missingScan:'No imaging row',
  lateScan:'Acquired after landmark', lateMasks:'Masks available too late',
};

function quality(m) {
  const rows = [
    ['Dice overlap',m.dice,percent],['Intersection over union',m.iou,percent],
    ['Reference coverage',m.sensitivity,percent],['Prediction precision',m.precision,percent],
    ['Signed volume error (mL)',m.volumeBiasMl,number],['Absolute volume error (mL)',m.absoluteVolumeErrorMl,number],
  ];
  return '<h3>Segmentation agreement</h3>' +
    table(['Measure','People','Mean','95% interval'],rows.map(([name,item,fmt]) =>
      [name,count(item.n),fmt(item.mean),interval(item.interval95,fmt)]),{numeric:[1,2,3]}) +
    '<p>Empty reference masks · ' + count(m.emptyReference) + '. Empty predictions · ' + count(m.emptyPrediction) +
    '. Both empty · ' + count(m.bothEmpty) + '. Signed volume error is prediction minus reference.</p>';
}

function group(g) {
  return '<p>Of ' + count(g.people) + ' eligible people, ' + count(g.deaths) + ' died by the horizon, ' +
    count(g.censored) + ' were censored by then and ' + count(g.observedBeyond) + ' were observed beyond it.</p>' +
    table(['Days since landmark','At risk before day','Survival','Pointwise 95% interval'],
      g.checkpoints.map(x => [count(x.day),number(x.atRisk),percent(x.survival),interval(x.interval95,percent)]),{numeric:[0,1,2,3]}) +
    quality(g.segmentation);
}

function renderResult(report) {
  const overall = report.overall;
  const end = overall.checkpoints.at(-1);
  return '<section class="card"><div class="eyebrow">' + report.marker + ' · ' + report.origin + ' day ' +
    count(report.landmarkDay) + '</div><h2>Landmark cohort</h2><div class="metrics">' +
    metric('Linked participants',count(overall.people),'of ' + count(report.rosterPeople) + ' outcome rows') +
    metric('Checked mask pairs',count(report.checkedPairs),'Including later exclusions') +
    metric('Survival at day +' + report.horizonDays,percent(end.survival),interval(end.interval95,percent)) +
    metric('Mean Dice overlap',percent(overall.segmentation.dice.mean),count(overall.segmentation.dice.n) + ' defined pairs') +
    '</div><details><summary>Account for every exclusion</summary><p>Each person contributes to the first applicable reason.</p>' +
    table(['Reason','People'],Object.entries(labels).map(([key,label]) => [label,count(report.excluded[key])]),{numeric:[1]}) +
    '<p>The declared development group contains ' + count(report.developmentPeople) + ' distinct codes and is disjoint from the outcome roster.</p>' +
    '</details></section><section class="card"><h2>Overall survival after the landmark</h2>' + group(overall) +
    '<p class="small muted">Withheld estimates have too few contributors or fewer than five people still at risk. ' +
    'Survival intervals are unavailable at 0% and 100%. Segmentation measures omit zero denominators.</p></section>' +
    '<section class="card"><h2>Comparison by molecular status</h2>' +
    (report.strata ? ['positive','negative'].map(status =>
      '<details><summary>' + report.marker + ' ' + status + ' · ' + count(report.strata[status].people) +
      ' people</summary>' + group(report.strata[status]) + '</details>').join('') :
      '<p>Both status groups are withheld when either group has fewer than five participants.</p>') +
    '<p>Both groups withhold a measure or checkpoint if either has fewer than five contributors.</p>' +
    '<p>Group differences are descriptive and unadjusted. Treatment, age, site and other factors may differ between groups.</p></section>' +
    '<section class="card"><h2>Methods and limits</h2><p>' + report.method + '</p><p>' + report.uncertainty +
    '</p>' + notice(report.limitations, 'warn') + '</section>';
}

function inputGuide() {
  return '<details><summary>Manifest fields and mask naming</summary>' +
    '<p>Use a UTF-8 JSON object. Pseudonymous person and scan codes must start with a lowercase letter or digit. ' +
    'Use up to 48 lowercase letters, digits, underscores or hyphens. Remove personal identifiers from headers and filenames.</p>' +
    table(['Manifest field','Required value'],[
      ['schema','<code>' + ONCOLOGY_INPUT + '</code>'],
      ['origin','One of diagnosis, resection or enrollment. All days use this origin.'],
      ['landmarkDay','Whole day from 0 to 3,650. Risk follow-up starts at the end of this day.'],
      ['horizonDays','Whole days from the landmark, from 30 to 3,650.'],
      ['marker','IDH, MGMT or 1p19q. Prespecify the assay and positive definition.'],
      ['protocolSha256','Lowercase SHA-256 of the frozen study protocol.'],
      ['development','Array of distinct codes used for fitting, tuning or selection.'],
      ['outcomes','One object per evaluation person with person, entryDay, lastDay and event.'],
      ['molecular','One object per available assay with person, availableDay and status.'],
      ['scans','One object per index scan with person, scan, scanDay, readyDay, referenceSha256 and predictionSha256.'],
    ]) +
    '<p>Use integer days since the common origin. Set event to 1 for death or 0 for right censoring at last contact. ' +
    'For an unknown outcome, use null for both lastDay and event. For molecular results use positive, negative or unknown. ' +
    'A known result needs its first availability day. An unknown result uses null.</p>' +
    '<p>Use the first day both masks were available for readyDay. Provide exactly one reference and one prediction per listed scan, ' +
    'named with the scan code followed by <code>-reference.nii</code> and <code>-prediction.nii</code>. ' +
    'Gzip files append <code>.gz</code>. Hash each original file before decompression. Repeated digests stop the review.</p>' +
    '<p>Both masks must be unscaled binary 3D NIfTI-1 files with matching millimeter grids and coded spatial transforms. ' +
    'Use uint8 or int16 without header extensions. Limits are 256 pairs, 64 MiB per file after decompression, ' +
    '32 million voxels per mask and 2 GiB selected. The tool performs no registration or resampling.</p></details>';
}

export function renderOncologyReview(main) {
  main.innerHTML = pageHead('Research / Neuro-oncology','Linked cohort review',
    'Match tumor masks to molecular results and evaluate survival from a prespecified landmark.',
    '<a class="btn" href="#research-labs/ivygap-agreement">Compare segmentations</a> <a class="btn" href="#research-labs/oncology">Neuro-oncology lab</a>') +
    '<div class="stack" id="or-review"><section class="card"><h2>Check a local cohort</h2>' +
    '<p>Use authorized, pseudonymized inputs. Files are processed locally in this tab. No patient rows, mask bytes ' +
    'or filenames enter project storage or the export. Review aggregate counts before sharing.</p>' +
    '<div class="grid2"><label class="field">Linkage manifest · JSON up to 1 MiB<input id="or-manifest" type="file" accept=".json,application/json"></label>' +
    '<label class="field">Paired masks · NIfTI<input id="or-masks" type="file" accept=".nii,.nii.gz,.gz" multiple></label></div>' +
    '<div class="actions"><button class="btn primary" id="or-run" disabled>Check cohort</button>' +
    '<button class="btn" id="or-export" disabled>Export aggregate review</button>' +
    '<button class="btn" id="or-clear">Clear review</button></div>' +
    '<p role="status" id="or-status">Choose the manifest and all corresponding mask pairs.</p>' +
    inputGuide() + '</section><section class="card"><h2>Who enters follow-up?</h2>' +
    '<p>People must have entered observation, be alive and still under observation at the landmark. ' +
    'Their marker, scan and both masks must already be available. Later results cannot define earlier risk groups.</p>' +
    '<p>At least ten linked participants are required. Survival estimates assume non-informative censoring. ' +
    'This workflow cannot confirm patient identity, anatomical alignment or independence of a reference annotation.</p></section>' +
    '<div id="or-results" class="stack"></div></div>';
  const root = $('#or-review', main), el = key => $('#or-' + key, root);
  let controller = null, result = null;
  function reset(clear) {
    controller?.abort();
    controller = result = null;
    if (clear) el('manifest').value = el('masks').value = '';
    el('results').replaceChildren();
    el('export').disabled = true;
    el('run').disabled = !el('manifest').files.length || !el('masks').files.length;
    el('status').textContent = clear ? 'Local review cleared.' :
      el('run').disabled ? 'Choose both the manifest and masks.' : 'Ready to check the selected inputs.';
  }
  el('manifest').onchange = el('masks').onchange = () => reset(false);
  el('clear').onclick = () => reset(true);
  el('export').onclick = () => {
    if (result) download('cerebro-oncology-review.json',JSON.stringify(result,null,2));
  };
  el('run').onclick = async () => {
    const file = el('manifest').files[0], files = Array.from(el('masks').files);
    reset(true);
    controller = new AbortController();
    const {signal} = controller;
    el('status').textContent = 'Checking the manifest…';
    try {
      if (!file || file.size > MAX_ONCOLOGY_BYTES) throw Error('Choose a manifest up to 1 MiB.');
      const text = await file.text();
      if (signal.aborted || !root.isConnected) return;
      const review = await reviewOncology(text, files, {signal, onProgress(done,total) {
        if (!root.isConnected) controller?.abort();
        else if (!signal.aborted) el('status').textContent = 'Checked ' + done + ' of ' + total + ' mask pairs.';
      }});
      if (signal.aborted || !root.isConnected) return;
      el('results').innerHTML = renderResult(review);
      result = review;
      el('export').disabled = false;
      el('status').textContent = 'Review ready. ' + count(review.overall.people) + ' participants entered follow-up.';
    } catch (error) {
      if (signal.aborted || !root.isConnected) return;
      el('status').textContent = error instanceof DOMException ?
        'Unable to read a selected file. Select the complete set again.' : error.message;
    }
  };
}
