// Cerebro OS service worker: offline app shell. Analysis tools work offline;
// live research APIs are never cached (always network) so results stay current.
const BASE = new URL('./', self.location.href);
const CACHE_PREFIX = 'cerebro-shell:' + BASE.pathname + ':';
const VERSION = CACHE_PREFIX + '1.62.0-transitions';
const SHELL = [
  '/app/js/preload.mjs', '/app/js/views/team-replays.mjs',
    '/lib/lesion-masks.mjs',
    '/lib/vascular-review-worker.mjs',
    '/lib/continuity-review.mjs',
    '/app/js/views/continuity-review.mjs',
    '/lib/vascular-review.mjs',
    '/app/js/views/vascular-review.mjs',
    '/lib/oncology-review.mjs',
    '/app/js/views/oncology-review.mjs',
  '/lib/sleep-transitions.mjs',
  '/lib/sleep-transitions-evidence.mjs',
  '/app/js/views/sleep-transitions.mjs',
  '/lib/table-replay.mjs',
  '/lib/table-replay-worker.mjs',
  '/app/js/views/lab/recipes.mjs',
  '/lib/signed-review.mjs',
  '/lib/review-project.mjs',
  '/app/js/review-key.mjs',
  '/app/js/views/paired-screening.mjs',
  '/app/js/views/signed-review.mjs',
  '/app/js/views/project-bundle.mjs',
  '/lib/project-bundle.mjs',
  '/lib/state-replay.mjs', '/app/js/views/state-replay.mjs',
  '/lib/session-repeatability.mjs',
  '/app/js/views/session-repeatability.mjs',
  '/lib/pediatric-review.mjs',
  '/app/js/views/pediatric-review.mjs',
  '/lib/longitudinal-review.mjs',
  '/lib/longitudinal-review-evidence.mjs',
  '/app/js/views/longitudinal-review.mjs',
  '/lib/event-review.mjs', '/app/js/views/event-review.mjs',
  '/lib/eeg-routing.mjs', '/lib/routing-recording.mjs', '/lib/eeg-reliability.mjs',
  '/lib/eeg-reliability-evidence.mjs', '/app/js/views/signal-audit.mjs',
  '/lib/brainvision-order.mjs', '/lib/sleep-review.mjs', '/app/js/views/sleep-review.mjs',
  '/lib/encoder-evaluation.mjs', '/lib/encoder-results.mjs', '/lib/encoder-comparison.mjs',
  '/lib/brainvision-validator.mjs', '/lib/sleep-telemetry-evidence.mjs', '/lib/brainvision-selection.mjs', '/lib/brainvision-audit.mjs',
  '/lib/run-refits-evidence.mjs', '/lib/run-transfer.mjs', '/lib/run-transfer-evidence.mjs',
  '/lib/history-transfer.mjs', '/lib/history-transfer-evidence.mjs',
  '/lib/covariance-pca-evidence.mjs',
  '/lib/graz-b.mjs', '/lib/graz-b-evidence.mjs', '/app/js/views/graz-b.mjs',
  '/lib/history-balance.mjs', '/lib/history-balance-evidence.mjs',
  '/lib/cross-task.mjs', '/lib/cross-task-evidence.mjs', '/app/js/views/cross-task.mjs',
  '/lib/sleep-channels-evidence.mjs',
  '/lib/sleep-forest-evidence.mjs', '/app/js/views/sleep-forest.mjs',
  '/lib/cue-overlap.mjs',
  '/lib/sleep-linear-stages-evidence.mjs',
  '/lib/dreyer-transfer-evidence.mjs', '/lib/sleep-linear-evidence.mjs', '/app/js/views/sleep-linear.mjs',
  '/app/js/views/dreyer-cues.mjs', '/lib/dreyer-inventory-evidence.mjs', '/lib/dreyer-cues-evidence.mjs',
  '/app/js/views/atlas-centers.mjs', '/lib/atlas-centers-evidence.mjs',
  '/app/js/views/foundation-validation.mjs', '/lib/foundation-validation.mjs',
  '/lib/masked-eeg-evidence.mjs', '/lib/masked-controls-evidence.mjs',
  '/lib/atlas-robustness.mjs', '/app/js/views/atlas-robustness.mjs',
  '/lib/atlas-alignment.mjs', '/lib/atlas-alignment-worker.mjs', '/lib/atlas-alignment-evidence.mjs',
  '/app/js/views/atlas-alignment.mjs',
  '/lib/center-sensitivity.mjs', '/app/js/views/center-sensitivity.mjs',
  '/lib/encoder-report.mjs', '/app/js/views/encoder-report.mjs',
  '/lib/sleep-overlap.mjs', '/app/js/views/sleep-overlap.mjs',
  '/lib/paired-errors.mjs', '/lib/eeg-sensitivity.mjs', '/app/js/views/eeg-sensitivity.mjs',
  '/lib/input-checks.mjs', '/lib/encoder-coverage.mjs', '/lib/encoder-rebuild-evidence.mjs', '/lib/study-inventory.mjs', '/app/js/views/study-inventory.mjs',
  '/app/js/views/sleep-validation.mjs',
  '/lib/sleep-evidence.mjs',
  '/lib/sleep-pairs.mjs', '/lib/sleep-epoch.mjs', '/lib/sleep-worker.mjs', '/app/js/views/sleep-recording.mjs',
  '/lib/gaze-evidence.mjs',
  '/lib/connectome-replay.mjs', '/lib/connectome-worker.mjs', '/lib/connectivity.mjs', '/lib/connectivity-worker.mjs', '/lib/connectome-evidence.mjs',
  '/lib/transfer-pairs-evidence.mjs', '/lib/imagery-resampling-evidence.mjs', '/app/js/views/transfer-pairs.mjs',
  '/lib/cho-evidence.mjs', '/lib/eeg-transfer-evidence.mjs', '/app/js/views/connectome.mjs', '/app/js/views/eeg-transfer.mjs',
  '/lib/imagery-uncertainty.mjs', '/lib/imagery-intervals-evidence.mjs',
  '/lib/imagery-pairs-evidence.mjs', '/lib/imagery-overlap.mjs', '/lib/motor-imagery.mjs', '/lib/motor-imagery-evidence.mjs', '/lib/motor-imagery-worker.mjs',
  '/app/js/views/imagery-pairs.mjs', '/app/js/views/eeg-replay.mjs', '/app/js/views/motor-imagery.mjs',
  '/lib/eeg-release-files.mjs', '/lib/eegmmidb.mjs', '/lib/eegmmidb-evidence.mjs', '/lib/eegmmidb-worker.mjs', '/app/js/views/physionet.mjs',
  '/lib/brainvision-inventory.mjs', '/lib/brainvision.mjs', '/app/js/views/brainvision.mjs',
  '/lib/emn2.mjs', '/app/js/views/human-eeg.mjs',
  '/lib/mouse-holdout.mjs', '/lib/mouse-model.mjs', '/lib/mouse-forecast.mjs', '/app/js/views/mouse-forecast.mjs',
  '/lib/research-governance.mjs', '/lib/research-labs.mjs', '/app/js/views/research-labs.mjs',
  '/lib/tmb.mjs', '/app/js/views/tmb.mjs',
  '/lib/alteration-survival.mjs', '/app/js/views/alteration-survival.mjs',
  '/app/js/views/research-tools.mjs', '/lib/research-tools.mjs',
  '/lib/phantom-replay.mjs', '/app/js/views/phantom-replay.mjs',
  '/lib/twin-revision.mjs', '/app/js/views/twin-registry.mjs',
  '/lib/replay-evidence.mjs',
  '/lib/edf.mjs',
  '/lib/recording-replay.mjs', '/app/js/views/recording-replay.mjs',
  '/lib/device-twin.mjs', '/app/js/views/device-twin.mjs',
  '/app/js/sync.mjs', '/app/js/sync-project.mjs', '/app/js/views/account.mjs',
  '/app/', '/app/index.html', '/app/app.css', '/assets/css/tokens.css', '/assets/favicon.svg', '/manifest.webmanifest', '/assets/js/theme-init.js',
  '/assets/fonts/inter-var.woff2', '/assets/fonts/source-serif-4-var.woff2', '/assets/fonts/source-serif-4-var-italic.woff2', '/assets/fonts/ibm-plex-mono-400.woff2', '/assets/fonts/ibm-plex-mono-500.woff2',
  '/app/js/boot.mjs', '/app/js/main.mjs', '/app/js/guard.mjs', '/app/js/policy.mjs', '/app/js/store.mjs', '/app/js/provenance.mjs', '/app/js/ui.mjs', '/app/js/charts.mjs', '/app/js/sources.mjs',
  '/app/js/views/overview.mjs', '/app/js/views/evidence.mjs', '/app/js/views/screening.mjs', '/app/js/views/datasets.mjs', '/app/js/views/lab.mjs', '/app/js/views/protocols.mjs', '/app/js/views/library.mjs', '/app/js/views/settings.mjs', '/app/js/views/models.mjs', '/app/js/models.mjs', '/app/js/views/genes.mjs', '/app/js/cancer-sources.mjs',
  '/app/js/views/lab/cohort.mjs', '/app/js/views/lab/stats.mjs', '/app/js/views/lab/regression.mjs', '/app/js/views/lab/survival.mjs', '/app/js/views/lab/signal.mjs', '/app/js/views/lab/meta.mjs', '/app/js/views/lab/power.mjs', '/app/js/views/lab/oncology.mjs', '/app/js/views/lab/ml.mjs',
  '/lib/science.mjs', '/lib/stats.mjs', '/lib/meta.mjs', '/lib/power.mjs', '/lib/signal.mjs', '/lib/csv.mjs', '/lib/worker.mjs', '/lib/oncology.mjs', '/lib/ml.mjs', '/lib/ml-demo.mjs', '/lib/ml-report.mjs', '/lib/ml-eval.mjs', '/lib/ml-shap.mjs', '/lib/ml-embed.mjs', '/lib/ml-pipeline.mjs', '/lib/ml-impute.mjs',
  '/lib/models/tokenizer.mjs', '/lib/models/ner.mjs', '/lib/models/pipeline.mjs', '/lib/models/infer-worker.mjs', '/models/registry.json',
];
const SHELL_SET = new Set(SHELL.map(path => new URL(path.slice(1), BASE).href));

self.addEventListener('install', e => {
  // Keep only a bounded group of downloads in flight. An incomplete install
  // never claims clients or removes the previously active release.
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    const urls = [...SHELL_SET];
    for (let start = 0; start < urls.length; start += 8) {
      await cache.addAll(urls.slice(start, start + 8));
    }
    await self.skipWaiting();
  })());
});
// Old app-shell caches are removed on update; verified model files (cerebro-models-*) are kept.
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && (k.startsWith(CACHE_PREFIX) || (BASE.pathname === '/' && /^cerebro-\d+\.\d+\.\d+$/.test(k)))).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(BASE.pathname) || url.pathname.startsWith(new URL('api/', BASE).pathname)) return;
  // Network first (fresh code after deploys), cache fallback (offline).
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok && SHELL_SET.has(url.href)) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.open(VERSION).then(cache => cache.match(e.request).then(hit => hit || (e.request.mode === 'navigate' && url.pathname.startsWith(new URL('app/', BASE).pathname) ? cache.match(new URL('app/index.html', BASE).href).then(shell => shell || Response.error()) : Response.error())))));
});
