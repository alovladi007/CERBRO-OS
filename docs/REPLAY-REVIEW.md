# Cerebro OS platform review · December 30, 2026

[Draft pull request 28](https://github.com/alovladi007/CERBRO-OS/pull/28) targets [the December 29 main revision](https://github.com/alovladi007/CERBRO-OS/commit/e45958603b046f5073c76d7c48775670a878ae93). The repository default branch points to older work. The draft preserves the existing research integration, public studies and saved comparison identities. It does not authorize production service, clinical use or a transfer of research data.

## What the new checks establish

| Open in the workspace | Evidence | Limit |
| --- | --- | --- |
| [Study inventory → Review a restored cache](EEG-REPLAY-DEC30.md) | The full cache had 327 verified imagery files and 18 Graz files. The historical transfer report matched byte for byte and a separate solver agreed on 28,418 decisions. After a restart, all 21 tensors agreed on one pre-cue encoder fit. | Same cohorts and one host. The transfer check covers the historical classifiers. External encoder validation remains separate. |
| [Study inventory → Rebuilt EEG model](EEG-COHORT-AUDIT.md) | After-cue confusion matrices imply at least 5 different predictions on PhysioNet, 17 on Graz and 58 on Cho between the December 23 and 24 runs. Correct answers on Cho rose by only two overall. | Trial matching is assumed. The public counts cannot recover individual decisions. A [two-pass scorer](EEG-COHORT-SESSION.md) can test a new run with authorized inputs. |
| [Research laboratories → Open motor imagery](IMAGERY-PILOT-RESULTS.md) | Two reads of a saved 24-recording pilot reproduced 58.89% balanced accuracy after the cue. Pre-cue EEG scored 62.22% and cue history with trial order scored 72.22%. | Only two of the eight participants were held out. All recordings overlap the larger study. |
| [Research laboratories → Compare sleep studies](SLEEP-TRANSFER-MIX-RESULTS.md) | Across retained epochs, adding eye movements improved agreement by 2.10 points in Cassette and 1.62 in Telemetry. Applying Cassette stage proportions to Telemetry recalls gives −7.27 points. | The last number is a sensitivity calculation. Neither new recordings nor a third site were observed. |
| [Engineering → Phantom transfer](PHANTOM-STEPS-RESULTS.md) | All eight primary step edges matched exactly, with 816 extra detections. Unchanged channels alone explain 618 of those extras. | The alterations were digital. This rule cannot qualify a physical acquisition chain. |
| [Settings & policy → Check offline files](SHELL-INTEGRITY.md#check-an-installed-copy-before-disconnecting) | A read-only check distinguishes missing, rejected and unreadable responses in the current browser installation. | Project backups, live services and model availability require separate checks. |

The [public comparison tool](PUBLIC-COMPARISON.md) now offers 108 conditions in 25 groups. The eight additions concern the two Sleep-EDF studies. The imagery pilot and phantom replay each have their own report. Neither contributes to the 108-condition count.

## Remaining work by laboratory

The [research plan](ROADMAP.md#evidence-across-twelve-laboratories) links each original report and describes the existing controls. Reviewed results below include prior work. A repeated analysis of an existing recording does not count as new enrollment.

| Laboratory | Next evidence needed |
| --- | --- |
| Signal reliability | Compare the routing rule against measured cable and clock faults on a second instrument. |
| Brain foundation models | Reconcile exposure to pretraining data and retain the ridge comparison before scaling. The earlier masked-sensor experiment did not establish an advantage. |
| Brain–computer interfaces | Test a prospectively held-out instrument and participants with direct gaze measurements and cue-history controls. |
| Sleep and circadian rhythms | Use independent scorers and sites. Keep repeated nights grouped by participant and preserve excluded intervals. |
| Multimodal research | Resolve the [BrainVision metadata discrepancies](BRAINVISION.md), then verify raw images, registration and pairing independently. The complete mouse snapshot does not clear the human data hold. |
| Brain digital twin | Check out-of-time forecasts separately from instrument performance. Test the serial-numbered acquisition chain with measured inputs. |
| Epilepsy | The [CHB-MIT recovery planner](CHB-RESUME.md) accounts for 213 of 473 recordings. Verify the remaining four positive and 256 negative recordings against authorized original positions. All three extension estimates remain withheld. |
| Neurocritical care | Obtain independent, multi-site annotations and report signal loss alongside each agreement denominator. |
| Pediatric neuroscience | Verify permitted age and family groupings and compare the current disagreement sampling rule with independent readers. |
| Neurodegeneration | Repeat the longitudinal forecasts in a linked imaging and cognitive cohort with explicit dropout accounting. |
| Stroke and vascular research | Compare mask and outcome assessments with independent readers at a new site and a later time. |
| Neuro-oncology | Preserve the original [whole-tumor consistency hold](IVYGAP-CONSISTENCY-RESULTS.md). Independently confirm linkage, follow-up, censoring and segmentation. |

## Platform and operations

- **Evidence, analysis and review.** The existing workspace connects discovery, screening, study plans, tabular analyses and reviewer exports. Live search-provider access can change independently of a local build. The [review observation procedure](RESEARCH-OBSERVATION.md) still needs independent participants. Browser profiles used for tests cannot supply usability outcomes.
- **Data custody.** The [input count](EEG-INPUT-COUNTS.md) remains 5,439,499,424 EEG channel values across four datasets after removing overlap. Replaying an existing pilot does not increase that count. The draft contains aggregate reports only. Keep recordings, features, fitted weights, predictions, review journals and keys outside the published build.
- **Recovery and identity.** The [encrypted file comparison](FILE-RECOVERY-INVENTORY.md) detected nine row differences when a stale backup was compared with a later recovery point. The current restore matched. [PostgreSQL](POSTGRES-RECOVERY-INVENTORY.md) has its own format. Local identities and disposable databases cannot demonstrate institutional sign-in, off-site retention, disaster recovery or deletion compliance.
- **Infrastructure.** [AWS segregation](AWS-ISOLATION-EVIDENCE.md) and [GPU cost](GPU-TRIAL-BUDGET.md) checks need independently observed deployments and authorized accounts. No infrastructure or paid training job was provisioned.
- **Release.** Verify the exact candidate, merge checkout and selected host. Keep [hosted job evidence](HOSTED-CI-AUDIT.md), [restricted-input checks](PRIVATE-QUALIFICATION.md) and [rollback](STATIC-ROLLBACK.md) separate. Public support, policy, licensing and deployment decisions remain with the operator.

## Verification record

Each row identifies the version or scope actually examined. Counts from overlapping runs should be read separately.

| Checkpoint | What was observed |
| --- | --- |
| [Recovery with a replacement cluster](https://github.com/alovladi007/CERBRO-OS/commit/2da589f870a94b4ce70061350936e4bd93e3ca0f) | Eleven local checks passed, including a disposable PostgreSQL 17 restore after removal of the source cluster. The read-only comparison matched all eight groups at the approved point and detected a later deletion. |
| [Local cache review](https://github.com/alovladi007/CERBRO-OS/commit/0c1835d33a409cbce8641f8199faafbb7230e588) | Chromium reviewed both real aggregate inventories at 1,440 and 390 pixels. The installation and offline checks covered 418 shell files at root and prefix. |
| [Complete routine browser run](https://github.com/alovladi007/CERBRO-OS/commit/fa882ae62618118ec722c08da476307227612fee) | The Chromium ledger and its independent audit credited 79 of 79 routine scripts in 79 attempts. The corresponding Node run passed 1,094 tests. Python and encoder groups passed 1,206 checks with 27 input-dependent skips. Later commits require a new run. |
| [Main before this draft](https://github.com/alovladi007/CERBRO-OS/commit/e45958603b046f5073c76d7c48775670a878ae93) | The baseline Node run passed 1,041 tests and skipped 15 optional cases. The routine Python and encoder runs passed 1,146 checks and skipped 27 requiring local inputs. Earlier [integration checks](RESEARCH-INTEGRATION-CHECKS.md) belong to their own revisions. |
| [Archived pilot and signed steps](https://github.com/alovladi007/CERBRO-OS/commit/4900146abf5f8649a341526683c98fef85df5c13) | Two separate processes per study reproduced the same aggregate bytes. The original phantom transfer report also matched. These checks used the saved recordings. Reproduction steps and hashes are in the study reports above. |
| [Offline comparison and model review](https://github.com/alovladi007/CERBRO-OS/commit/4c5396801a6d1a4ed429e5153c13a877bbab9b3f) | Chromium exercised the imagery, sleep, rebuilt EEG and phantom views. The comparison test visited all 108 conditions at 1,440 and 390 pixels, checked two generated reviewer signatures, reproduced a result in another profile and detected disagreement. Strict file verification passed with the installed biomedical model. All three reference texts passed. An offline restart reproduced the entity count and damaged weights were rejected. |
| [Settings and offline installation](https://github.com/alovladi007/CERBRO-OS/commit/c2493f3253e496a55a483cffb7ad8f53918428c4) | The generated hosting files matched. All 14 targeted shell and integrity tests passed, including historical rollback. Chromium checked the installed files at the root and project prefix, including two simultaneous faults and a profile without a worker. The app inventory contained 416 URL entries and 4,227,068 decoded bytes. |

The serial Node run on [4c53968](https://github.com/alovladi007/CERBRO-OS/commit/4c5396801a6d1a4ed429e5153c13a877bbab9b3f) passed 1,085 tests with no skips, including the disposable PostgreSQL, historical static installation and real Walking checks. The later [host verification](DEPLOYMENT.md#checking-a-live-deployment) rehearsal passed 41 local checks on Node 24.24.0. All 416 served app URLs matched their pinned sizes and hashes. Health, readiness, inventory and both EEG transfer endpoints returned successful JSON responses.

The offline model check initially timed out on [the earlier build](https://github.com/alovladi007/CERBRO-OS/commit/b471d72396e63c384ea50da3fae0477012bb02e3). The stored digest for the rebuilt EEG view no longer matched the file. Regenerating the shell after the route preloads restored installation. The new build diagnostic reports which expected public URLs differ without printing unknown manifest entries.

For a repeatable review, record the exact source IDs and use the [test inventory](CI-QUALIFICATION.md), [browser history](BROWSER-QUALIFICATION.md) and [Node checks](NODE-QUALIFICATION.md). Recheck the pull request after every new commit. A queued job supplies no pass or failure result. The local checks above do not replace the full candidate run.
