# Cerebro OS

**Cerebro OS is a browser-based workspace for neuroscience, oncology, and EEG device engineering.** Researchers can take papers from search through paired screening and quantitative synthesis. Engineers can compare a recording with a frozen device model, export their findings, and have a second reviewer reproduce the comparison. Projects stay on the device by default. An optional Node server supports manual transfer of selected project data.

Cerebro OS grew out of the *AXON Research v0.1* prototype. It is a ground-up rebuild: every v0.1 capability is kept, and AXON workspaces import automatically. It runs with **zero npm dependencies and no build step**, either as static files or through the bundled Node server. The only third-party code is the self-hosted ONNX Runtime Web (MIT), vendored with a hash manifest.

> Research use only. Cerebro OS is not a medical device and does not provide diagnosis, prognosis or treatment recommendations.

## Research checks · December 30, 2026

[Draft review 28](https://github.com/alovladi007/CERBRO-OS/pull/28) adds four offline analyses and a [check for missing or damaged app files](docs/SHELL-INTEGRITY.md#check-an-installed-copy-before-disconnecting). The [platform review](docs/REPLAY-REVIEW.md) lists the checks, their limits and the remaining decisions across all twelve laboratories.

- In **Research laboratories → Compare sleep studies**, compare [EEG with and without the eye channel](docs/SLEEP-TRANSFER-MIX-RESULTS.md). Changing the mix of stages reverses the direction of the apparent gain in the hospital study.
- In **Research laboratories → Study inventory → Rebuilt EEG model**, [bound how many predictions could have changed](docs/EEG-COHORT-AUDIT.md) between runs.
- In **Research laboratories → Open motor imagery**, inspect [the eight-person pilot](docs/IMAGERY-PILOT-RESULTS.md). The historical score reproduced, but the previous instruction and trial order predicted held-out cues better than post-cue EEG.
- In **Engineering → Phantom transfer**, examine [signed voltage steps](docs/PHANTOM-STEPS-RESULTS.md). The detector found all eight primary edges and produced 816 extra detections.

The [research integration](docs/RESEARCH-INTEGRATION-CHECKS.md) reached `main` on December 29. See the [current plan and evidence for each laboratory](docs/ROADMAP.md) for the next independent checks. It has no clinical authorization, public deployment approval or approved pricing.

- **Start a study.** Open `/app/#overview/plan` to [freeze a protocol and source snapshot](docs/STUDY-PLAN.md), link a saved run and track local review. [Independent screening](docs/INDEPENDENT-SCREENING.md), [private table replay](docs/TABLE-REPLAY.md) and the [review bundle](docs/PROJECT-BUNDLE.md) support work across profiles.
- **Check signal quality.** The [input inventory](docs/EEG-INPUT-COUNTS.md) counts 5,439,499,424 EEG channel values from four datasets after removing overlap. These are measurements, with repeated observations from the same people. The [completed native-rate audit](docs/EEG-RELIABILITY.md) covers 1,526 recordings, 109 people and 1,780,056,064 EEG values. The 327 imagery files are included once. In a separate [cross-night routing study](docs/SLEEP-ROUTING-RESULTS.md), personal references resolved 17 of 22 lead pairs, compared with 19 using pooled references. The [masked sensor experiment](docs/MASKED-RESIDUAL-RESULTS.md) did not establish a neural correction advantage over ridge.
- **Inspect failures.** Examine [sleep changes](docs/SLEEP-TRANSITIONS-RESULTS.md), [held-center EEG and fMRI comparisons](docs/CONNECTOME-CONTRASTS-RESULTS.md), [CHB-MIT event detection](docs/CHB-SIGNAL-RESULTS.md), [sampling bias](docs/CHB-ENRICHMENT-RESULTS.md) and [head-phantom transfer](docs/PHANTOM-SHIFT-RESULTS.md).
- **Reproduce a run.** The [offline comparison tool](docs/PUBLIC-COMPARISON.md) supports 108 comparisons in 25 analysis groups. Search by dataset or condition and open a direct link from a study. The [PostgreSQL worker queue](docs/TEAM-REPLAYS.md) can recompute seven specified analyses from authorized local inputs. [Recorded drills](docs/TEAM-REPLAY-DRILL.md) show which paths have been exercised. [Pilot measures](docs/PILOT-MEASURES.md) distinguish verified work, missing attempts and unknown costs.
- [Compare both 100-fit EEG evaluations](docs/EEG-ENCODER-RESULTS.md#reconciliation) in Study inventory. The [December 29 rebuild](docs/EEG-DEVELOPMENT-REBUILD.md) verified all 100 fits. Two [PhysioNet evaluations](docs/EEG-COHORT-REPLAY.md) reproduced 68.91% balanced accuracy on the same 43 held-out people. The [probability reviewer](docs/EEG-PROBABILITY-REVIEW.md) accepts two matching, pooled reports for inspection on this device.
- [Review BrainVision discrepancies](docs/BRAINVISION.md#bids-metadata-diagnostic--december-28-2026) in the planner. The pinned metadata failed validation. Processing is on hold. The [BIDS evidence review](docs/BIDS-RECEIPT-REVIEW.md) checks what the human and mouse reports establish separately.
- [Sleep Telemetry](docs/SLEEP-TELEMETRY-PLAN.md) reports transfer to a separate hospital study. The [night viewer](docs/SLEEP-TELEMETRY-VIEWER.md) and [stage replay](docs/SLEEP-CHECKPOINT-RESULTS.md) cover the same 44 nights. [MRI motion checks](docs/FMRI-MOTION-QC.md) cover aligned images and a scanner phantom.
- [PostgreSQL migration and restore](docs/SYNC.md) and [offline AWS evidence review](docs/AWS-ISOLATION-EVIDENCE.md) describe distinct operational checks.

## Study inventory

[Resume a stopped EEG study](docs/EEG-RESTART.md) from verified recording and analysis checkpoints, or regenerate both offline previews from the repository.

Open **Research laboratories → Compare motor tasks** at `/app/#research-labs/cross-task`
to [compare cue-balanced training](docs/HISTORY-TRANSFER-RESULTS.md) across
movement and imagery. Change the test group and inspect both fixed-training
and paired refit intervals. The [run study](docs/RUN-TRANSFER-RESULTS.md)
lets you vary which training run to omit and which opposite-mode run to test.
The aggregate endpoints are `GET /api/v1/eeg/history-transfer` and
`GET /api/v1/eeg/run-transfer`.

Open **Research laboratories → Explore calibration** at `/app/#research-labs/graz-b`
to compare six personal EEG training plans across five recording sessions.
Read the [results and reproduction steps](docs/GRAZ-B-RESULTS.md) or request
the aggregate summary at `GET /api/v1/eeg/graz-b`. The
[PhysioNet recovery guide](docs/CROSS-TASK-RESULTS.md#work-in-bounded-batches)
covers partial caches and offline verification.

Compare [group EEG and fMRI maps](docs/ATLAS-ALIGNMENT-RESULTS.md) across Desikan and Destrieux, inspect individual connections and replay 9,999 paired shuffles per atlas in the browser. The [paired diffusion comparison](docs/CIRCUIT-PAIRING-RESULTS.md) measures how much closer a person’s own EEG comes to their fMRI than other EEG recordings from the same acquisition group.

Explore [hand-cue and sleep-stage sensitivity](docs/EEG-SENSITIVITY.md) in **Research laboratories**. Compare errors for each class, change the class proportions and export the analysis locally.

Open **Research laboratories → Study inventory** at `/app/#research-labs/study-inventory`. Inspect the 24 sources, 19 analyses and 22 workflows, export the full inventory or [verify local inputs](docs/EVIDENCE-AUDIT.md). The Node server also serves the aggregate inventory at `GET /api/v1/study-inventory`. The static app works independently of that endpoint.

Compare [personal and donor predictions when the two disagree](docs/IMAGERY-BLEND-RESULTS.md), examine [variation in follow-up timing](docs/DALLAS-TIMING-RESULTS.md) and inspect [surface distances for controlled changes to vascular masks](docs/ANEURYSM-BOUNDARY-RESULTS.md). These studies reuse existing participants.

## Quick start

```sh
git clone --branch main https://github.com/alovladi007/CERBRO-OS.git && cd CERBRO-OS
npm run fetch:models # optional, once: download and verify model weights (67 MB)
npm start            # http://127.0.0.1:4700  (Node ≥ 20, no npm install needed)
```

To inspect the December 30 draft in a new clone, run `git switch --track origin/research/independent-replay-qualification` before starting the server.

Open http://127.0.0.1:4700 for the landing page and http://127.0.0.1:4700/app/ for the workspace. To update an existing copy: `git pull`, run `npm run fetch:models` if the registry changed, restart `npm start`, then press ⌘/Ctrl-Shift-R once in the browser (the app is an offline-capable PWA).

To try the tools on fictional data, use the buttons in **Analysis lab**:

- **Synthetic cohort**: general statistics, regression and survival.
- **Synthetic oncology trial**: the Oncology tab.
- **Synthetic biomarker cohort**: the Machine learning tab. Its structure is known, so you can see whether a method recovers it.

### Commands

```sh
npm start                  # server on 127.0.0.1:4700
npm run dev                # 127.0.0.1:4701 with access logs
npm run start:sync         # opt-in local accounts + project-sync pilot on 127.0.0.1:4700
npm test                   # run the Node test suites
python3 -B scripts/qualification.py --check   # discover separate browser and scientific jobs
npm run check              # syntax-check every module
npm run fetch:models       # download registered model weights from their pinned revisions; verify SHA-256
npm run fetch:models -- --check   # verify the catalog offline, allow absent optional weights
npm run fetch:models -- --strict  # require the full local installation, no downloads
npm run test:models        # full model inference check (needs the weights)
npm run vendor:onnxruntime # re-vendor ONNX Runtime Web (checks npm integrity, writes a hash manifest)
npm run gen:hosts          # regenerate nginx/Netlify/Vercel/Cloudflare configs from policy.mjs
npm run check:hosts        # verify generated configs match policy.mjs
npm run import:ranges -- <folder>  # update the crawler IP block list from saved files
npm run verify:host -- <url>       # check headers and crawler blocking on a live site
```

The build-out and scaling plan is in [`docs/ROADMAP.md`](docs/ROADMAP.md), the audit and enterprise plan in [`docs/ENTERPRISE.md`](docs/ENTERPRISE.md), with product tracks in [`docs/TOOLS.md`](docs/TOOLS.md), [`docs/ONCOLOGY.md`](docs/ONCOLOGY.md) (cancer research and data analysis) and [`docs/ML.md`](docs/ML.md) (machine learning). Ports are listed in [`docs/PORTS.md`](docs/PORTS.md); they avoid every port reserved by the other local platforms, and a test enforces this.

- `/` opens the research preview. The privacy, terms and security pages are drafts pending operator review.
- `/app/` is the research workspace.

## Workspace workflows

| Start in the workspace | What you can do |
| --- | --- |
| **Evidence search → Paired screening → Journal club** | Save publications, exchange independent screening ballots, resolve disagreements, and carry included studies into appraisal. For comparable binary outcomes at the same follow-up, pool risk differences and export the estimate with study counts, citations, and reviewer rationale. |
| **Biomarker trials** | Search ClinicalTrials.gov by tumour type and alteration. Export a dated tumour-board research brief with links for eligibility review. |
| **Mutation landscape** and **Survival by alteration** | Inspect a gene-by-sample matrix from a MAF file. With transcript and single-residue annotations, plot distinct sample counts by protein position. Separately, join clinical follow-up to explicit patient-level alteration calls, plot Kaplan–Meier curves, and export an unadjusted comparison. An optional landmark compares survival from a specified month among patients followed beyond that cutoff. The screen reports exclusions and exports the analysis time origin. |
| **Net-benefit intervals** | Import held-out binary predictions and estimate net benefit at five thresholds with pointwise bootstrap intervals. |
| **Engineering → Device twin / Twin registry** | Fit a channel from paired reference and device measurements. Register a multichannel revision, replay a fresh bench session against its frozen limits, and inspect predicted signals, measurements, and residuals. |
| **Engineering → Multichannel replay** | Import compatible EDF, continuous EDF+, or JSON recordings. Compare two linear decoders, locate intervals outside tolerance, and export reproducible evidence. |
| **Engineering → Head-phantom replay** | Open the published replay kit’s `Walking.npz`, apply the frozen phantom model, and export a channel report. A second reviewer can open the same recording and check the report locally. |

To try an engineering workflow **without equipment**, open **Twin registry**, register the supplied synthetic calibration, and replay the example qualification session. Expand the failed channel to inspect its residuals. Export the qualification file and reopen it in a fresh browser profile. For the physical head-phantom workflow, use the separate replay kit. Its thresholds measure model error across experimental conditions. Qualification of an individual amplifier requires measurements from that device. [Neurotechnology delivery plan](docs/NEUROTECH-DELIVERY.md)

**Tumour mutational burden** accepts a normalized MAF of eligible somatic calls and a separate callable-territory table. It reports unique calls, duplicate rows, callable megabases, and mutations per megabase for each assayed sample. The export preserves the assay and filtering policy supplied by the researcher.

## What's inside

| Area | Capabilities |
|---|---|
| **Evidence** | One query across **Europe PMC, PubMed and ClinicalTrials.gov**. Results are de-duplicated (DOI → PMID → title) and can be filtered by year, open access and sort order. Abstracts load on demand. Results paginate. Saved searches report how many records are new since the last run. Export to BibTeX, RIS, CSV or JSON. |
| **Screening** | Keyboard-driven include/exclude/maybe decisions (I / E / M, reasons 1–8, J/K, U to undo). A live **PRISMA 2020** flow diagram can be exported as SVG or JSON, and decisions export as CSV. |
| **Gene dossier** | For any gene, live and sourced: target biology, disease associations and drugs (Open Targets), mutation frequency across 32 TCGA cancer types with exact CIs (cBioPortal), accepted clinical variant evidence (CIViC), affected cases per GDC project, recruiting cancer trials and recent literature. Export a Markdown brief or the JSON data. |
| **Datasets** | Live search of **OpenNeuro** and **DANDI**, showing versions, subject counts and sizes. A curated directory of 14 repositories and cohorts. |
| **Statistics** | Welch, Student and paired t-tests; Mann–Whitney U; one-way ANOVA; Kruskal–Wallis; χ²; Pearson and Spearman with CIs; Hedges' g; BH, Holm and Bonferroni corrections. |
| **Regression** | Multiple OLS with dummy-coded categorical predictors, CIs, R², F-test and a residual plot. |
| **Survival** | Kaplan–Meier with log-log CIs and medians; k-group log-rank test. |
| **Oncology** | Cox regression (Efron/Breslow, strata) with the proportional-hazards test; competing risks (cumulative incidence, Gray's test); RMST; waterfall, swimmer and spider plots with ORR/DCR exact CIs; Simon two-stage and BOIN designs; RECIST 1.1 calculator. Validated against R `survival`, `cmprsk`, `survRM2` and `clinfun`. |
| **Machine learning** | Penalised (elastic-net) logistic and Cox regression, decision trees, random forests, random survival forests and gradient boosting. Stratified cross-validation with leak-free preprocessing; AUC with DeLong CI, calibration plots, Harrell's C, IPCW Brier score; permutation importance; subgroup and leave-one-site-out validation; frozen models re-applied to new data; PCA and k-means subtype discovery. Iterative imputation inside cross-validation, class weights, nested hyperparameter tuning, smoothed calibration curves, decision curves, time-dependent AUC, bootstrap optimism correction, TreeSHAP explanations, and UMAP and t-SNE maps. Exports a model card and a TRIPOD+AI draft. Validated against R `glmnet`/`pROC`/`dcurves`, scikit-learn, scikit-survival and `shap`. |
| **Pretrained models** | A registry of open-licence models with pinned revisions and SHA-256 checks, running in the browser on self-hosted ONNX Runtime Web (WebAssembly). First model: biomedical entity recognition for case reports and abstracts (also from Evidence search). Weights are fetched with `npm run fetch:models` or chosen from the user's device. |
| **Signal** | Bluestein/radix-2 FFT, Welch PSD, zero-phase high-pass, low-pass and notch filters, spectrogram, band power, spectral entropy, aperiodic 1/f exponent and artifact flagging. Handles up to 5 M samples in a Web Worker. |
| **Meta-analysis** | Fixed and random effects (DL, Paule–Mandel, REML), Hartung–Knapp, prediction intervals, forest and funnel plots, Egger's test, leave-one-out, cumulative analysis, ratio back-transform, and effect-size converters (means → g; 2×2 → log OR, log RR or RD). |
| **Power** | Exact noncentral-t power (two-sample, paired, one-sample, unequal allocation), proportions, correlation, time-to-event (Schoenfeld), power curves and minimum detectable effect. |
| **Protocols** | RCT (SPIRIT-style), observational (STROBE-style), systematic review (PRISMA-P-style) and generic templates. Tracks completeness and versions. Linked analysis runs and included records travel with the protocol. Export to Markdown or print to PDF. |
| **Provenance** | Supported logged runs record the method version, timestamp, inputs and a **SHA-256 input fingerprint**, and can be exported as JSON. |
| **Workspace** | Multiple projects, IndexedDB storage (localStorage fallback), backup and restore, a command palette (⌘/Ctrl-K), light and dark themes, and an installable offline PWA. |

## OpenAI / ChatGPT restraint

The operator does not permit OpenAI agents to access the platform. The restriction is enforced in layers:

1. **Server 403s.** The server refuses GPTBot, ChatGPT-User, OAI-SearchBot, ChatGPT-Agent and other OpenAI agents. It matches by **user agent** and by **OpenAI's published IP ranges**, held in a bundled list (nothing contacts OpenAI to refresh it). It also refuses requests with a ChatGPT/OpenAI Referer.
2. **Opt-out signals.** `robots.txt`, `ai.txt`, `noai` meta tags and per-agent `X-Robots-Tag` headers.
3. **The app never contacts OpenAI.** A strict CSP `connect-src` allowlist of named research APIs (literature, trials, neuroscience datasets, and Open Targets, CIViC, GDC and cBioPortal for cancer genomics) plus a runtime fetch, beacon and WebSocket guard (`web/app/js/guard.mjs`) block any call to OpenAI. Scripts load only from the site itself. `script-src` adds `'wasm-unsafe-eval'` so the self-hosted model runtime can compile WebAssembly; `eval` stays blocked.
4. **No embedding.** `frame-ancestors 'none'` and a frame-buster stop the site being framed, for example inside ChatGPT.
5. **Terms of service.** The terms prohibit using platform content to train or evaluate AI models.

All of these come from one file: `web/app/js/policy.mjs`. The configs for nginx, Netlify, Vercel and Cloudflare are generated from it. See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for each layer and its honest limits: nothing can stop a person copy-pasting content, or traffic from unpublished IP addresses.

## Scaling

- **Browser.** The client is stateless and local-first, so heavy computation scales with each user's own device. Analysis, model training and model inference run in Web Workers.
- **Models.** Weights are static files (`web/models/<id>/`), served from the site or a CDN. Verified copies are cached in each browser, and the server streams large files instead of buffering them.
- **Server.** With sync disabled (the default), the server holds no shared state. Use `WORKERS=auto` for multi-core cluster mode. Docker, docker-compose and Kubernetes manifests (HPA and PodDisruptionBudget) are in `deploy/`.
- **Static.** Any static CDN can serve `web/` directly.

## Validation

No outside laboratory or device bench test has confirmed this work yet. [`docs/INDEPENDENT-VALIDATION.md`](docs/INDEPENDENT-VALIDATION.md) is the package to give to the people who could.

The numerical validation suites compare covered methods against reference values computed independently with established software. The reference scripts are in `tests/fixtures/`, and the results are in [`docs/VALIDATION.md`](docs/VALIDATION.md).

- **Statistics:** SciPy/NumPy.
- **Oncology:** R `survival`, `cmprsk`, `survRM2` and `clinfun`.
- **Machine learning:** R `glmnet`, `pROC` and `dcurves`; scikit-learn; scikit-survival; `shap`.
- **Pretrained models:** Hugging Face `tokenizers` and `transformers`; Python `onnxruntime`.

These tests show the arithmetic matches; they are not scientific or clinical validation. The pretrained model's accuracy has not been measured here, and its model card says so. Benchmark claims against other platforms require matched user studies, which have not been run.

## Accounts and project sync pilot

Run `npm run start:sync` and open **Account & sync** in the workspace. Create a server account, publish selected projects, and download copies on another browser. Version checks reject conflicting writes. Sessions, encrypted persistence, account export and deletion are implemented. Analysis runs, uploaded datasets and source API keys stay local. See [`docs/SYNC.md`](docs/SYNC.md) for setup, data boundaries, backup/recovery and limits.

Static hosting serves the local workspace. The optional persistent server supports recovery codes, OpenID Connect configuration, teams and manual publication. A file-based pilot uses one writer. PostgreSQL supports multiple instances and bounded replay workers. Managed infrastructure, production identity enrollment and off-site recovery still need independent operational verification.

## Status and next steps

**Available in this research branch**

  - Evidence, screening, datasets, statistics, the oncology suite, the gene dossier (cancer data connectors).
  - ML Stage 1: training, imputation, tuning, validation, explanations, model cards, TRIPOD+AI.
  - ML Stage 2: pretrained models in the browser.
  - Neurotechnology: device twin and registry, recording and phantom replay, BrainVision planning.
  - Research laboratories: public human EEG, sleep, connectivity and mouse benchmarks with protocols, results and local replay.

**Next research and release decisions**

  - Verify the full deployed browser workflow and qualify a serial-numbered device against independent bench measurements.
  - Add live alteration-cohort retrieval and expand the model registry.
  - Test the [optional account service](docs/SYNC.md) with a real institution and measure service isolation and recovery before considering externally funded compute.
  - Federated learning across hospitals (Stage 4).
  - A sourced research assistant using a non-OpenAI provider (Stage 5).

## Layout

```
web/              static site root (deploy this)
  index.html      landing page · privacy/terms/security/404
  app/            workspace (index.html, app.css, js/ modules, js/views/, js/views/lab/)
  lib/            scientific core: stats, meta, power, signal, oncology, csv, worker
                  ml*.mjs: training, evaluation, SHAP, UMAP, reports
                  models/: tokenizer, NER grouping, ONNX pipeline, inference worker
  models/         model registry (registry.json) and per-model files; weights via fetch:models
  vendor/         ONNX Runtime Web 1.30.0 (MIT) with SHA-256 manifest
server/           Node server (no packages needed; `pg` only for PostgreSQL accounts) + OpenAI bot policy + IP-range snapshot
deploy/           nginx, Cloudflare Worker, Vercel middleware, docker-compose, k8s
scripts/          config generator, IP-range refresher, syntax checker, model fetch/test, runtime vendoring
tests/            node:test suites; fixtures/ holds the R and Python reference scripts and values
docs/             ROADMAP, TOOLS, ONCOLOGY, ML, VALIDATION, DEPLOYMENT, PORTS
```

### Public mouse electrophysiology benchmark

Open **Research laboratories → View mouse benchmark** to inspect measured
forecast errors, export the aggregate models and run a synthetic replay.
[Data sources, reproduction and limitations](docs/MOUSE-FORECAST.md) cover
both CC0 releases and the unsuccessful cross-study transfer.

### Frozen validation and research workflows

The [third study evaluation](docs/FORECAST-HOLDOUT.md) compares both frozen
waveform models on held-out mice with overlap and duplicate checks. The
[research methods guide](docs/NEURO-EXPANSION.md) distinguishes this evidence
from the EEG, imaging and paired-learning tests on generated fixtures.

### Human EEG and cardiac validation

The [human EEG validation workbench](docs/VALIDATION-WORKBENCH.md) links
the paired motor and sleep replays, independent checks, cue schedule
controls, foundation model review and group map comparisons to their
laboratory views. It distinguishes measured pairs from possible ranges
and separates fixed-model uncertainty from retraining.

Open **Research laboratories → View human EEG evidence** to compare the
EMN-2 results, inspect cohort loss and download the aggregate report.
The [audit and reproduction guide](docs/EMN2-RESULTS.md) covers the source
experiment, 80 verified raw files, participant holdouts, paired cardiac tests
and the independent-lab evaluation command. No model reliably identified session
timing across the full set of comparisons. Separate-lab evaluation remains open.

### BrainVision study planner

Open **Research laboratories → Plan a BrainVision study** to compare ten
task pairs from OpenNeuro ds004148, save or export a study plan and inspect
an offline aggregate report. The [study guide](docs/BRAINVISION.md) covers
the 900-recording metadata audit, named review, signal verification and
participant-held-out testing. Human signal validation for this study is pending.

### PhysioNet human EEG benchmark

Open **Research laboratories → Open EEG benchmark** to inspect two baseline
runs per participant and independently reproduce the calculation in a local
browser worker. The original screen stopped at 25 pairs. An exploratory
follow-up retained 55 pairs and classified 33 of 44 held-out recordings
correctly. See [results, source attribution and limitations](docs/PHYSIONET-RESULTS.md).

### Motor imagery and cue history

Open **Research laboratories → Open motor imagery study** to inspect the
327-file analysis, compare five decoders and rerun the classification in a
browser worker. Cue history achieved 74.4% balanced accuracy compared with
57.1% for post-cue EEG. See [the results, limitations and read-only study API](docs/MOTOR-IMAGERY-RESULTS.md).

### Testing EEG across laboratories

Open **Research laboratories → Explore EEG transfer** for tests in Graz
and the Cho study with the original PhysioNet training people. The
[results and reproduction guide](docs/EEG-TRANSFER-RESULTS.md) includes
the signal gain amendment, training size analysis and eye-channel
projection. The directional cue limits interpretation of every score.

### Functional connectivity

Open **Research laboratories → Explore connectivity** for the
[four-center EEG and fMRI study](docs/CONNECTOME-RESULTS.md).
Inspect group maps in two atlases or reproduce the primary prediction
errors directly from the public Desikan ZIP. The EEG model failed to
improve on the training average. A separate local tool processes
preprocessed regional series with motion confounds and censoring.

### Sleep Cassette

Open **Research laboratories → Explore sleep validation** to inspect the
[five-fold results](docs/SLEEP-CASSETTE-RESULTS.md) or use the Sleep and
Circadian Neuroscience Lab.
[Inspect a verified public recording](docs/SLEEP-CASSETTE-PROTOCOL.md)
and its technician hypnogram in a local worker. Navigate by epoch,
stage or transition and examine calibrated EEG and EOG power. The viewer
requires the two original files. The synthetic exercise runs separately.

### Read-only study API

On the Node server, request `GET /api/v1/eeg` to discover the published
aggregate studies and their URLs. The catalog lists a checksum of each
response. The same SHA-256 is in the response's `X-Content-SHA256` header.
Some comparisons reuse the same sources. File counts are per study.
The browser uses the bundled summaries directly and needs no API key.
