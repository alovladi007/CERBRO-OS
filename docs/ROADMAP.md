# Cerebro OS research and release plan

Updated December 29, 2026 · Research integration branch

The release candidate is on [research/reproducible-platform](https://github.com/alovladi007/CERBRO-OS/tree/research/reproducible-platform). The repository default branch, `main` and this integration branch can point to different work. Always record the full commit and tree being reviewed. Approval for a production service, a clinical use, a software licence or an institutional data transfer does not follow from a successful test.

## One end-to-end study

1. Open **Overview → Plan a study**. Check the [protocol history](PROTOCOL-HISTORY.md) for earlier wording and request [independent sign-off](PROTOCOL-SIGNOFF.md) on the numbered text. Select a saved protocol, a public source and the question for this run. Use [participant grouping](ML-PARTICIPANTS.md) to keep repeated observations together when validating tabular models. The [study plan](STUDY-PLAN.md) records content and version digests, source limitations and the intended analysis. Some sources have no release number in the inventory. Their snapshot is identified separately.
2. For an arithmetic check, [reproduce an installed comparison](PUBLIC-COMPARISON.md) and save it in this project. For a complete confusion-matrix review, use **Sleep Telemetry**. Open the sleep error review, inspect stage errors, queue the result and export the evidence. In a separate profile, import and reproduce the comparison. Investigate mismatches. Record the first attempt, including failures.
3. Return to the plan. Link the saved run only if it actually addresses that question. The software checks the saved summary. The researcher attests to the relationship between the analysis, source and protocol. A later protocol change, missing result or edited summary needs attention.
4. Use the [project review bundle](PROJECT-BUNDLE.md) for evidence and methods, [signed assessment](BUNDLE-ASSESSMENT.md) for individual calculations, [paired review](INDEPENDENT-SCREENING.md) for independent screening decisions and [table replay](TABLE-REPLAY.md) for private tabular analyses. A local check mark conveys no external approval. Back up the workspace separately. Run histories and study queues are local and do not travel through manual team sync.
5. Measure time to first reproduction, completion and unresolved discrepancies using **Overview → Replay and recovery** and the [pilot measures](PILOT-MEASURES.md). Missing observations stay unknown. Automated checks cannot supply experience from five to ten independent researchers.

## Keep project records together

Use **Library** to [exchange citations](REFERENCE-EXCHANGE.md), [check a saved search](SEARCH-MONITOR.md) or [record an experiment](RESEARCH-NOTEBOOK.md). The notebook, earlier protocol text and search monitoring records stay local. Keep a [protected workspace backup](WORKSPACE-RESTORE.md). Restore checks retained histories across every project before replacing the active workspace. A citation imported into the project can be included in manual publication. A search refresh sends the chosen query to the selected provider when requested.

## What can be reviewed today

| Workstream | Available evidence | Next acceptance decision |
| --- | --- | --- |
| Release engineering | [Test discovery](CI-QUALIFICATION.md), [optional private replay](PRIVATE-QUALIFICATION.md), [offline shell integrity](SHELL-INTEGRITY.md), [static rollback](STATIC-ROLLBACK.md), desktop and phone navigation, and project-subpath browser tests | Repeat on the approved frozen candidate and selected host. Obtain owner review before a release tag or merge. |
| Research custody | [Source and cache audit](EVIDENCE-AUDIT.md), [encrypted run recovery](EEG-RUN-RESTORE.md), [matched checkpoint rehearsal](EEG-RESTART-REHEARSAL.md), authenticated per-file counters and [derivative holds](CORPUS-LIFECYCLE.md) and [exact-version restore](CUSTODY-RESTORE.md) | Have another operator restore a complete run in an independent environment and reconcile hashes. Keep exceptions recorded. |
| Human EEG | [Both 100-fit encoder evaluations](EEG-ENCODER-RESULTS.md#reconciliation), [four reference files reproduced](EEG-ENCODER-RESULTS.md#reference-file-replay), [development rebuild](EEG-DEVELOPMENT-REBUILD.md), [full native-rate audit](EEG-RELIABILITY.md), [neural correction study](MASKED-RESIDUAL-RESULTS.md) | A separate instrument and prospective cohort with known training exposure are needed before any transfer claim. |
| Team service | [Fixed team publications](TEAM-PUBLICATIONS.md) retain a separate decision on each reviewed revision. [Optional PostgreSQL persistence](SYNC.md), roles, [publication-specific discussion](SYNC.md#team-discussion), recovery codes, OIDC support, version conflicts, account lifecycle, [bounded worker queue](TEAM-REPLAYS.md), [restricted-login rehearsal](TEAM-REPLAY-DRILL.md) and reviewer decisions | Qualify a real institutional identity provider and managed database, including backup and deletion behavior, on an approved pilot. |
| Operations | [Database recovery comparison](POSTGRES-RECOVERY-INVENTORY.md), local interruption, [identity restoration](OIDC-RECOVERY.md), lease expiry and cancellation tests. [Offline AWS evidence checks](AWS-ISOLATION-EVIDENCE.md) distinguish templates from measurements. | Demonstrate account separation, denied access, independent backups, recovery and budgets in authorized accounts. A GPU plan is not an executed GPU job. |
| Public service | The homepage links to real analyses. The preview has no billing or active disclosure mailbox. Policy pages are marked as drafts. | Owner and counsel must confirm the operator, software licence, policies, retention, contacts, disclosure process, jurisdiction and any commercial terms. Test reporting and support before onboarding. |

## Evidence across twelve laboratories

Use **Research laboratories → Study inventory** for source credits and scopes. One source can support several experiments. A recording, an epoch, a channel value, a participant and a site are different units. Shared participants and repeated measurements preclude adding study counts to estimate a population.

| Laboratory | Current result or local workflow | Evidence still needed |
| --- | --- | --- |
| Signal reliability | [All 1,526 EEGMMIDB recordings](EEG-RELIABILITY.md) across 109 people. Two readers agreed on 1,780,056,064 calibrated measurements. The original rule missed 60 of 109 constructed swaps on each initial run. The [amended rule](EEG-ROUTING-NATIVE-RESULTS.md) recovered 106 on both additional runs. | Repeat under measured timing and wiring faults with a separate physical device. |
| Brain foundation models | [Masked-sensor controls](MASKED-RESIDUAL-RESULTS.md) compare 60 small neural fits with ridge. The primary interval includes zero. The earlier task encoder lost its advantage on outside datasets. | Identify pretraining overlap for each proposed checkpoint. Preserve the simple baselines and reserve new data before scaling. |
| Brain–computer interfaces | [Optical gaze audit](GAZE-EEG-AUDIT.md) checks for a visual cue effect on direction decoding. [Personal and donor calibration](IMAGERY-CALIBRATION-RESULTS.md), [calibration budgets](GRAZ-B-RESULTS.md) across five sessions, [cue history](HISTORY-TRANSFER-RESULTS.md) and [run transfer](RUN-TRANSFER-RESULTS.md) | Acquire independent devices and direct gaze measures. A cue label alone cannot establish intended movement. |
| Sleep and circadian rhythms | [Fixed review budget](SLEEP-REVIEW-BUDGET-RESULTS.md), [external-night evaluation](SLEEP-TELEMETRY-PLAN.md), [transition errors](SLEEP-TRANSITIONS-RESULTS.md) and [stage matching](SLEEP-STAGE-MIX-RESULTS.md) on 44 nights from 22 participants, separate from 153 training nights | Check new sites and scoring teams. Preserve participants across nights and gaps between excluded epochs. |
| Multimodal research | [Controlled motion](EPI-MOTION-RECOVERY-RESULTS.md) reduced error for all 24 digital perturbations of one phantom image. [Network diffusion](CIRCUIT-DIFFUSION-RESULTS.md) compares two group graphs at five model times with an independent numerical check. [Registration audit](EPI-REGISTRATION.md) checks a frozen T1-to-mean-EPI transform against held-out landmarks and both image grids. [Private MRI review](MRI-QUALITY-REVIEW.md) links two local reports to a study plan. [Repeat scans](SESSION-REVIEW.md) compares sessions within site and scanner. [Phantom stability](EPI-STABILITY-RESULTS.md) checks the effect of interpolation on temporal noise. [CAMRI](CAMRI-VALIDATION.md) checks a complete nonhuman imaging release twice with a damaged header control. Its warnings and schema mismatch remain visible. [Held-center differences](CONNECTOME-CONTRASTS-RESULTS.md) in 72 people across 121 sessions and four centers. The primary interval includes zero. [Water phantom processing](EPI-WATER-PHANTOM-RESULTS.md) tests slice order. | Independently validate raw image processing, structural registration and pairing at a new center. |
| Brain digital twin | [Session forecasts](STATE-REPLAY-RESULTS.md) and [device qualification](DEVICE-QUALIFICATION.md) are separate tools. [Phantom transfer](PHANTOM-SHIFT-RESULTS.md) exposes offset failure. | Repeat out-of-time neural predictions and qualify a serial-numbered acquisition chain on measured controls. |
| Epilepsy | [CHB-MIT replay](CHB-SIGNAL-RESULTS.md) matched 4 of 17 events in held-out files. [Sampling analysis](CHB-ENRICHMENT-RESULTS.md) quantifies the enrichment. The [monitoring extension](CHB-EXTENSION-STATUS.md) has verified 213 of 473 recordings. All three endpoints remain withheld. | Assess representative monitoring time and independent annotation. A selected subset cannot support a clinical alarm claim. |
| Neurocritical care | [Cork EEG](CORK-CONTINUITY-RESULTS.md) covers 169 hours from 53 infants. The primary comparison includes 157 hours from 52 infants, with 16 in both groups. [Continuity review](CONTINUITY-REVIEW.md) accepts authorized local windows and separates missing signals from measured low amplitude. | Independent annotations at several sites, with denominators for signal loss and disagreement. |
| Pediatric neuroscience | [Neonatal agreement](NEONATAL-AGREEMENT-RESULTS.md) compares 1,208,475 expert ratings across 79 recordings. The [interval study](NEONATAL-INTERVAL-RESULTS.md) matches time-ordered trios without reusing marks. [Age coverage](PEDIATRIC-COVERAGE.md) distinguishes metadata from measured waveforms. [Local signal quality](PEDIATRIC-SIGNAL-QUALITY.md) tracks recording losses by age band, family and visit. | Confirm permitted use, age bands, family linkage and uncertainty in an independently reviewed cohort. |
| Neurodegeneration | [Dallas](DALLAS-FORECAST-RESULTS.md) compares ten forecasts of later recall and hippocampal volume with explicit missing-visit bounds. The [common-group sensitivity](DALLAS-COMPLETE-CASE-RESULTS.md) scores both outcomes in the same 67 people. [Paired follow-up](PAIRED-FOLLOWUP.md) estimates the effect of missing outcomes on local forecasts. [Longitudinal review](LONGITUDINAL-REVIEW.md) aligns repeated observations and checks forward prediction. Voice features provide a research benchmark. | Linked cognitive and imaging follow-up with dropout analysis in a separate cohort. |
| Stroke and vascular research | [Independent readers](ANEURYSM-READER-RESULTS.md) agreed on 198 eligibility decisions and all 151 usable foregrounds. [The Lausanne mask study](ANEURYSM-EXTENSIONS-RESULTS.md) tests a simulated shift with 150 of 198 masks. [Vascular review](VASCULAR-REVIEW.md) checks local mask alignment, timing, scanner and outcome records. | External lesion readers, later-time holdout, independent segmentation and calibration by site. |
| Neuro-oncology | [IvyGAP](IVYGAP-AGREEMENT-RESULTS.md) compares paired regional measurements. The whole-tumor analysis failed its consistency check. [Oncology review](ONCOLOGY-REVIEW.md) checks linked masks, molecular measurements and follow-up records. | Independent patient matching, censoring and segmentation review on an approved cohort. |

The optical gaze, T1-to-mean-EPI and pediatric signal quality audits have passed generated controls only. Their checks are available for approved local inputs. They have no independently measured participant results.

## Data intake and operating boundaries

The first OpenNeuro candidate remains on hold. [BrainVision metadata](BRAINVISION.md) for ds004148 cannot establish complete recording availability. Task order itself predicts labels in the retained subset. A full validator run requires the authorized payload and an adjudication of discrepancies. Keep these steps separate from operating a digital phantom or analyzing an explicitly permitted research release. [Dataset discovery](RESEARCH-ECOSYSTEM.md) confers no access to restricted BDSP data.

Keep raw inputs, derived features, checkpoints and predictions out of public Git, static assets and project JSON. Permit a reviewed aggregate only when it follows the source terms. Keep CERBRO Research and CERBRO Technologies separate. Record the authorized purpose, retention, operator, upstream snapshot and permitted outputs. Recheck downstream holds before any transfer.

## How to qualify a build

Run a clean checkout with the CI dependency pins. Record host, interpreter versions, actual skips and exit status. The test runner discovers routine suites without reading participant data. Input-dependent checks must be run separately by an authorized operator.

```sh
npm ci --ignore-scripts
npm run check:hosts
npm run check
npm test
python -B scripts/qualification.py --check
```

Use the [environment-specific commands](CI-QUALIFICATION.md) for scientific, encoder and browser runs. Exercise real offline assets at both the root and the project prefix. Verify the prior shell still works while a new one waits and that a cold reload and rollback preserve workspace state. Test PostgreSQL on a disposable local instance. Rehearse restore into an isolated destination. Never present local results as tests of a production deployment.

The [ports register](PORTS.md) assigns 4700 to the local server, 4701 to development and 4702 to the optional edge. The [host policy](../web/app/js/policy.mjs) is the source for the generated hosting rules. Regenerate after changing it or the static dependency graph. Preserve the existing crawler restrictions and do not introduce OpenAI endpoints, SDKs or embeds.

## Later engineering decisions

Preserve the roadmap for additional source connectors, richer statistical models and governed institutional deployment. The [tools plan](TOOLS.md), [oncology plan](ONCOLOGY.md), [model plan](ML.md) and [enterprise plan](ENTERPRISE.md) detail longer-term work. Prioritize workflows with independent evidence that they save researchers time. Validate pricing with real partners before offering a paid service.

Changes belong on a review branch. Review the exact tested candidate in a draft pull request. Merge to `main` only with explicit owner approval. A tag, commercial release, external data transfer and cloud spending are separate decisions.
