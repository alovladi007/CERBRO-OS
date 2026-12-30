// Cerebro OS service worker: offline app shell. Analysis tools work offline;
// live research APIs are never cached (always network) so results stay current.
const BASE = new URL('./', self.location.href);
const CACHE_PREFIX = 'cerebro-shell:' + BASE.pathname + ':';
const VERSION = CACHE_PREFIX + '1.127.0-offline';
const SHELL = [
  '/app/js/views/encoder-rebuild.mjs', '/lib/encoder-rebuild.mjs', '/lib/encoder-completed-evidence.mjs',
  '/app/js/views/encoder-probability.mjs', '/lib/encoder-probability.mjs',
  '/app/js/views/sleep-routing.mjs', '/lib/sleep-routing.mjs', '/lib/sleep-routing-evidence.mjs',
  '/lib/public-sleep-comparisons.mjs', '/lib/public-imaging-comparisons.mjs', '/lib/public-reader-comparisons.mjs',
  '/app/js/views/neonatal-review.mjs', '/lib/neonatal-review.mjs', '/lib/neonatal-review-evidence.mjs',
  '/app/js/views/sleep-coverage.mjs', '/lib/sleep-coverage.mjs', '/lib/sleep-coverage-evidence.mjs',
  '/app/js/views/connectome-calibration.mjs', '/lib/connectome-calibration.mjs', '/lib/connectome-calibration-evidence.mjs',
  '/app/js/views/replay-drills.mjs', '/lib/replay-drill-review.mjs', '/lib/replay-drill-receipts.mjs', '/lib/replay-drill-evidence.mjs',
  '/app/js/views/screening-flow.mjs', '/lib/screening-flow.mjs',
  '/app/js/views/sleep-repeatability.mjs', '/lib/sleep-repeatability.mjs', '/lib/sleep-repeatability-evidence.mjs',
  '/app/js/views/encoder-restart-clock.mjs', '/lib/encoder-restart-clock.mjs',
  '/app/js/views/dallas-timing.mjs', '/lib/dallas-timing.mjs', '/lib/dallas-timing-evidence.mjs',
  '/lib/edf-decoder-evidence.mjs', '/app/js/views/decoder-study.mjs',
  '/lib/edf-window.mjs', '/lib/decoder-inspection.mjs', '/app/js/views/decoder-traces.mjs',
  '/lib/lesion-boundaries.mjs', '/lib/vascular-boundaries.mjs',
  '/lib/vascular-boundaries-worker.mjs', '/app/js/views/vascular-boundaries.mjs',
  '/lib/telemetry-pairs.mjs', '/lib/sleep-layout.mjs',
  '/lib/sleep-checkpoint-evidence.mjs', '/lib/sleep-checkpoint.mjs', '/app/js/views/sleep-checkpoint.mjs',
  '/app/js/views/exposure-screen.mjs', '/lib/exposure-screen.mjs',
  '/app/js/views/session-distance.mjs', '/lib/session-distance.mjs', '/lib/session-distance-evidence.mjs',
  '/app/js/views/cork-hour-choice.mjs', '/lib/cork-hour-choice.mjs', '/lib/cork-hour-choice-evidence.mjs',
  '/app/js/views/research-observation.mjs', '/lib/research-observation.mjs',
  '/app/js/views/encoder-progress.mjs', '/lib/encoder-progress.mjs',
  '/app/js/views/sleep-context-budget.mjs', '/lib/sleep-context-budget.mjs', '/lib/sleep-context-budget-evidence.mjs',
  '/app/js/views/ivygap-consistency.mjs', '/lib/ivygap-consistency.mjs', '/lib/ivygap-consistency-evidence.mjs',
  '/lib/neonatal-intervals.mjs', '/lib/neonatal-intervals-evidence.mjs',
  '/app/js/views/encoder-cohort.mjs', '/lib/encoder-cohort.mjs', '/lib/encoder-cohort-lock.mjs', '/lib/encoder-cohort-audit.mjs',
  '/lib/dallas-complete-case.mjs', '/lib/dallas-complete-case-evidence.mjs',
  '/lib/extension-masks.mjs',
  '/app/js/views/protocol-signoff.mjs', '/lib/protocol-signoff.mjs',
  '/app/js/workspace-preflight.mjs', '/app/js/views/team-comments.mjs',
  '/app/js/views/research-notebook.mjs', '/lib/research-notebook.mjs',
  '/app/js/views/search-monitor.mjs', '/lib/search-monitor.mjs',
  '/app/js/views/reference-exchange.mjs', '/lib/reference-exchange.mjs',
  '/app/js/views/protocol-history.mjs', '/lib/protocol-fields.mjs', '/lib/protocol-history.mjs',
  '/lib/signal-coverage.mjs',
  '/app/js/views/sleep-review-budget.mjs', '/lib/sleep-review-budget.mjs', '/lib/sleep-review-budget-evidence.mjs',
  '/app/js/views/paired-followup.mjs', '/lib/paired-followup.mjs', '/lib/paired-followup-worker.mjs',
  '/app/js/views/mri-review.mjs', '/lib/mri-quality.mjs',
  '/app/js/views/session-review.mjs', '/lib/session-review.mjs', '/lib/session-review-worker.mjs',
  '/app/js/views/cork-continuity.mjs', '/lib/cork-continuity.mjs', '/lib/cork-continuity-evidence.mjs',
  '/lib/encoder-references.mjs',
  '/app/js/views/epi-stability.mjs', '/lib/epi-stability.mjs', '/lib/epi-stability-evidence.mjs',
  '/app/js/views/camri-validation.mjs', '/lib/camri-validation.mjs', '/lib/camri-validation-evidence.mjs',
  '/app/js/views/dallas-forecast.mjs', '/lib/dallas-forecast.mjs', '/lib/dallas-forecast-evidence.mjs',
  '/app/js/views/pilot-review.mjs', '/lib/pilot-release.mjs', '/lib/team-metrics.mjs', '/lib/pilot-review.mjs',
  '/app/js/views/ivygap-agreement.mjs', '/lib/ivygap-agreement.mjs', '/lib/ivygap-agreement-evidence.mjs',
  '/app/js/views/aneurysm-review.mjs', '/lib/aneurysm-review.mjs', '/lib/aneurysm-review-evidence.mjs',
  '/app/js/views/aneurysm-boundary.mjs', '/lib/aneurysm-boundary.mjs', '/lib/aneurysm-boundary-evidence.mjs',
  '/app/js/views/neonatal-agreement.mjs', '/lib/neonatal-agreement.mjs', '/lib/neonatal-agreement-evidence.mjs',
  '/lib/publication-handoff.mjs',
  '/app/js/publications.mjs', '/app/js/views/team-publications.mjs',
  '/app/js/views/epi-motion.mjs', '/lib/epi-motion.mjs', '/lib/epi-motion-evidence.mjs',
  '/lib/sleep-plan-checks.mjs',
  '/app/js/views/bundle-protocol.mjs', '/lib/bundle-protocol.mjs',
  '/app/js/views/bundle-assessment.mjs', '/lib/bundle-assessment.mjs',
  '/app/js/views/public-comparison.mjs', '/lib/public-comparison.mjs',
  '/lib/imagery-blend.mjs', '/lib/imagery-calibration-evidence.mjs', '/lib/imagery-calibration.mjs', '/app/js/views/imagery-calibration.mjs',
  '/app/js/views/study-plan.mjs', '/lib/study-plan.mjs',
  '/app/js/preload.mjs', '/app/js/views/team-replays.mjs',
    '/lib/lesion-masks.mjs',
    '/lib/vascular-review-worker.mjs',
    '/lib/continuity-review.mjs',
    '/app/js/views/continuity-review.mjs',
    '/lib/vascular-review.mjs',
    '/app/js/views/vascular-review.mjs',
    '/lib/oncology-review.mjs',
    '/app/js/views/oncology-review.mjs',
  '/lib/chb-signal-evidence.mjs',
  '/lib/connectome-contrasts-evidence.mjs',
  '/lib/connectome-contrasts.mjs', '/app/js/views/connectome-contrasts.mjs',
  '/lib/masked-residual-evidence.mjs', '/lib/masked-residual.mjs', '/app/js/views/masked-residual.mjs',
  '/lib/offline-check.mjs',
  '/lib/imagery-pilot.mjs', '/lib/phantom-steps.mjs', '/lib/phantom-shift-evidence.mjs', '/lib/phantom-shift-audit.mjs', '/app/js/views/phantom-shift.mjs',
  '/lib/sleep-transfer.mjs', '/app/js/views/sleep-transfer.mjs',
  '/lib/sleep-stage-mix-evidence.mjs', '/lib/sleep-stage-mix.mjs', '/app/js/views/sleep-stage-mix.mjs',
  '/lib/epi-phantom-evidence.mjs', '/lib/epi-phantom.mjs', '/app/js/views/epi-phantom.mjs',
  '/lib/routing-native-evidence.mjs', '/lib/routing-native.mjs', '/app/js/views/routing-native.mjs',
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
  '/lib/state-donors.mjs', '/lib/state-donors-evidence.mjs', '/app/js/views/state-donors.mjs',
  '/lib/state-replay.mjs', '/app/js/views/state-replay.mjs',
  '/lib/session-repeatability.mjs',
  '/app/js/views/session-repeatability.mjs',
  '/lib/pediatric-review.mjs',
  '/app/js/views/pediatric-review.mjs',
  '/lib/longitudinal-review.mjs',
  '/lib/longitudinal-review-evidence.mjs',
  '/app/js/views/longitudinal-review.mjs',
  '/lib/event-review.mjs', '/app/js/views/event-review.mjs',
  '/lib/routing-repeat.mjs', '/lib/eeg-routing.mjs', '/lib/routing-recording.mjs', '/lib/eeg-reliability.mjs',
  '/lib/eeg-reliability-imagery.mjs', '/lib/eeg-reliability-evidence.mjs', '/app/js/views/signal-audit.mjs',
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
  '/lib/circuit-pairing.mjs', '/lib/circuit-pairing-evidence.mjs',
  '/lib/circuit-diffusion.mjs', '/app/js/views/circuit-diffusion.mjs',
  '/lib/center-sensitivity.mjs', '/app/js/views/center-sensitivity.mjs',
  '/lib/encoder-report.mjs', '/app/js/views/encoder-report.mjs',
  '/lib/sleep-overlap.mjs', '/app/js/views/sleep-overlap.mjs',
  '/lib/paired-errors.mjs', '/lib/eeg-sensitivity.mjs', '/app/js/views/eeg-sensitivity.mjs',
  '/lib/eeg-cache-review.mjs', '/app/js/views/eeg-cache-review.mjs',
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
  '/lib/paired-ledger.mjs',
  '/app/js/views/research-tools.mjs', '/lib/research-tools.mjs',
  '/lib/phantom-replay.mjs', '/app/js/views/phantom-replay.mjs',
  '/lib/twin-revision.mjs', '/app/js/views/twin-registry.mjs',
  '/lib/replay-evidence.mjs',
  '/lib/edf.mjs',
  '/lib/recording-replay.mjs', '/app/js/views/recording-replay.mjs',
  '/app/js/views/device-qualification.mjs',
  '/app/js/views/chb-enrichment.mjs', '/lib/chb-enrichment.mjs',
  '/lib/device-qualification.mjs', '/lib/device-timing.mjs',
  '/lib/device-twin.mjs', '/app/js/views/device-twin.mjs',
  '/app/js/sync.mjs', '/app/js/sync-project.mjs', '/app/js/views/account.mjs',
  '/app/', '/app/index.html', '/app/app.css', '/assets/css/tokens.css', '/assets/favicon.svg', '/manifest.webmanifest', '/assets/js/theme-init.js',
  '/assets/fonts/inter-var.woff2', '/assets/fonts/source-serif-4-var.woff2', '/assets/fonts/source-serif-4-var-italic.woff2', '/assets/fonts/ibm-plex-mono-400.woff2', '/assets/fonts/ibm-plex-mono-500.woff2',
  '/app/js/boot.mjs', '/app/js/main.mjs', '/app/js/guard.mjs', '/app/js/policy.mjs', '/app/js/store.mjs', '/app/js/provenance.mjs', '/app/js/ui.mjs', '/app/js/charts.mjs', '/app/js/sources.mjs',
  '/app/js/views/overview.mjs', '/app/js/views/evidence.mjs', '/app/js/views/screening.mjs', '/app/js/views/datasets.mjs', '/app/js/views/lab.mjs', '/app/js/views/protocols.mjs', '/app/js/views/library.mjs', '/app/js/views/settings.mjs', '/app/js/views/models.mjs', '/app/js/models.mjs', '/app/js/views/genes.mjs', '/app/js/cancer-sources.mjs',
  '/app/js/views/lab/cohort.mjs', '/app/js/views/lab/stats.mjs', '/app/js/views/lab/regression.mjs', '/app/js/views/lab/survival.mjs', '/app/js/views/lab/signal.mjs', '/app/js/views/lab/meta.mjs', '/app/js/views/lab/power.mjs', '/app/js/views/lab/oncology.mjs', '/app/js/views/lab/ml.mjs',
  '/lib/science.mjs', '/lib/stats.mjs', '/lib/meta.mjs', '/lib/power.mjs', '/lib/signal.mjs', '/lib/csv.mjs', '/lib/worker.mjs', '/lib/oncology.mjs', '/lib/ml.mjs', '/lib/ml-demo.mjs', '/lib/ml-report.mjs', '/lib/ml-eval.mjs', '/lib/ml-shap.mjs', '/lib/ml-embed.mjs', '/lib/ml-pipeline.mjs', '/lib/ml-impute.mjs',
  '/lib/models/installation.mjs', '/lib/models/tokenizer.mjs', '/lib/models/ner.mjs', '/lib/models/pipeline.mjs', '/lib/models/infer-worker.mjs', '/models/registry.json',
];
// BEGIN GENERATED SHELL DIGESTS · scripts/shell-integrity.mjs
const SHELL_DIGEST = '993b31bd9414f111470272fe8ab862b03cb656520696f77f5e51fc548d3e0149';
const SHELL_CONTENT = {
  "/app/": [4445,"1ee517ad67f8caf7c4b60c85ebbb8fe2f3f64a65fbfd97fbca9669dd8b1868a0"],
  "/app/app.css": [43934,"7b1f81472c5c5b88f2617282e34df47db932868e42c09aeec61b6704a8c86b56"],
  "/app/index.html": [4445,"1ee517ad67f8caf7c4b60c85ebbb8fe2f3f64a65fbfd97fbca9669dd8b1868a0"],
  "/app/js/boot.mjs": [443,"591a3f62be447d69b43ff986b9c6d0d0c1c8e16b9609a507b110e66158cb57a5"],
  "/app/js/cancer-sources.mjs": [13097,"99471fbaa98907f9d020694819c93626c16578ab48fb296e633590032769368e"],
  "/app/js/charts.mjs": [21251,"fc8e16f3887ecd6ec77bdaa17b6739b146c50c7a12c82dc6fdd5a96f902dcec0"],
  "/app/js/guard.mjs": [2227,"8578456dd1c0b3fd50428082b1f7b3e8ef584c3073ee40f5659e038cec1959b5"],
  "/app/js/main.mjs": [13902,"a62f7183dda117f68f6ef93f99f6d6355fbabee87014ce0726afed0a198e5bdf"],
  "/app/js/models.mjs": [1117,"8ade5848463c8cff8d8025bec286cf88303f674b18032987ed7d4f88034e613f"],
  "/app/js/policy.mjs": [4656,"3efa6795d5286007ffa642c56c036259ca067b80a64b56375050ca2617554be4"],
  "/app/js/preload.mjs": [23111,"c371d2f8884efd1d54672b8c206ff6448715fea42086ab29c7a37828a9ed28da"],
  "/app/js/provenance.mjs": [1523,"f85038ba3b9a6bf4598ba2e4c7362f0006fcbad1e2454e017dc1a1749f0ed213"],
  "/app/js/publications.mjs": [8813,"48a9e84dc228a12ea35794d8342baaea8010dfb0b941be8e73ce09da10256690"],
  "/app/js/review-key.mjs": [1523,"97f83b8ff084c08fa9bda0bf5016d3979de9e14f6999ba79ab57adbf6ac26ea8"],
  "/app/js/sources.mjs": [12201,"5240271acd561cd4b5efe4c7c26e78ca73f3fbabf02e928165caf53609d95a8d"],
  "/app/js/store.mjs": [15245,"e49db2f4b6588992f48113b14a6f70c89b80ba52cfa6bd8728bb40f946fdea4d"],
  "/app/js/sync-project.mjs": [4356,"2f754c70d2d92e49926f13e44c3040b6c1e750258c12d29caabdf66e9fca9c7b"],
  "/app/js/sync.mjs": [8096,"e02fa29d9b580318b23891513f2155ed79d189994dbcc07515bf2350cbde0626"],
  "/app/js/ui.mjs": [9917,"2388f75ba5b95bba017f16a1d4f58a43c8332f3b356f3f7959803fcd0d7f17f3"],
  "/app/js/views/account.mjs": [19083,"cfe2e630d26645de66bc8d3d3e5126af4a64433b99b96e02fe5378b7eac53c45"],
  "/app/js/views/alteration-survival.mjs": [4468,"04137570a8e8579ffe0e8d8b09eebad9fd52b16c4ca65d31328de2fe7039d247"],
  "/app/js/views/aneurysm-boundary.mjs": [9698,"c5dde5521b3acc92019046eb70690b80a47ce49e188719d9dd1e95419c794bce"],
  "/app/js/views/aneurysm-review.mjs": [17798,"cc6b705032f7947ac456d5572a720b100ba477ccf0bb39cae3fc7486a452e231"],
  "/app/js/views/atlas-alignment.mjs": [12003,"e54c116fa46944bb44f191c1b12159e63a61fd7be10ebc1059486eb60cd32277"],
  "/app/js/views/atlas-centers.mjs": [4315,"9953d342759431f60fb51d5f168fb80e2b18165c74a8de8723bef490d2048466"],
  "/app/js/views/atlas-robustness.mjs": [4971,"58f31a591520662ffa25ecdfbd1df35d6682b61127b30c9036d6c594ae49051c"],
  "/app/js/views/brainvision.mjs": [16170,"dfc6e8df2ae4127e54b948d79f7e91bfe93ee73ba198f07c60546b7319194547"],
  "/app/js/views/bundle-assessment.mjs": [7580,"f5165535fd1eb2939d1064e16e75b0a2603a8b17e689f6ae84397e8398fdb72d"],
  "/app/js/views/bundle-protocol.mjs": [4999,"b2175bd2ac57410c8a42bd9e871a8a09cf6975400bdadc9717c7850f814bca9c"],
  "/app/js/views/camri-validation.mjs": [8682,"ed24f145d6657e17d90d0e410c9a440c82f1c683de13bd468a58acaa368e77d6"],
  "/app/js/views/center-sensitivity.mjs": [4581,"67f3584d143fe1ad491c611a4ce426edf09f56a5814bd9f4d1c201d4308c770d"],
  "/app/js/views/chb-enrichment.mjs": [12409,"6b5522505ae59be88112458b6215d89449f2964c151ba12b840217807f2708f5"],
  "/app/js/views/circuit-diffusion.mjs": [28863,"3268d3577399222339c5c4f743121e7de9e31437436d9603b6d7c517e1bd49b1"],
  "/app/js/views/connectome-calibration.mjs": [13509,"e960aa9046f0564ddc035c608fae4ec62cddaba74dd4b94b9499e4e6a61e4f80"],
  "/app/js/views/connectome-contrasts.mjs": [16769,"31aae14b214f86161e0dec4b6beddec1a835f4365887fef222b24fd11c18c8a2"],
  "/app/js/views/connectome.mjs": [18163,"42413c9c4d60ca8abe7ead68e3cf2bf653339eac77ae7d3ac571af86159f9152"],
  "/app/js/views/continuity-review.mjs": [11174,"6079159270e7b393fc86325e9eb474b964bba26cf8b96c59d214f57210a28146"],
  "/app/js/views/cork-continuity.mjs": [14176,"437cc853a83cd75d51366ad74582a974ead4af735948db60c8aeb9a73a2fdced"],
  "/app/js/views/cork-hour-choice.mjs": [8840,"9c7dad3d32a6b738dc99deaac9cd511ebd9fb51b69bfbce7946f401508a4ba7f"],
  "/app/js/views/cross-task.mjs": [34509,"a3468766e049a921d09a617f615abf43da65ff35cb4a22aea1f9227d1690c9dc"],
  "/app/js/views/dallas-forecast.mjs": [23004,"c34715f3fcba1a34578b43627b6b0c4d65dd58d6411afe6077d4fbb1305ca049"],
  "/app/js/views/dallas-timing.mjs": [10362,"8f2471af380c48cfaafe122aee1fba934e1e6b92f26149aa721281ccba0c1062"],
  "/app/js/views/datasets.mjs": [11460,"66241a331b3ae124300ceb22680d9bea279b94b8c49ffafe109418ca6d06629d"],
  "/app/js/views/decoder-study.mjs": [7010,"9d41240c37e4eba9f813d2364818a4b9d5a3467e8363e57f5178a42f29c77a7e"],
  "/app/js/views/decoder-traces.mjs": [9810,"813edef5ffadd924076392303272fd45a263cfe234bc8110c7cf32b265c51ddc"],
  "/app/js/views/device-qualification.mjs": [21280,"e158e0793391579395d20c5230d3c80a649dfe54f8afc0737c3512b95ad799df"],
  "/app/js/views/device-twin.mjs": [2066,"b4059c645039f9fcd07ffc13d837203edc37ebfe16d514b132260dfbb908f511"],
  "/app/js/views/dreyer-cues.mjs": [6948,"eebc8f989b1a0511ff331d84cdbd484c91296c71a195c63f7dfdce39cf3eea47"],
  "/app/js/views/eeg-cache-review.mjs": [4377,"aa87ec665e09c1694c35eb165a8db41672ae76d431da50df6ed3620ae1662cbd"],
  "/app/js/views/eeg-replay.mjs": [4278,"181fd3830d44a3444b959ba8770bb38d3ebe549f0608fe131da3c29bc0f9426d"],
  "/app/js/views/eeg-sensitivity.mjs": [14638,"a3736dbf4ff2cef917f9e4f439450c07e6dd88608ea820760942bf5dcc67bd5f"],
  "/app/js/views/eeg-transfer.mjs": [14292,"250391948d57d15caef63e08942accc364088aad0cc9677306cca1f4f48a3501"],
  "/app/js/views/encoder-cohort.mjs": [6614,"dd1ff85d53c6974fd6767b055bb477219bc5fd21e4003d88a469ecea10c5eb13"],
  "/app/js/views/encoder-probability.mjs": [23012,"2b4ccdce17b7c91aba45c9c26c7a8b213443e5290117687ee10494025fa13e42"],
  "/app/js/views/encoder-progress.mjs": [10691,"697a5823081bd61f73bf9a97eeb838ce0bdd4871ca0e836a2671892e6fd38e02"],
  "/app/js/views/encoder-rebuild.mjs": [15127,"135b35912509f9e20aa3fabde6d8fc112d8d6fbe5fbdb2524c7895ef7e25f4f8"],
  "/app/js/views/encoder-report.mjs": [10208,"b443128bf9cd515f0d729239b151b88f12ade92b7809cb27101bc9f21b30f510"],
  "/app/js/views/encoder-restart-clock.mjs": [5733,"0284969474278e2bddc8d4c9533c30c2f4408678e529bfe8fdf46710705a3132"],
  "/app/js/views/epi-motion.mjs": [10364,"9850b97ef5fe7c871c493587a6f1df49f74238beae27584d92b1f2233c36a864"],
  "/app/js/views/epi-phantom.mjs": [16280,"5067f567c62bb33d7024bf37d7e6dc9ed24df60efad57ca71558309d9ea724da"],
  "/app/js/views/epi-stability.mjs": [9594,"9fd753cbc77193bcfd7c0fd3d56947e7f73c815efc80f88df47bc4ad57a50311"],
  "/app/js/views/event-review.mjs": [20379,"ea31bad9cac3fab10d1c21b66455409c8e4ee6e3fd4e5ed4f33dc7df1c1e978d"],
  "/app/js/views/evidence.mjs": [13962,"c0587d4bdde44200c765726b687db60ac3ac1b871dd9cd386fd1073533e84285"],
  "/app/js/views/exposure-screen.mjs": [3590,"69491b821022840a904ad9728d5ad5cb88d9fd64b36ece9ac8aeebb758a7a530"],
  "/app/js/views/foundation-validation.mjs": [8226,"d3da0d7375549ff52899bebc1e142fe558c91612f68a85160d5a94c592ef405a"],
  "/app/js/views/genes.mjs": [15431,"0d16c3d7962f827cd9a5227b5aa082ba93ce3596e4a574aa5d038ae2cbe534b7"],
  "/app/js/views/graz-b.mjs": [11314,"1a62a0edb0587cc8242429f147c9bab04a2078fea9f1edb94774adae674fe56f"],
  "/app/js/views/human-eeg.mjs": [5865,"fb4ae64e4f1a5135dd5e6b27b4f0bed40c21a46c4e8e4944e40fe1387fc3b32f"],
  "/app/js/views/imagery-calibration.mjs": [17494,"5b9c013ed771c6a2ce5833ad6dfc5d38445cf589f1f6b9556246e53222a2c0d6"],
  "/app/js/views/imagery-pairs.mjs": [8459,"b8080979412834641557eb376c71e028877863ed511951857910e528c71ff746"],
  "/app/js/views/ivygap-agreement.mjs": [10926,"254c2e185673a412108477d4fd4618f3ef110d9626a224a72f71c6ede879886d"],
  "/app/js/views/ivygap-consistency.mjs": [9385,"ad22671627a600778880f7608d8ef595c8169fead378e15606077941a1e26871"],
  "/app/js/views/lab.mjs": [8511,"4d0295b1a351289125c1bb0c6ab42b63421be4d70ebfd384fff915925014ab17"],
  "/app/js/views/lab/cohort.mjs": [6161,"eaf274e048c33a8c2ef9737c7eab8f39e5a3bb37ee5241a5ca572724f81a09b7"],
  "/app/js/views/lab/meta.mjs": [9457,"2ee1a4c6d321c7237640506d41c1fb29c03149360a1ae7a4b696139c89ab73c9"],
  "/app/js/views/lab/ml.mjs": [45769,"bfdc47c2373774987b076730385f4d22d4ad93daada1e2e1e6ff4013f757c686"],
  "/app/js/views/lab/oncology.mjs": [31211,"f63ee14c3519f9fd808d6455242407e2f4eede7fb4592505cf16ee9931ffba3a"],
  "/app/js/views/lab/power.mjs": [8452,"ca808ebe5b523ffe29252a43183fab105dd2faeda6370a04a512a963415eba54"],
  "/app/js/views/lab/recipes.mjs": [11235,"e7b13d01643ad68212183cf2a16fa6b4a8d313e34d3abb20b666982daf7c90b0"],
  "/app/js/views/lab/regression.mjs": [4709,"bacf915abd051837a88097b3868e146198ff8f43a7485e58135b2dc261b60ffc"],
  "/app/js/views/lab/signal.mjs": [11201,"6a6d737bb50a8b5dddcffc1110e71e531f31c5f59470bfe8c13c8016728983cb"],
  "/app/js/views/lab/stats.mjs": [11236,"f67a63c7517c210f4f17cb7921ce0aea5560c176d212899fa1f10389b476ec22"],
  "/app/js/views/lab/survival.mjs": [4440,"4599d7d47b1fe72ccfe578e66ead1a9a67625c89a4033fb7cf89dbcc8ccec7c2"],
  "/app/js/views/library.mjs": [9937,"0159c5b836ff622c0b43c26c97994e88f7d69e99c7912147ae1b2a7080f51e17"],
  "/app/js/views/longitudinal-review.mjs": [12374,"ed71ea17db28095366d42c5d8dbaf44eeb345e64d29700bfa6c4e936a9b84454"],
  "/app/js/views/masked-residual.mjs": [8145,"5a8f644ac1707e42f5689183d12290ad1af95e5093f609ecdf760f204c5d6eea"],
  "/app/js/views/models.mjs": [16196,"d1633ba6da05544c6d0e27b567ef5ab51ca904347fec981fa5f3f0bc8a13552a"],
  "/app/js/views/motor-imagery.mjs": [18710,"b3601f98338d9daa7f9c6c52fedfb1c94eaf0858a8edfc8ff662e61f17890158"],
  "/app/js/views/mouse-forecast.mjs": [7716,"7d0f61704942568740a019198a927b626d67a228a8633c0eafbec187517ae21c"],
  "/app/js/views/mri-review.mjs": [6520,"5cee8c8caa05a85817c49bca616872ce31026b3bd8c4dd548f9cfd3b9af0e62d"],
  "/app/js/views/neonatal-agreement.mjs": [20526,"67d3655fc398065d3aca02414e7ddf8b2bb4a58bf1e0ee113a9f148a92d658a7"],
  "/app/js/views/neonatal-review.mjs": [8354,"6a0def0278b43b24a924914b82acc4d247fa75e3c634c58cb3b76f8b1b4be5a0"],
  "/app/js/views/oncology-review.mjs": [10938,"3316e86eae8275f45df42c13417339ef58c49b1d569ee3a8f05913efc6435349"],
  "/app/js/views/overview.mjs": [10418,"c626e942659892f059923c7c7bf86595dc360c2a60428bd4c783a13242df9ec9"],
  "/app/js/views/paired-followup.mjs": [15902,"064af2e7209604afcca08ab666044e3d0439228a285b202ac0ddb60f7b551554"],
  "/app/js/views/paired-screening.mjs": [289,"a92d95a74f4d98f71e81e72104ced04758e71d1f16f68783204e4fc548299f0d"],
  "/app/js/views/pediatric-review.mjs": [8698,"fcac70465bca97c2870a95ad44997ad65bceb3529bfb68943ac53a8e7fd95c27"],
  "/app/js/views/phantom-replay.mjs": [4666,"3a776f25e6c323178868f7b145babcd9796bb1662acc6ed0a8807c94ef05421a"],
  "/app/js/views/phantom-shift.mjs": [17336,"53c26ff28f83a44749c077d28ba2890a2968561ede474b083a349926322bd30c"],
  "/app/js/views/physionet.mjs": [7365,"24a53e887fb1144e4b884a204662eaef27c2e308237671edb86339e8cae2ebe1"],
  "/app/js/views/pilot-review.mjs": [12597,"6aa2b0c9974957461be92dc4f3fef472b5423e5483543112ff922834ca5a70db"],
  "/app/js/views/project-bundle.mjs": [13048,"7f737ad723831580b8c91dcfc5cc5526794b6775b976d87d33d59d2724b689eb"],
  "/app/js/views/protocol-history.mjs": [5977,"2681b342f3d79ef5ff3f2187ee3ede4a8ed0f6f32acfcd64b10e88f8f5af5dcd"],
  "/app/js/views/protocol-signoff.mjs": [10603,"c7b08cdf9628aae95cbeaf0c9e5c2aa4fba5068c60f56f379e08043a72d0e2ef"],
  "/app/js/views/protocols.mjs": [10573,"a03f702c68f527f22ec537bfcf6bcebb7d28d5dd08b3033f6dd21cee49d111ba"],
  "/app/js/views/public-comparison.mjs": [8741,"c25d326aa88d291160913627f85d465b96c2b8f4f34a27ec590ef36a2569e912"],
  "/app/js/views/recording-replay.mjs": [16854,"40a4631c7764028edc374d042948bb84eedf7b5d1fac347dcdb5674aef6287be"],
  "/app/js/views/reference-exchange.mjs": [11392,"f5af2f27a9061f09e5c4683de52e678f0ab6e32f01266d3bbe5a60fe13f26519"],
  "/app/js/views/replay-drills.mjs": [5604,"510d91db21fe6438026454da05b339f6762075c7d9c781ae921dc9a045fb2cbc"],
  "/app/js/views/research-labs.mjs": [17637,"b3531ef9b342b963d6d4398f82a9939a38677c60282c3c968ba6dd64a45a49d0"],
  "/app/js/views/research-notebook.mjs": [21769,"878fb13389b82ba44887f623b3aac2aeb3001f65d36f026c976c92735195fe2a"],
  "/app/js/views/research-observation.mjs": [13953,"d9744fdd1ff6ea369cec4fd607b31df0231abfeacc5075976ae7c15a6002e2d4"],
  "/app/js/views/research-tools.mjs": [20493,"fd29a6e3dbd6f1113755d7f3a64593d46a8f0917c680f842f1f4c4590d7a640a"],
  "/app/js/views/routing-native.mjs": [7425,"971b50046bbd246a7fe02877ec265f0980e11d9a266d405ceb53df522eee5d81"],
  "/app/js/views/screening-flow.mjs": [5691,"d8c3897fb5c04bdf1c1e24c2f9c86d3cf28ee4e870b6114b58b2f928703c3ef6"],
  "/app/js/views/screening.mjs": [16811,"8cdf53d85dc962bc185b446a0c295accc7de47670c8a43c15d71857b8a785144"],
  "/app/js/views/search-monitor.mjs": [15124,"e1e41e24e957e8bfc1c4ec280fd3c0fcda7505a596b590897f65946c3a6431d5"],
  "/app/js/views/session-distance.mjs": [11851,"af70de91e84892e11b3638088dd880eb81f2a245dbbe8028e93491b8f5bae471"],
  "/app/js/views/session-repeatability.mjs": [5246,"029dc69a4eb9d8530ed5b67a0fae45012e1e1bec0699229fc562b31c2bb81887"],
  "/app/js/views/session-review.mjs": [15297,"98b8bf5c3f7a12ec97065c1a6fa3dcbc4f50baa17e690a8fda8b7db65e8d365a"],
  "/app/js/views/settings.mjs": [11431,"6b02b35da6178e207944311ed6dc2451adb6ec919c4106ca6dc995176286b53e"],
  "/app/js/views/signal-audit.mjs": [10891,"71eaf42b816512d918625b63de784763d8d0aed0ec7ddff25d1dbf0a4dbcedcf"],
  "/app/js/views/signed-review.mjs": [14183,"f69a3db73ca1b3600c5a9ae6a99cd5769937067b453cf554401f4eb38810e10e"],
  "/app/js/views/sleep-checkpoint.mjs": [7859,"8c68cf04eb0c6a6be0b256bdc26a1f847f408bc5aa5a47df441a84627ae8a6af"],
  "/app/js/views/sleep-context-budget.mjs": [9623,"2161ed7f6d75aa4616639d0fbf7342073ff32426085a51e027d6dcdd9844fd10"],
  "/app/js/views/sleep-coverage.mjs": [10599,"55a2ac662c126b4ebe8d433ef1fb93ef67f7a7e567f1acc69e078a20245c1707"],
  "/app/js/views/sleep-forest.mjs": [5437,"d808e67c0d48ba506aee774f5cba86c76ce72ec6639e6580faa8f35b0082e264"],
  "/app/js/views/sleep-linear.mjs": [5178,"155dfb0585e25e96705415611cc4384879865940f3098550d44ee718291b22b1"],
  "/app/js/views/sleep-overlap.mjs": [5993,"5c1cfde17eac90d2d77a02df269294755d1ce49606143115c1c96744821bf77b"],
  "/app/js/views/sleep-recording.mjs": [11531,"cd65dd47a7994f35fc1ddeda84f0f4487caff81be81b49b604b6dbc496ab2dd9"],
  "/app/js/views/sleep-repeatability.mjs": [8221,"c3fe040a9ffa46a16d61952e33eb2c7fb53b77fb88aba1bf9a760c4bac37ca2b"],
  "/app/js/views/sleep-review-budget.mjs": [11810,"c2422ec13eaee94beae8d8d625462f98654170ca170d0a20c2d242939527d780"],
  "/app/js/views/sleep-review.mjs": [10018,"2af90f1b6905bcb5ed6efbc077197489dcad4221743e72a6c4bdf3aa13462058"],
  "/app/js/views/sleep-routing.mjs": [7852,"affa18752c4cd07fb6431bce570e33112984007cc2b88b9d9e2346ff24c5ec29"],
  "/app/js/views/sleep-stage-mix.mjs": [11087,"0000a92b5367ebb0e875a295e593b807c0bfe702b73bb603c95c9ee5b2747277"],
  "/app/js/views/sleep-transfer.mjs": [10123,"76f03e4f30261451bc5391c158d6206ff1b7f3b7dc47edef1e17925989435048"],
  "/app/js/views/sleep-transitions.mjs": [8683,"58a0f08f11529952ee940fcbfc8b1689ebd8de5aa151a15d58dcacfe5306bcb9"],
  "/app/js/views/sleep-validation.mjs": [12150,"1039d431ca7626bd8a46b0134d86f93027045b888d8641fbde3033b10a445b13"],
  "/app/js/views/state-donors.mjs": [12461,"7261ffc22bbaac43a02d353fc3c76f362d9bf9183548fe8f5dee020f3bdf465b"],
  "/app/js/views/state-replay.mjs": [8949,"a057da6557f5c1dcc2d11216198217b28d6ae8b8947b9083e85d064d6552bd7b"],
  "/app/js/views/study-inventory.mjs": [25280,"26d12c379f6877489fcc832422fd013defe170d5b2eebf8ead67b7ab23fe0d91"],
  "/app/js/views/study-plan.mjs": [20644,"47dae2c6613233c999edb134ac5820a6bd4bb35ce0b415d4566979ce25b21137"],
  "/app/js/views/team-comments.mjs": [15960,"c3fe1434d1b524d97e56c11ab06253e1c39af0e133f3b763ed9f5d95d65cd422"],
  "/app/js/views/team-publications.mjs": [19228,"a878a523da71734b320a78c7782af7d97cbd2653127319e6d78bebecd07f2d1c"],
  "/app/js/views/team-replays.mjs": [7298,"670ee7f83b219a885c3b74bdf478543aeecb7c9211cbf9a3080248ae8b9db377"],
  "/app/js/views/tmb.mjs": [2864,"97f3269eeb40a698b81ac2820616a7a0d739555a900e9204fbd9ad549a8abd85"],
  "/app/js/views/transfer-pairs.mjs": [6231,"3faca09c112db8cb7851dccd44ad8c1f1d3c269b06d5da3df6b05479b120556e"],
  "/app/js/views/twin-registry.mjs": [7039,"ee93d4a040d10f9abed4128327f556e1d58b6af47b14fdb2e6f71a11465b4cbd"],
  "/app/js/views/vascular-boundaries.mjs": [14431,"b899bdbe59fde2dbcf046dbfd7bf69d79472c80334523791a131fa54bf1eebb4"],
  "/app/js/views/vascular-review.mjs": [13635,"d356d1231fd60a881aec58d20802c1996033e1e347120a31b3b1fd3401b3751a"],
  "/app/js/workspace-preflight.mjs": [6485,"9cb2eea6f3bc87d3990b790074e1da7b95b421324562b0f888ea54c50e98184d"],
  "/assets/css/tokens.css": [4720,"7fa015f5659b62648029aa02ff6abd1a4e47bb19f1194bafbe1bf29a97730351"],
  "/assets/favicon.svg": [393,"ebef9eda717ecc132840246a819ad76612208011f61adfebf2b6e85457803efc"],
  "/assets/fonts/ibm-plex-mono-400.woff2": [14708,"08949f728dc52d528e69b1667d15c89a5686a4ee9a296ff90983985f99c380f7"],
  "/assets/fonts/ibm-plex-mono-500.woff2": [14888,"01d285447409c8a588692162439a038b8cbd7871309ee20267b0d2d91c6e8e22"],
  "/assets/fonts/inter-var.woff2": [48256,"3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62"],
  "/assets/fonts/source-serif-4-var-italic.woff2": [51516,"663e7ef3037a56dce81dfc33f68c1e6445995ffd8887991b3c0b68a7689c9da5"],
  "/assets/fonts/source-serif-4-var.woff2": [50824,"c1df4596be5029233ed2afbb8b2f6ea20784b3fb1aa5d6b5c6519ccd85eb3dfb"],
  "/assets/js/theme-init.js": [306,"d9b43715069d4291501aec84f72945dca12fd67351123105262e41a557653099"],
  "/lib/alteration-survival.mjs": [3101,"e2a8e31d09f106ae355c2f5ba90f945372809856ccb1b3c737ae72dea2e983b6"],
  "/lib/aneurysm-boundary-evidence.mjs": [3503,"a603874dce273a221ca0ea0f974ae6366663d64c63b11c6a03f639aa9da2588c"],
  "/lib/aneurysm-boundary.mjs": [5229,"ef3b62b2aeddb3bcc767f234e3842287d8e5af09982048c7e7bce8aa0d962a16"],
  "/lib/aneurysm-review-evidence.mjs": [6834,"b7b2b6697fc827b8cb2b5b4fadb2b6ca41dacda628f2116aca768414b6d82e55"],
  "/lib/aneurysm-review.mjs": [8019,"dcbcd9fccdebb1b01e8cd9fa66e430b7a9067add87eae1b289285ed850ed2d82"],
  "/lib/atlas-alignment-evidence.mjs": [16530,"1cbdf32e4b80c68555eb9e2ce9e2c5aff4496f3bf2385b360f92ead8e20dad89"],
  "/lib/atlas-alignment-worker.mjs": [1236,"1c91004918329dcd6b8473b23c75631b5c4c03a49c4ee81308bf41b023a8afb8"],
  "/lib/atlas-alignment.mjs": [5987,"592fe4cb1000958209ec459d8104c4dc666c36cc6de0e94a6ab3ccc2b2ffd00f"],
  "/lib/atlas-centers-evidence.mjs": [11860,"6843959c75754fc183187c06139a7c6eedf02c1e6c1fb1925eda5b578471a3b8"],
  "/lib/atlas-robustness.mjs": [4824,"4cc250487e344adcc2c67e5992807d42e66b70d0285ca3ed92a013dcf0e56cf3"],
  "/lib/brainvision-audit.mjs": [4483,"d9596383408c2d12bcd368e64c545ae6312578045c583c4158c22888110a316d"],
  "/lib/brainvision-inventory.mjs": [3541,"985d965788f1542c31d587eae4c26788db5ac7962a9408f2a6be9b746cab7254"],
  "/lib/brainvision-order.mjs": [7678,"b85fbc6b97bd1e95410cf11836302dc0fb2f79f404586a2eba728387d5651b4b"],
  "/lib/brainvision-selection.mjs": [3300,"dc4f3bb47b687471a1e599d480dcafcd3a264ec636d882fbb8b51b5a0a0b0b57"],
  "/lib/brainvision-validator.mjs": [1162,"e8350cace318b04d15539abafc7e7a63e388e5f220e641d1348e3e6b632615a7"],
  "/lib/brainvision.mjs": [10097,"bd2c2a6d3a201dd0cff86b9d03302f8188c7f7171401dd75f66487903f839349"],
  "/lib/bundle-assessment.mjs": [4309,"bf51979599432af980b91584883914b9b2659218aecd1016ba5a3f7bcfd43626"],
  "/lib/bundle-protocol.mjs": [1950,"31f47c627165e5332ff087ae055b865d3f61530ccf145d653d56095e5d50f187"],
  "/lib/camri-validation-evidence.mjs": [4186,"422fb7be7979f6eaf72f1d7388d4e3ad8c861c8451e6b73828a1995b93e6d14a"],
  "/lib/camri-validation.mjs": [4571,"cbceb3d45e0bf32c74e1f651bd3c2dd5cca27e5fc61a13472f0c1bb19a0dc27d"],
  "/lib/center-sensitivity.mjs": [4857,"bbfdc6c41b65ab88e98f6c847ce1e117146e497ae39383c6c6fc283fa7148406"],
  "/lib/chb-enrichment.mjs": [10193,"2272cc9251fed32d7886ba796cef32180bba68697ffcdae8dc56a938fcf87a80"],
  "/lib/chb-signal-evidence.mjs": [10904,"736a8a54eb7f1d8c7194a5473de2efb2184fc71a04cceb02e3e4237335cd9d4f"],
  "/lib/cho-evidence.mjs": [5548,"b62aec83a87399502ae6f230f4e91383ff9b87fa3d6989af5f6b3e2f91b96ac8"],
  "/lib/circuit-diffusion.mjs": [6618,"5b97c19c8da1b23aafd50967f4e44778587abb89b8032a4cc11d5177eab3cf09"],
  "/lib/circuit-pairing-evidence.mjs": [13763,"4787510cd34db6aa76c81d6034582b28d558e0842f9c75cd0e83f8bc3e327cd5"],
  "/lib/circuit-pairing.mjs": [7471,"1fc6339fd1163cc589a836b147429f9df7af559f5c667023c26e863bc13925e4"],
  "/lib/connectivity-worker.mjs": [660,"7b71aa800af7b62ca33d7f1be1a17610e37ec3c4914ae7d8853497adf832cc80"],
  "/lib/connectivity.mjs": [4689,"b08f346656d11e37dfc94ec34073bb4a547c1aa4c0b5201e95372d1f35cfce8f"],
  "/lib/connectome-calibration-evidence.mjs": [11055,"9f0d3da0134caefd738efcebd73e9217ade95c40c38b78eaf4467b1e58d374fc"],
  "/lib/connectome-calibration.mjs": [10472,"bbff12711023375fb4df60b59a1accacebfffbf7463c9173b82d36a56ee81f35"],
  "/lib/connectome-contrasts-evidence.mjs": [14691,"c16a8932ca6a410f4a27f7269bb5ef4b067e6132ed8546c832c8d66f11c0e628"],
  "/lib/connectome-contrasts.mjs": [10158,"9055c89545632d059bab62cb36639884393619d34e763e3f2cfe9442ff612566"],
  "/lib/connectome-evidence.mjs": [302816,"2d22157ebd99ebcbb1da90e31b112f97929d7e2b56fddb5778b28b631be6466c"],
  "/lib/connectome-replay.mjs": [7825,"f06e7b1962b07dcd02139a2d7b8e957ab95b11f5e575960924c7f9fd1cb0ef96"],
  "/lib/connectome-worker.mjs": [417,"5e6e81909bcb3584a5fe1ed64cd04a7f0ece5f1e68de9de8bb30eb67eb856f06"],
  "/lib/continuity-review.mjs": [10807,"535bd1444fa1954bc48cf0260d622416d4a040cccc42ba8311003ff9fcb5e3f3"],
  "/lib/cork-continuity-evidence.mjs": [10634,"ddab8130afe89cbfeb93e888630399814c8b9c4133fe44aeb9f4aa2177ff07a1"],
  "/lib/cork-continuity.mjs": [8268,"601a0a30e208f1f67d2c14f42804b2b39215b83944d6a0d8182e5b7afd7dc2e8"],
  "/lib/cork-hour-choice-evidence.mjs": [3063,"faecbd5113ecf069942a2d83d6f256bca43ac1cf443accf5f7e59c09befd1c69"],
  "/lib/cork-hour-choice.mjs": [6057,"fcb48877131e7e6fe5bedaa66dd163ba12c37a6ec59c2244cd1248b6e798e844"],
  "/lib/covariance-pca-evidence.mjs": [3983,"5ac45caafd88331511fa381999717b3b95bfb0abe925535a21418fd73bf8576b"],
  "/lib/cross-task-evidence.mjs": [54752,"51e20c2075496193222ffd0f0e9c5fb13c6ab043bd5c3292f76307c955b0f9df"],
  "/lib/cross-task.mjs": [8070,"7d66d11caa494396933e575ce0dd0ada5ecbcec54833ebf4436b43c669aa700b"],
  "/lib/csv.mjs": [2799,"20f94fc469d046abb3bf210509c28b5c36dac9f97b67c00d290e0920c297f199"],
  "/lib/cue-overlap.mjs": [4585,"6ea4f0af142749e3076168f59a3a0fb340b049240f40716b9cbf75b5f89fc4ca"],
  "/lib/dallas-complete-case-evidence.mjs": [4601,"dde022d9b672b4956ba71dbb6b9a7f35cf3c0393f27b5d042484a9fbe81494e2"],
  "/lib/dallas-complete-case.mjs": [6447,"e1b88c7ca4ab34b8f02bafb8f2c34c0003c2cf6e55a9647bb3efbae3a03ee884"],
  "/lib/dallas-forecast-evidence.mjs": [13915,"864084a9fdc3758cdf071b938e57cca6ea0bc399b15de0b49d77009634adf51c"],
  "/lib/dallas-forecast.mjs": [8063,"6068095d967f6639e2c0f0bba676ac31cbb8bd46c88f812872c755811249ca04"],
  "/lib/dallas-timing-evidence.mjs": [4488,"4c1a3e6a0fd8d7a1efb3d2623b98198a410b2e4c8ec8d57ef91b695bc5aec52f"],
  "/lib/dallas-timing.mjs": [6356,"0b243e7fc7b8e5d725c31c32163fa560a6e04891f2ee4a7e0db5b1f72c74eb2a"],
  "/lib/decoder-inspection.mjs": [5889,"2b819b1c43443ede08fbe1eba5b24a29c0331ad56a9bee2281a460e8810c8b13"],
  "/lib/device-qualification.mjs": [19683,"752457dfd3190fba1f66b86af1f23548467cc2cb54c7e26c85d020172149cf9f"],
  "/lib/device-timing.mjs": [5603,"d3749a231a98eda2dc1ccd581d7af258a9f4620239b836df34d56e8eb91c9505"],
  "/lib/device-twin.mjs": [2421,"62e1d6aeb377c469994a174eb68662471f8ec95ef9471eaba3b6fe704c2abeaa"],
  "/lib/dreyer-cues-evidence.mjs": [7153,"3fe6dc5785b250f57a0b100ce1269ae9da4699c70b4b50249e84713fac67d84d"],
  "/lib/dreyer-inventory-evidence.mjs": [855,"fc46e20dac8f7698da7170663cb5a9ed910ca455800ca659da9007e0b47b5e35"],
  "/lib/dreyer-transfer-evidence.mjs": [1902,"0ec9a66013c84259ab86bef8aff2ec7c6ee981c8b62653a6eeb42a4aa76add5f"],
  "/lib/edf-decoder-evidence.mjs": [5126,"3656515635de24e9ea9d9a83ede09f849a7ff838684e40f4bc20bab89db8d11b"],
  "/lib/edf-window.mjs": [12770,"433b85ad5474a58d5234cd6e98b1e4ecb42e5bf42bbf59ad5b9e653932412061"],
  "/lib/edf.mjs": [6201,"776b3cf05e62a154a06d832df1c9f4559aa40db93cfed3b797f6b2e9b7e3eba8"],
  "/lib/eeg-cache-review.mjs": [3842,"ac56400afdf73b64d2d44c6571ce4ad09b1ba2239a91eb0c7265a7364775a2c1"],
  "/lib/eeg-release-files.mjs": [2904,"613d8e10fdc477daf76d186e09b9c60d7a8c0b42d950a94f6bac781cdd72fed7"],
  "/lib/eeg-reliability-evidence.mjs": [4998,"89dfb4a8bf64ee291c64ec5f689ceefb8ab7f86b7dbddd68f253b4f477070d21"],
  "/lib/eeg-reliability-imagery.mjs": [2871,"6c128b89a7e377498169936e8c23447d420be7af119ed6bb548d257e4f55670a"],
  "/lib/eeg-reliability.mjs": [5388,"a5b3d9d30719a09579e5c94fb9aa827abfb26d3b25fb035061592f86411111ce"],
  "/lib/eeg-routing.mjs": [2852,"36fffd29fc5f364e8b4fe4ac57c7e76cab43eb6d376a216a45f81e980fffdcc9"],
  "/lib/eeg-sensitivity.mjs": [4313,"de4406886b195c132225689ebaf7ee784f758bc990039baf4933ce55f268e996"],
  "/lib/eeg-transfer-evidence.mjs": [8955,"643d4bd5f3625af1656f94b46ccb0702458e496a4c73c17063d0885835c92e2d"],
  "/lib/eegmmidb-evidence.mjs": [5299,"0ebc3556764eee295fc7d6133422142b30aa686137b2c99af03e49f212b74d92"],
  "/lib/eegmmidb-worker.mjs": [428,"ee2d3dd6d9c4bb678248b76f06fd57c81e8980cbf2fbf4b290ffe43d3df4678e"],
  "/lib/eegmmidb.mjs": [8684,"5d64d4ec966766f9b5640f9951801ae80ba68164295ad422b1a9459c6fd9e6c2"],
  "/lib/emn2.mjs": [11698,"4f82c6777697aebb68e9fdb54dbe2f86022bca1e4af1614d2d357df8a57fd09a"],
  "/lib/encoder-cohort-audit.mjs": [5477,"37c17d700e3d799b26e34a2952c029ee338e2b2bed62222d99a0358558517d14"],
  "/lib/encoder-cohort-lock.mjs": [1706,"440a848a72457e6a7c77d7c545fccd5fc1a3abe53c8007ecff83cf8b404447aa"],
  "/lib/encoder-cohort.mjs": [8840,"728251277d461313b783f4031b5971b19ddb7b13080665f8806cc06558705611"],
  "/lib/encoder-comparison.mjs": [2891,"6f431d337e95a316e79a9eea0cba4483340ee30244e34ac9d8a6f975a0fd4a8b"],
  "/lib/encoder-completed-evidence.mjs": [8344,"62f27dcf39616217d0c24d21afcbb6fbd3a04bd67d2930a0c3b1ff384d33509a"],
  "/lib/encoder-coverage.mjs": [1710,"cfe4a6968b13a30bb11535d1a77b47198208052939b0e84bbe7fcdae823f6a04"],
  "/lib/encoder-evaluation.mjs": [9312,"db7415bd0d601ddc28c0efde318efb3761ef04bf74134d7b0fff394e3a44da27"],
  "/lib/encoder-probability.mjs": [10631,"167be9ef1fdc08e209ae970738a8499bb49a86144d4d7b4972fce02908bef607"],
  "/lib/encoder-progress.mjs": [7946,"57a965d1312e80080e7ec3aee6a57f3949ef4a15ecf2d2e7246bf7e1537d50c2"],
  "/lib/encoder-rebuild-evidence.mjs": [2358,"718b1ae92543463de10243e44ba788a109d0104f1b6b9325a48d27997a7f988f"],
  "/lib/encoder-rebuild.mjs": [1958,"82720e4894787907d32c0fa944e468680f79ff84dc612ee7a166fcc676e6168c"],
  "/lib/encoder-references.mjs": [1632,"de7f50fa8b6ac38f8ed45e52be806fc1726ea766bff001372d6dec56fb9842ae"],
  "/lib/encoder-report.mjs": [9563,"295a144cafd252e7a23f5be4f12c435057f7f2281dddf21f44bec569e55e9129"],
  "/lib/encoder-restart-clock.mjs": [6841,"fb012147e2b986139c1ab8c42cd273198bbd143fa88489dc6717b67c5c7d77c8"],
  "/lib/encoder-results.mjs": [4561,"834d01e1da66031b681e8474647133ce6754f50fe1e7fc0be05e607c84776098"],
  "/lib/epi-motion-evidence.mjs": [22033,"5a8b78033b1715ecbdb90cc0287c028a6887e2f4f012a2b3894ec7c6774e87cb"],
  "/lib/epi-motion.mjs": [7695,"6bb11fec0a37ebc75e9d3405b52d093f38e254dd23af9cb3468911d57739f75b"],
  "/lib/epi-phantom-evidence.mjs": [7069,"8a8254e4b10221db10535010742c1e1310654a20d3b60242116a7ce20fceea48"],
  "/lib/epi-phantom.mjs": [7251,"29febee3520793451643c6690e638fee062f6dbfe9a04fc84c626d9194fd5534"],
  "/lib/epi-stability-evidence.mjs": [9681,"9bb08b5a9a4ffe2226bb41764e558e26259a6523693632b85d702a1fd6feb146"],
  "/lib/epi-stability.mjs": [6431,"09bd7d29a423e788b5b209a3dc74957330b1e5dd53280085bd146f9730b3f871"],
  "/lib/event-review.mjs": [11307,"6e5ade8a744740877b9bf42e710ca0f28a8f5fd2c455166692963c5bbaf1b060"],
  "/lib/exposure-screen.mjs": [2197,"6849039b40b60cf9a08896bfd3990599bfaa9b4a3119c3e6726fd3a4c24fd2a8"],
  "/lib/extension-masks.mjs": [10412,"50ba4d5c899db98252019fa37f033a3e545c5a6e5260b2e29bd3be8e954d8e6c"],
  "/lib/foundation-validation.mjs": [6312,"f8c87e6ae54f96ddb365f0224b7caaf32b25e6a103bebf3b07e3c61974289272"],
  "/lib/gaze-evidence.mjs": [3660,"3ad03dc63ddd52622dfa7804564d90eef77f50cf61a66d646d0ac2725112a79f"],
  "/lib/graz-b-evidence.mjs": [43577,"dc7e699b4f84de522735e266de2746b740ab09f4d779e350cb66c9c08d072d63"],
  "/lib/graz-b.mjs": [5457,"c19ff4d087844e19c98d56e68a5c88b2c0e85f972f72823d6466763d93cccee7"],
  "/lib/history-balance-evidence.mjs": [27218,"0e54b5cd6d43a16821d9a7b0916140e10b432febd30a0c1ad79587cc5a06082d"],
  "/lib/history-balance.mjs": [3734,"d8d7028188c6a089b96a604d15e90911fd32065bf78b64af5737a5de3fb50238"],
  "/lib/history-transfer-evidence.mjs": [8936,"9eea60e7c4a1071bc8c0bdad01fe688648f87af10290f387243a8fafac8d38e3"],
  "/lib/history-transfer.mjs": [3855,"d5e82765eb2e75047f9b368a1ffe4fab3caac1123e1daf3b03b39d7d361deb0a"],
  "/lib/imagery-blend.mjs": [6006,"55b29e6927668f8c22e533386aaf2025bed14a4a22dacb408dc2c3aa79c47777"],
  "/lib/imagery-calibration-evidence.mjs": [13604,"2cf556fe76629b90f372d41298fd519cedd9e1e07967f83ddf48200e571d6e0c"],
  "/lib/imagery-calibration.mjs": [6781,"ffd9d644646de32817bcdcdcbc8e8f5e0227d4275bc04b3e60ed8e8ddf4e1af9"],
  "/lib/imagery-intervals-evidence.mjs": [2263,"8424283f7f06c45f5870f9fc2883a69a6ee3ddc3a0ac985654c255441e8d44bd"],
  "/lib/imagery-overlap.mjs": [6449,"e9b97d9bc4d25eb80e3f3b8fcde926f88edb37ff292278e1d41bef5e8e508a15"],
  "/lib/imagery-pairs-evidence.mjs": [1838,"924ef495f5d555a2899d430ba9650341c383cde1169ae6e0463ba7a54fbe6cfa"],
  "/lib/imagery-pilot.mjs": [7448,"8ba9a3f5c578ad0c04d23f761154632b1ba55754ef832ba87effc45b4e8643f8"],
  "/lib/imagery-resampling-evidence.mjs": [1255,"0dc32001c8edd485d142f08296bad15142f431be515d1e5094dbca4a50909610"],
  "/lib/imagery-uncertainty.mjs": [3345,"b26a813448b8cad28631e4a0ab7c08beec2cd0c01e5e47e0dc09a28953b2c73e"],
  "/lib/input-checks.mjs": [1567,"6302f0b1a666b936bb6a68442a8736346562c242af6bf184b17f28cb004fca85"],
  "/lib/ivygap-agreement-evidence.mjs": [7600,"c24702c87b345935cd4576af38c3d38402d2d1b8aa44ab2e38ca85b93fb86dc6"],
  "/lib/ivygap-agreement.mjs": [4921,"2999ee16da41535c25a121e690c48a69d1fb10c3a69bdd46a7ed9d1edf3a82f4"],
  "/lib/ivygap-consistency-evidence.mjs": [4332,"6f21c5a548783fbc1c36bb2db7af9b8d418417cfb9f0570b5189e5bd7c176d8e"],
  "/lib/ivygap-consistency.mjs": [5413,"0a12ada90d5312688e2a4dd2718bf6040fb9ae2a6b4ec027fbd0f4a804f9bebe"],
  "/lib/lesion-boundaries.mjs": [6032,"eba38845c4702875d5dc4e2592faa6629d072451e67b7bc9ed9dca0cd0e9be64"],
  "/lib/lesion-masks.mjs": [7047,"fc6c5ea9d2501761318f57ed697f8cb7aa3a5b076b44cbac7052507bd09f5078"],
  "/lib/longitudinal-review-evidence.mjs": [4617,"5cd4918ef1a305043381ee80508dc3256965bdf96e6c97d9224d85e663042521"],
  "/lib/longitudinal-review.mjs": [8535,"7ac31ca773ab582cb58d77bebfd517a6119efc8540b5cb83dd885605cbae6a51"],
  "/lib/masked-controls-evidence.mjs": [2345,"70b236e8ad5af2861fa974b79bc2ce41cbfc1ef4721a8c3e7177efd4f4f695c0"],
  "/lib/masked-eeg-evidence.mjs": [1818,"2be25f0c9d90db7979831933b8b426a060d641d2356021bdadfc6dc0393622cc"],
  "/lib/masked-residual-evidence.mjs": [7393,"02a8ef2b2e7f2201fdec7ec69d6d9e8d480d9fe0f6e1b22471808a65c8a996a8"],
  "/lib/masked-residual.mjs": [3285,"02bc56d9daec483185678ec19da3f8505b6a4a1e639ef18e7e9b4c5b21f2bd98"],
  "/lib/meta.mjs": [5850,"1f06c467321686acc4bae4c55c9c247fd11f65533b2007e32449ca40117d98f2"],
  "/lib/ml-demo.mjs": [2590,"263ff715d440ebfa3d226566c45cde48adf682f538fc25350930e26902111a54"],
  "/lib/ml-embed.mjs": [12094,"14353bd1c2ca96b35bc994c158137235dbe974b015d416bf2fdb0fe5f2b34fad"],
  "/lib/ml-eval.mjs": [6545,"60f1998a2e42ff4ae6e6a1daaecde88dcb22defcaa2c4526e7ea29c3b6911114"],
  "/lib/ml-impute.mjs": [4949,"52b0e660b622eef9f556ee12fe67a2dace139a4894be8acd8c14edc642dc72a1"],
  "/lib/ml-pipeline.mjs": [3686,"e97d3dad84ff07e751b01dfe218a6848acb3105601a70eb59855e4b66e243f5a"],
  "/lib/ml-report.mjs": [11325,"f10d7641ef92921634d55be7660f2b79738ac4e136eff9b4fe2bd33f044355a4"],
  "/lib/ml-shap.mjs": [5508,"032b5a99ae13beced0e74d523bbfc90267cf7dd9f432f97fa8fa8c2dc7269ce5"],
  "/lib/ml.mjs": [79109,"ad19f9228904a23e093b591dda07c568bcfa901a6f518e2e7fca9f957c56fec8"],
  "/lib/models/infer-worker.mjs": [4347,"64d6fd83b067c75fb70a96fcbc0d8149ced4a42faa21c5c4278df4c6e840cb31"],
  "/lib/models/installation.mjs": [2335,"0c834ad766eb86cbaa2cfbc0e53be491304428265a150b2ffb298aa9cdbec56a"],
  "/lib/models/ner.mjs": [3040,"1c2e90ca792574cc27cdf3c112c8d6c955e1cbe0e92982c552c6f7077e61eb47"],
  "/lib/models/pipeline.mjs": [3573,"7dd97be9fb128803c2dc7be067db98a7c5c5d8c313926ac1335a909848caedd8"],
  "/lib/models/tokenizer.mjs": [4500,"6e711bcd0012de0355b67cd5474ab8096d9d749be4833f872961371affd8d85a"],
  "/lib/motor-imagery-evidence.mjs": [4342,"d427c3738424e6cb18b33a2678c93a5fe93ca8653eb420779c88c1b5e368f800"],
  "/lib/motor-imagery-worker.mjs": [808,"50b1a093f5f4663debad98b4430d2b58b692a5c5dfde78567774a49823931893"],
  "/lib/motor-imagery.mjs": [7543,"3490596994b4b327393414c95cb934d150b2fa183aaf4901b42c9c89ae650718"],
  "/lib/mouse-forecast.mjs": [1736,"a3511378cd8201ea261d71ccaa037caed9f819f73c3f4f30927ca713f1d37d55"],
  "/lib/mouse-holdout.mjs": [2004,"3526f50bac6dcea237f8dbe208cdbfdef73582d76db8e9f273e508db1624d623"],
  "/lib/mouse-model.mjs": [9563,"8eb7973ca410e94959c3b663844bbaf5fa95c531a9834672e134fcd420b50941"],
  "/lib/mri-quality.mjs": [4107,"09137758aa34921325a80c5285c4346a1fab80858053840034b20560e7c85f2e"],
  "/lib/neonatal-agreement-evidence.mjs": [6925,"3a7c7ba1183041c551277e68d3c313c7fdac0b8cfc0a5a4c0c7703debf4c81d1"],
  "/lib/neonatal-agreement.mjs": [7020,"4b16d88a0f5c260df1dab1bee7520d517a4a80af6b21aa9fae8f731c8ffdfa23"],
  "/lib/neonatal-intervals-evidence.mjs": [7176,"f8bb67a87e240cbabb87961f3a6ae087b64df04bba22bb936379133b792ac117"],
  "/lib/neonatal-intervals.mjs": [7357,"24fa08f5b8e7b2bf4338597999c6fec02e7c60228704a15d9dc4f74ee987b01f"],
  "/lib/neonatal-review-evidence.mjs": [10157,"ed25494fa66ebb2c50d59ba5f1dc1df736ee84cb723ee7272d0647dc19ddccb0"],
  "/lib/neonatal-review.mjs": [8564,"2100266b5367fbed21139f3b08168c623cdc80583c9a198cba2cb462522b3a63"],
  "/lib/offline-check.mjs": [2233,"107d6d7af2372acd4237bbf91b240b876e97326a67c14907d3bb3b5167bdfbd6"],
  "/lib/oncology-review.mjs": [11860,"1814be483b61ca1cb52362506c9b9111cf80909633a151c786121a480a7ce123"],
  "/lib/oncology.mjs": [23274,"d3294c164aeb1116a041d06aa7e1f55c00672a4cf2c1994f6aef42c510a40438"],
  "/lib/paired-errors.mjs": [4894,"121acfbb5458cb59469d4cb9d387487dadf6a7f6c8b726a58f1a9c83daaa643d"],
  "/lib/paired-followup-worker.mjs": [710,"8778db0dac0cd91a18f22e13f52be5102a2f7d7522b0a23ac730ea2eb84aba83"],
  "/lib/paired-followup.mjs": [13015,"c4c51bf3384e3b32fa7a36efbb37f122e8e95f5fb59645d48ce3926ed89c53fe"],
  "/lib/paired-ledger.mjs": [5741,"078e0b170160df141e26650d9efc365d247a1c225ef9e9174e68efa2c590c0b4"],
  "/lib/pediatric-review.mjs": [7487,"2ba9e80a291f0b1e579cfd543e69d2fa69023ee6fa3594ecc0ead4542a10ad96"],
  "/lib/phantom-replay.mjs": [6044,"83d21e63e46b394254a9ed088ce59df7bf7738e61dda7f5ab9d671758a75d7bf"],
  "/lib/phantom-shift-audit.mjs": [7318,"8ead7faa551157c9e17194887b91783e954531fc204a17a808dd0b1326ad9155"],
  "/lib/phantom-shift-evidence.mjs": [14067,"1a7c0c36092996fde3cdbbec603c338c77de94e66b09fc88e984da4ebcd13d01"],
  "/lib/phantom-steps.mjs": [7956,"925ce36902c1a46dc3c38885119d9518c0a35a2a196186b39bf6ee7e40796e7d"],
  "/lib/pilot-release.mjs": [19776,"89fec37e661c476ece70612d37a5264ce1146b5b224552cc130850d4b70373c1"],
  "/lib/pilot-review.mjs": [5891,"b7f29fcea95733264e339b967ab1764456e686cd82bbf70806510c2bae5b8aed"],
  "/lib/power.mjs": [5638,"3168be5183170e885315c769a1de2c94d4a9cc7c25d8dcf5edb77bd4bfbd7fdb"],
  "/lib/project-bundle.mjs": [15866,"2c577423602611fc12f616eae37f64d94ef55ff8e35caa633fcc69937455a480"],
  "/lib/protocol-fields.mjs": [2629,"1e1126c31b9605fff75f84dacb573b4ea19ac1c6b53bec4e2d4f4fd8bfe63e19"],
  "/lib/protocol-history.mjs": [8173,"53d0c5497924f7fc2237a75c78381ee62f480165259bab0a5702a81f801ccf6b"],
  "/lib/protocol-signoff.mjs": [2321,"e686e866caeb41f00d80ebd069f00902337017164df5ffe0a077b93dc4b6baa1"],
  "/lib/public-comparison.mjs": [27010,"db092315eeb499312f5b6aadef4a7d8d1f3b148402f8525c69f308fe7ac079d2"],
  "/lib/public-imaging-comparisons.mjs": [6684,"dac4375adb593f67490e209994eadece3e832764c6a29e4b25607e1adee81499"],
  "/lib/public-reader-comparisons.mjs": [4563,"6105ffcd2e021f00ff7c8bcab7d62d322f2f51e44aca3c10051ff2b190da1080"],
  "/lib/public-sleep-comparisons.mjs": [7103,"8c661174db5a896a25b8020402d1f3b5c058a3be422f77ad96732d3b526a3fe5"],
  "/lib/publication-handoff.mjs": [6197,"e0c694a24430b02e9abda7404de4c620029a9b7299454aabdf88c3126317476f"],
  "/lib/recording-replay.mjs": [2586,"fd68f0f191ae80eaa9e7e5c5a96ed48a32e9ea4a89af1d7f696a69de2fa95aa0"],
  "/lib/reference-exchange.mjs": [16053,"74d362e691f7355be92404dbbd1422bb549e0712553173f88eb00e8a4b198ce1"],
  "/lib/replay-drill-evidence.mjs": [6267,"e4a44c1d3dd9cbcdf8321a1804040a9eddd3b93ae504874c7517029337f81369"],
  "/lib/replay-drill-receipts.mjs": [5578,"3fe59411dee64dfbd9d317bf66775fcb325ee67646448cf265d4018052d7ea94"],
  "/lib/replay-drill-review.mjs": [2012,"8f8c531e92ac50a18adfa14b112a1c2f35f01e9405de27f03b2437f6587421f1"],
  "/lib/replay-evidence.mjs": [1353,"f06d632cb0d80b5bd14ced6e7abf57e2693cbea475f3d7108389295b12b50782"],
  "/lib/research-governance.mjs": [6776,"c2cd4d5fbcf6acdd0febc51860de29e8b169c150b546bf6f26f7c0a60fd607bb"],
  "/lib/research-labs.mjs": [7602,"a44171c22a6efd4ed11a184880ab5163f4c46de8f0924fc2cfa885b082b79a5c"],
  "/lib/research-notebook.mjs": [16021,"624cff19a0de065087d6080c7cde5871e46f8ed6d100c3bf984b7862d24f5cd5"],
  "/lib/research-observation.mjs": [6233,"a5b75166d9f11bc5aa4fa65387b92e61b5130b5624e6844f9516e0b5356f4567"],
  "/lib/research-tools.mjs": [7011,"0c4540090474ec1a153b379670cd659846f57d29cefa299eb385226053ecaac3"],
  "/lib/review-project.mjs": [4511,"bc0a33a78a8baa2f92e792e28965a4dba7e12bd6b15d36ca1adaa980d1296e3b"],
  "/lib/routing-native-evidence.mjs": [19066,"9aeef0c65ed75db7826e42a153c82e53c9a83abb381c494b6ea91e8510b4e0b9"],
  "/lib/routing-native.mjs": [4490,"9d207497ed1b6fb10ed5978256575ab303555c8120cf88f4e51bb8735257c542"],
  "/lib/routing-recording.mjs": [4337,"42774b0ff1e1d4a5c5fbc7cfdf50e29a3bb2f7212af5afd8111bb93a3996737b"],
  "/lib/routing-repeat.mjs": [4638,"038e2378d843ddfb8885e7cbab928451b6428f13e806b0bc264cddb8a4fb8bde"],
  "/lib/run-refits-evidence.mjs": [5543,"ca955db3ffc3404b32b3cd8bb305dc71c6c4ce4c70a7496fbaec8781bf98a581"],
  "/lib/run-transfer-evidence.mjs": [36744,"4681aebe847a556b7e464d25f2fbab75237ee2a68a166341dafe412f0da12d95"],
  "/lib/run-transfer.mjs": [5772,"d43dd83a875c85b429f8ebf0ce868b5550c4e8da71a8bc322c80cc966f769be3"],
  "/lib/science.mjs": [2550,"bad9cedc56054afedaeaf275e343808c2c9da7808f6722c779bbb08c50c8b016"],
  "/lib/screening-flow.mjs": [5417,"ad61ddad370f4a807ca7f6db750a5f7c15f81097e217b31732d363d7653bf715"],
  "/lib/search-monitor.mjs": [13655,"1dfb04239681b6b5769bc8ed8a2b9c43e3a85aca433dba58f795d11d90d7cdda"],
  "/lib/session-distance-evidence.mjs": [7175,"ab0c49eedaea73fecb43310a74388db1f6b09b048a924a3793df6e2ee4cbfd65"],
  "/lib/session-distance.mjs": [7308,"5993c02662d0e5b0be1b0daf6bccb9e3b3a712eb0f7afd7eceb4571abd77fc43"],
  "/lib/session-repeatability.mjs": [4208,"7e8a49132ec7fef52dc3dfdbb635984946423a39b2963800e5ceaf6077506d59"],
  "/lib/session-review-worker.mjs": [679,"6ae43579313356cc4e340d8ca4ee87f7188855ca935847ae16fa17ba7bd6c73d"],
  "/lib/session-review.mjs": [15501,"4b10fcbcb8a167be8615114c9e625e8b6df0f771a5aff4ccd395110f17b1f10c"],
  "/lib/signal-coverage.mjs": [7893,"ac86eaf2c7078d4805d246990b706cfe67a9decc024b452ad0ce62a8687dabbe"],
  "/lib/signal.mjs": [10065,"bd902f88dbfbf19dc8ff854a5a1eb37e72ec162308d83795e8e7605814c8b050"],
  "/lib/signed-review.mjs": [16029,"da7dd38c62c0076946e65af62a34149b5f3d501bd824db47527c744f2960eb2c"],
  "/lib/sleep-channels-evidence.mjs": [9037,"52b2cff9f5db4bd37300d466c6178ea4fc919a3ff3c534deccdb753d4288b2ee"],
  "/lib/sleep-checkpoint-evidence.mjs": [3294,"9b4ce58aa7dfa49c7e54da324f60622fd5b105b2c315dceec11b898903062432"],
  "/lib/sleep-checkpoint.mjs": [6336,"f64efd2e3fc1dd272008f547264b2df9007f3c056c2d62cded5421ad46c71fc1"],
  "/lib/sleep-context-budget-evidence.mjs": [4215,"72a8c4cf5bdc0041f50dbdd08241f49d272adce97e862b7c2b8e69193c70428b"],
  "/lib/sleep-context-budget.mjs": [7652,"2eb036b98bd6585be1b02ca487c84bd4d4b593029fddd1804c3ec107ebc68d00"],
  "/lib/sleep-coverage-evidence.mjs": [9151,"6610b7e4df6f40f7d218be1e22655abcb2b434531c580cb93a0c37176848ad66"],
  "/lib/sleep-coverage.mjs": [9877,"c18bb7f60c393460a4517787c0c6519bc886871a2efe5da781e5f9de4cdaddc2"],
  "/lib/sleep-epoch.mjs": [4140,"12c4d497322c0ab5d6e3520d11c96ad11543527fcf2b298e2f826eb031c5bc3e"],
  "/lib/sleep-evidence.mjs": [8944,"4856cbc7f53272cfb1d4c0e4848873052e80ca3c1145ac7e969a19041a1a990d"],
  "/lib/sleep-forest-evidence.mjs": [14662,"33f249e09ab054c60a9a58567771b41158872bf0ce4d3feb7b7687d39a7618e2"],
  "/lib/sleep-layout.mjs": [2711,"e56b5bd4e5de636a26dbf1b3f5e1da5ba584ccacbc907f510030f085a871cb82"],
  "/lib/sleep-linear-evidence.mjs": [9704,"82f7118e983c39a0fe84253575e96e6eccc795385faeda3e970a26ffb5930521"],
  "/lib/sleep-linear-stages-evidence.mjs": [3895,"b5d82f880053b3af62193ef46910cc0d513e90b9951dce1eb78e4f183f27c1a5"],
  "/lib/sleep-overlap.mjs": [5904,"45747ec4ddf3565bafa60b1e43ae6d7e00db6cbce1736a289639f5b3ffa7f71e"],
  "/lib/sleep-pairs.mjs": [21545,"97f4ad1ebc61655c49d3cf0a6e483259bd635f13cf1de458c8a34140e124faf0"],
  "/lib/sleep-plan-checks.mjs": [5894,"1d16570542ab2a195d85bb8dae43a90d1ba496549c8436106cdfdbe1f976bbc2"],
  "/lib/sleep-repeatability-evidence.mjs": [3268,"3082ece2b854def9a5f0574daf7037decc559bef0225519534aadd4991ec3822"],
  "/lib/sleep-repeatability.mjs": [5437,"343055d7af346352f259ab59261e6380d99ad574ea25a021d84453d45cb88802"],
  "/lib/sleep-review-budget-evidence.mjs": [6018,"5b98d505f02b5f794c25c5a00bce94d66907e33ac7f566a8d77f7a20a3f28e40"],
  "/lib/sleep-review-budget.mjs": [9137,"4b3c85b50e378196c83f67d5137aee6579aa9784aa0c5f1358477647ad6e46cb"],
  "/lib/sleep-review.mjs": [5434,"5158bba447ce8c8a9b962d9ea61b9032922c2d151f8662be86140ac4f0c7e45a"],
  "/lib/sleep-routing-evidence.mjs": [5107,"035c901d95f6ef9219ff80c1cb73d5238ad96ea242d2fa67fa35f256b8a56a4e"],
  "/lib/sleep-routing.mjs": [5775,"aae80e43a8460a1c0fd30c0679fa12e72e7ec63f33d1cbf484cc7f9d5fd09c52"],
  "/lib/sleep-stage-mix-evidence.mjs": [9373,"0ba124c4695aa50da8f03ed5b7bf979051b1fbd19a63a0af2ddfe37499c592bb"],
  "/lib/sleep-stage-mix.mjs": [6426,"bbac6fa478488909fefbad85c1b0e7016f1a5a2d36cabc88f9b010a3ed0c4f57"],
  "/lib/sleep-telemetry-evidence.mjs": [4986,"8d5d799c300d5b7c104927ede0406a0de0a8079f712ea33c0a4f2b8ba28dc990"],
  "/lib/sleep-transfer.mjs": [7258,"6e0d5a3f662ec87f89d2587af3b9d3b57ce1d640346256c3ba7c14a3a2444a3d"],
  "/lib/sleep-transitions-evidence.mjs": [7260,"6a6e98ddda2b00dc770302742f02d9dd80ad27882e5aec27c668b2ff466ff474"],
  "/lib/sleep-transitions.mjs": [4525,"98795ff5ae63f50c492d297123ea1ece5f3883b04f04c509668bd603c49d2fa4"],
  "/lib/sleep-worker.mjs": [808,"350dcaad8b867206caeaf015ede3b15eb43520d760571950b9bf6f43d0a480bb"],
  "/lib/state-donors-evidence.mjs": [11071,"a9fb095e13baa47e4438567903bf350a7b493781a0e3ffd3c07dcc14cdb08653"],
  "/lib/state-donors.mjs": [7874,"4c8beec39b4f8a9406868516462336f1074960663baa59d05fd855bf3f20c059"],
  "/lib/state-replay.mjs": [23191,"4601855fdf5392581c2bb6f9b2f1265cfaf4b3805141182ae20dc472d46443ef"],
  "/lib/stats.mjs": [19691,"d0e8c4d222a07b5ad087225759c52d2e76d0630b3b777d8f554c86c200fe23d1"],
  "/lib/study-inventory.mjs": [46759,"a3490f97791c0c8ed80bba52d651c7f7eb973383d5fc8357845af5ecdfd96d96"],
  "/lib/study-plan.mjs": [17816,"a573e0ce8c19ba65fa27d8e1669b29713909c179306c7d13b471cd0ea58f19ed"],
  "/lib/table-replay-worker.mjs": [1003,"b8e4f38b56c185b8bf72401c651e77aa72f352671a7e4e35c3b7fc7bdb939282"],
  "/lib/table-replay.mjs": [8198,"544e0fd93d7b75e2080ca9ce785a05407eda455824bfc0f0ece1a132bb1a9ff0"],
  "/lib/team-metrics.mjs": [12114,"3e6ab8463487b13bf68573da904f0b964cc309ac5ca660c834c304da66176907"],
  "/lib/telemetry-pairs.mjs": [6358,"06e586c801e1b241f3e7602453496a641a847cb92cd6e4d20a46cc42355500b1"],
  "/lib/tmb.mjs": [2496,"3d5a3e5a647a7799cd589d15f5d1c71986ded09abe7431f145b356f30806e678"],
  "/lib/transfer-pairs-evidence.mjs": [8377,"8c85b476308961e4629ee9f3507ef16e3f1871dd4ad0aa1b48820d9f57f20020"],
  "/lib/twin-revision.mjs": [2804,"6485b9d9d9654df6845f72f79f7cc8ddecfd4c4b7b6d330a8c18402cbb768aae"],
  "/lib/vascular-boundaries-worker.mjs": [1377,"87a9965ec693f224d846b89b6afa66017e4803bf3cd1b5c1ba8878fac692d596"],
  "/lib/vascular-boundaries.mjs": [8051,"ec713d9f3bda0c69adc7c24f5819313a9a0f218d67bffcecbde2e3633240257a"],
  "/lib/vascular-review-worker.mjs": [633,"1ebed76a424bc2e2553894372bfc51ccea16851e1fca8c1aa78abe3ef7e049aa"],
  "/lib/vascular-review.mjs": [11157,"33772ed6011726dc5757326bbc1fd425c8719ac241056141ad396c68e60cb5a8"],
  "/lib/worker.mjs": [1087,"0211c176f3e323d63759978ff54f3891511a326f6a0b6c243717fca561214d3f"],
  "/manifest.webmanifest": [517,"566db9c69d2db85ae785cab35e592e3158e25b729fd0513c5a78443c4b37e1ed"],
  "/models/registry.json": [4002,"45f43e49c1fff2ac862a9bf62a059f4b879d0e14ecc85329e59c19a04c70ee82"]
};
// END GENERATED SHELL DIGESTS

// The digest is also part of the cache key when the display version stays the same.
const SHELL_CACHE = VERSION + ':' + SHELL_DIGEST;
const SHELL_URLS = new Map(SHELL.map(path => [new URL(path.slice(1), BASE).href, SHELL_CONTENT[path]]));
// On-demand runtime files share the model cache and are removed by its clear action.
const RUNTIME_FILES = {
  "vendor/onnxruntime-web/1.30.0/ort-wasm-simd-threaded.mjs": [
    24381,
    "e13f7f94fc51b4ca72b12faeb1ee95f4ace6dfbc8939bc718aabdc0a27c4299b"
  ],
  "vendor/onnxruntime-web/1.30.0/ort-wasm-simd-threaded.wasm": [
    14239897,
    "3398c10d07d229bd91b364548e130e0e51a8e5704b88c7c083ebbeb78842dee2"
  ],
  "vendor/onnxruntime-web/1.30.0/ort.wasm.min.mjs": [
    50126,
    "219e6a1fc8a9938268d18efca3c91d310bd2f4a59bbd13744df5b2b7fc6cee3b"
  ]
};
const RUNTIME_URLS = new Map(Object.entries(RUNTIME_FILES).map(([file, pin]) => [new URL(file, BASE).href, pin]));
const APP_INDEX = new URL('app/index.html', BASE).href;
const hexDigest = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
  .map(b => b.toString(16).padStart(2, '0')).join('');

async function verified(response, url, consume=false) {
  const [size, hash] = SHELL_URLS.get(url) || RUNTIME_URLS.get(url);
  if (response?.status !== 200 || response.redirected || !response.body) throw Error('Shell asset unavailable');
  // Hash the decoded body, including compressed HTTP responses. Stop on overflow.
  const bytes = new Uint8Array(size), reader = (consume ? response : response.clone()).body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > size) throw Error('Shell asset exceeds expected size');
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== size || await hexDigest(bytes) !== hash) throw Error('Shell asset digest mismatch');
    return response;
  } catch (error) {
    reader.cancel().catch(() => {});
    if (!consume) response.body.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

// A scan deliberately bypasses serveAsset, which can fetch and repair a cache miss.
// Inspect only this worker's installed shell. Do not open, create or enumerate caches.
let inspection;
async function inspectStoredShell() {
  const urls = [...SHELL_URLS.keys()];
  const report = { type: 'cerebro-shell-report-v1', version: VERSION.slice(CACHE_PREFIX.length),
    digest: SHELL_DIGEST, total: urls.length, verified: 0, missing: 0, rejected: 0, unreadable: 0 };
  for (let i = 0; i < urls.length; i += 6) {
    await Promise.all(urls.slice(i, i + 6).map(async url => {
      let response;
      try { response = await caches.match(url, { cacheName: SHELL_CACHE }); }
      catch { report.unreadable++; return; }
      if (!response) { report.missing++; return; }
      try {
        await verified(response, url, true);
        report.verified++;
      } catch { report.rejected++; }
    }));
  }
  return report;
}

self.addEventListener('message', e => {
  if (e.data?.type !== 'cerebro-check-shell-v1' || e.ports?.length !== 1 ||
      (e.origin && e.origin !== BASE.origin)) return;
  const port = e.ports[0];
  inspection ??= inspectStoredShell().finally(() => { inspection = undefined; });
  e.waitUntil(inspection.then(report => port.postMessage(report),
    () => port.postMessage(null)).finally(() => port.close?.()));
});

async function downloadAsset(url) {
  const response = await fetch(url, { cache: 'no-store', mode: 'same-origin', redirect: 'error' });
  return verified(response, url);
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    // Avoid staging another update behind a worker already waiting for active tabs to close.
    if (self.registration.active && self.registration.waiting) throw Error('Earlier shell update still waiting');
    if (SHELL_URLS.size !== SHELL.length || SHELL.length !== Object.keys(SHELL_CONTENT).length ||
        SHELL.some(path => !Object.hasOwn(SHELL_CONTENT, path)) ||
        await hexDigest(new TextEncoder().encode(JSON.stringify(SHELL_CONTENT))) !== SHELL_DIGEST)
      throw Error('Invalid offline inventory');
    const existing = (await caches.keys()).includes(SHELL_CACHE);
    const cache = await caches.open(SHELL_CACHE);
    try {
      const urls = [...SHELL_URLS.keys()];
      for (let i = 0; i < urls.length; i += 8) {
        // Settle every write before dropping an interrupted cache.
        const batch = await Promise.allSettled(urls.slice(i, i + 8).map(async url => {
          const body = await downloadAsset(url);
          await cache.put(url, body);
        }));
        const error = batch.find(result => result.status === 'rejected');
        if (error) throw error.reason;
      }
    } catch (error) {
      if (!existing) await caches.delete(SHELL_CACHE);
      throw error;
    }
    // Default lifecycle. An update waits for all clients of the old worker to leave.
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k !== SHELL_CACHE &&
      (k.startsWith(CACHE_PREFIX) || (BASE.pathname === '/' && /^cerebro-\d+\.\d+\.\d+$/.test(k))));
    await Promise.all(old.map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function serveAsset(url, cacheName=SHELL_CACHE) {
  const cache = await caches.open(cacheName).catch(() => null);
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) return await verified(hit, url);
    } catch { /* Repair only from matching release bytes. */ }
  }
  const response = await downloadAsset(url);
  if (cache) await cache.put(url, response.clone()).catch(() => {});
  return response;
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin ||
      !url.pathname.startsWith(BASE.pathname) || url.pathname.startsWith(new URL('api/', BASE).pathname)) return;
  url.search = '';
  url.hash = '';
  if (SHELL_URLS.has(url.href)) {
    e.respondWith(serveAsset(url.href).catch(() => Response.error()));
  } else if (RUNTIME_URLS.has(url.href)) {
    e.respondWith(serveAsset(url.href, 'cerebro-models-v1').catch(() => Response.error()));
  } else if (url.pathname.endsWith('.mjs') &&
      (url.pathname.startsWith(new URL('app/js/', BASE).pathname) || url.pathname.startsWith(new URL('lib/', BASE).pathname))) {
    // Unknown app modules belong to a different release. Keep unlisted vendor resources network-only.
    e.respondWith(Response.error());
  } else if (e.request.mode === 'navigate' && url.pathname.startsWith(new URL('app/', BASE).pathname)) {
    e.respondWith(fetch(e.request).catch(() => serveAsset(APP_INDEX)).catch(() => Response.error()));
  }
});
