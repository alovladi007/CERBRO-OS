# Cerebro OS — Audit and Enterprise Build Plan

_Reviewed 2026-12-04 against `main` at commit `173f9f8`. Companion to `docs/ROADMAP.md`; the published version of this report is a private Claude artifact owned by the repository owner._

**Verdict.** The scientific core is strong and unusually well validated. The product around it is a single-user browser app with a one-process sync pilot. Turning it into an enterprise platform needs a stabilisation sprint, a real backend and identity layer, and a compliance programme, in that order.

**Recommendation.** Fix the eight high-severity findings and decide licensing in the next six weeks. Then build the multi-tenant platform (Postgres, OIDC/SAML, organisations, audit log, job service) over months 2–8, with SOC 2 running in parallel from month 4.

| Fact | Value |
|---|---|
| Workspace screens | 22 |
| JavaScript (excluding vendored code) | about 11,000 lines |
| Tests | 155, all passing (Node 22, about 26 s) |
| npm dependencies | 0 |

## 1. Maturity today and the 12-month target

Scale 0–5 (5 = ready for regulated enterprise customers). These scores are this audit's judgement, not a certification.

| Area | Today | Target |
|---|---|---|
| Scientific validity | 4 | 5 |
| Client architecture | 2 | 4 |
| Application security | 3 | 5 |
| Data layer and sync | 1 | 4 |
| Multi-tenancy and identity | 0.5 | 4 |
| Testing and CI | 2.5 | 4.5 |
| Operations and observability | 1 | 4 |
| Compliance programme | 0.5 | 4 |
| Accessibility | 2 | 4 |
| Docs and claims | 3 | 4.5 |

## 2. What is already strong

- **Verified science.**
  - Each engine is checked against reference software to between 1e-7 and 1e-15:
    - statistics, oncology and ML;
    - decision curves, SHAP, imputation and t-SNE;
    - NER grouping.
  - The reference software is R, SciPy, scikit-learn, scikit-survival and Hugging Face.
  - Reference scripts in `tests/fixtures/` regenerate most values.
  - The engines are pure ES modules, portable between browser, worker and server.
- **Careful security choices.**
  - Strict CSP with no inline script. The egress allowlist is enforced twice: by CSP and by a runtime fetch guard.
  - The sync pilot uses scrypt, 256-bit hashed sessions and `__Host-` SameSite=Strict cookies. It checks CSRF, Origin and Fetch-Metadata, and allows no cross-user access (verified). Data is encrypted at rest with AES-256-GCM, and writes are atomic.
  - Path traversal and symlink escape are blocked. Model files are verified by SHA-256.
- **Product discipline.**
  - Local-first design.
  - Honest positioning: research use only, no certification claims, roadmap items labelled.
  - Clear plans in `docs/`.
  - A hardened k8s manifest: non-root user, read-only root filesystem, dropped capabilities, probes, HPA and PDB.

## 3. Findings to fix first

Sources:
- an independent security audit;
- an architecture, testing and operations audit;
- a review of product, compliance and docs.

Both audits were read-only, with live tests against a local server on port 4701. **(verified)** means the finding was reproduced or confirmed in the code.

### High

1. **A validation failure wipes the local workspace (verified).**
   - If one stored record fails validation on load, the app replaces the whole workspace with an empty one and saves over it (`web/app/js/store.mjs:71–72`).
   - *Fix:* never save over data that failed to load. Quarantine it, tell the user and offer an export. Add numbered migrations.
2. **The client IP can be forged behind a proxy (verified).**
   - With `TRUST_PROXY=1`, which is the k8s default, the server trusts `CF-Connecting-IP` or the leftmost `X-Forwarded-For` entry (`server/server.mjs:237–245`, `deploy/k8s.yaml:46`).
   - This bypasses the sign-in rate limits and the OpenAI IP block.
   - *Fix:* use the rightmost untrusted hop with a trusted-proxy list. Honour Cloudflare's header only when Cloudflare is configured.
3. **One account can fill the shared sync store (verified).**
   - All users share one 64 MiB encrypted file, rewritten on every change (`server/sync-store.mjs:205–207`, `sync-api.mjs:142`).
   - One account uploading about 64 MB made every user's writes fail. Write latency rose from 37 ms to 630 ms on the main thread.
   - *Fix:* add per-user and total quotas now, and replace the store with Postgres in Phase B.
4. **Provenance claims are broader than the code (verified).**
   - The site says every run is logged with a SHA-256 fingerprint (`web/index.html:175,289`).
   - Eight newer tools never call `logRun`, including `tmb`, `alteration-survival`, `research-tools`, `device-twin`, `recording-replay`, `phantom-replay`, `twin-registry` and `lab/cohort`.
   - `METHOD_VERSION` is still `cerebro-1.0` (`science.mjs:12`), although engine defaults have changed.
   - *Fix:* log runs from every tool and version each engine. Correct the copy until both are done, as the honesty rule in `CLAUDE.md` requires.
5. **Ownership and licence are undefined (verified).**
   - The repository is public with no `LICENSE` file.
   - The GitHub default branch is a working branch, not `main`.
   - *Fix:* decide between proprietary and open-core, then make the repo private or add a licence. Set and protect `main`, and add contributor IP terms.
6. **Sync data has no backup and no key separation.**
   - The launcher writes the key next to the encrypted data (`scripts/start-sync.mjs:15–19`), and backups are still on the roadmap.
   - A stale writer lock after a crash blocks restarts.
   - *Fix:* hold the key in a secret manager, take scheduled and tested encrypted backups, and detect stale locks.
7. **Most of the UI is untested in CI (verified).**
   - No Node test imports any view.
   - Of three browser test scripts, CI runs one, and only for one branch.
   - *Fix:* run all Playwright tests on every PR, with a smoke test per route and an accessibility scan.
8. **No observability.**
   - There are access logs only: no request IDs, metrics, tracing or error reporting, and the health checks are static.
   - *Fix:* add request IDs, `/metrics`, OpenTelemetry, client and server error reporting, and a readiness check that tests storage.

### Medium

| Finding | Evidence | Fix |
|---|---|---|
| Sign-in can stall for everyone: two concurrent password checks return 503 to all users | `sync-api.mjs:88` | Queue with a timeout and per-username backoff; fix the IP derivation first |
| HTML injection from imported backups or synced data (verified). CSP blocks scripts, but links and forms can be injected | `settings.mjs:14`, `screening.mjs:49,70`, `main.mjs:42`, `genes.mjs:47` | Escape these sinks; validate ids and decisions on import and sync; add a `safeHref()` helper |
| A worker crash leaves analyses waiting forever (verified). Heavy O(n²) work runs on the main thread, including uncapped Cox concordance | `ui.mjs:116`, `oncology.mjs:130` | Reject pending calls on a crash; move heavy engines to the worker with row caps and cancellation |
| The local store is one blob: deep-cloned on every save, no cross-tab locking, a single hard-coded migration | `store.mjs` | Per-project and per-run records, numbered migrations, Web Locks |
| The newest engines lack reference validation (TMB, landmark survival, risk-difference pooling, net-benefit bootstrap, device-twin fitting), and the statistics fixtures have no generating script | `tests/research-tools.test.mjs`, `docs/VALIDATION.md` | Add R/Python reference scripts per engine (e.g. R `metafor`, `survival`, `dcurves`) |
| Two code styles: newer views are minified onto lines of up to 1,000 characters. There is no linter or formatter, and two fetch helpers are duplicated with different retry rules | `views/lab/ml.mjs`, `views/settings.mjs`, `sources.mjs:8` vs `cancer-sources.mjs:8` | Prettier and ESLint (dev only), a maximum line length, shared helpers |
| Versions disagree: package 1.0.0, service worker 1.19.0, image 1.0.0, method version 1.0. There are no tags, changelog or image pipeline, and actions and images are not pinned | `package.json`, `web/sw.js`, workflows, `Dockerfile` | One version source; a release workflow with SBOM, scan and signing; pin by SHA and digest |
| Accessibility bugs: the skip link navigates away; sidebar group headings repeat; focus does not move on route change; the palette lacks combobox semantics; input borders reach only 1.5:1 contrast (verified) | `app/index.html:22`, `main.mjs`, `tokens.css` | Fix each; target WCAG 2.2 AA and publish a VPAT |
| Launch placeholders: legal entity and contacts are unfilled, `security.txt` uses an example domain, and the FAQ says engines are checked "against SciPy and NumPy" | `web/*.html`, `.well-known/security.txt` | Complete with counsel; align the FAQ with `docs/VALIDATION.md` |

### Low

- `javascript:` URLs rely on CSP alone.
- Prototype-named keys break two views.
- Sync has no password change and no idle timeout.
- The NCBI key is exported in backups.
- HSTS `preload` is on by default.
- There is no k8s NetworkPolicy and no connection cap.

## 4. Target architecture: keep the engines, add a platform around them

| Tier | Keep | Add |
|---|---|---|
| Clients | Workspace PWA (refactored into components); engines package in Web Workers | Admin console; self-hosted edition (Helm) |
| Edge | CDN with content-hashed assets; generated security headers; bot policy with correct client-IP derivation | WAF and rate limits shared across replicas |
| Services | — | Identity (OIDC, SAML SSO, SCIM, MFA); Core API (organisations, teams, RBAC, projects, sync v2, comments, sign-off); append-only audit service; compute service (job queue; Python/R/GPU workers; nf-core); optional connector gateway; sourced assistant (non-OpenAI, ML Stage 5) |
| Data | — | Postgres with row-level security and point-in-time recovery; versioned, KMS-encrypted object storage; Redis; per-tenant and customer-managed keys |
| Platform | Hardened Kubernetes manifests (to become a Helm chart) | Terraform for dev, staging and prod in EU and US regions; OpenTelemetry, metrics, logs, traces, error tracking, SLOs; CI with e2e and accessibility tests, SBOM, scanning, signed images |

New services take ports in the 4700 block (`docs/ROADMAP.md` §5) and are recorded in `docs/PORTS.md` and `tests/ports.test.mjs`.

### Key technical decisions

| Decision | Recommendation | Why |
|---|---|---|
| Frontend | Keep buildless ES modules for engines. Add JSDoc type checking (`tsc --checkJs`), a linter and formatter, and a small component layer (Lit or Preact) for views. Add a bundler only for content-hashed assets | Keeps validated engines auditable; fixes coupling and injection risk in 120+ `innerHTML` templates |
| Backend | TypeScript on Node (Fastify) for the API; Python and R containers for compute | Shares schemas and engines with the client; scientific libraries live in Python and R |
| Database | Managed Postgres with row-level security, migrations in CI, point-in-time recovery | Tenant isolation is enforced in the database, not only in code |
| Identity | Managed provider supporting OIDC, SAML and SCIM (Keycloak for self-hosted) | Hospitals and pharma require SSO and provisioning |
| Sync | Sync v2: per-record changes with revisions. Keep the pilot's 409 conflict and CSRF semantics as the contract. Offer optional end-to-end encrypted projects | Whole-project uploads do not scale to teams |
| Tenancy | Pooled multi-tenant for academic plans; dedicated deployments with customer-managed keys for enterprise; self-hosted Helm edition | Matches how universities, hospitals and pharma each buy |
| Compute | Job queue with containerised R/Python workers, a GPU pool and per-tenant quotas; results go to the provenance log | Unlocks ML Stage 3, nf-core pipelines and large cohorts |

## 5. Build plan: four phases over about 12 months

Months count from the start of funded work. Compliance runs alongside the build, because SOC 2 Type II needs an observation period of several months.

### Phase A — Stabilise (weeks 0–6, 2 engineers)

- Fix all eight high-severity findings and the medium security items.
- Decide the licence and ownership. Make `main` the default branch and protect it with required reviews and checks.
- CI:
  - all Playwright tests on every PR;
  - a smoke test per route;
  - an accessibility scan;
  - coverage;
  - lint and format;
  - actions pinned by SHA.
- Release process: one version source, tags, a changelog, and an image build with SBOM and vulnerability scan.
- Honest provenance: every tool logs runs, each engine has its own method version, and the landing-page copy matches.
- Reference scripts for the statistics engine and the newest engines.
- **Exit:** zero open high findings; every route covered by an end-to-end test; release v1.1 tagged and deployed to a staging domain.

### Phase B — Platform foundation (months 2–4, 5–6 people)

- Monorepo: `apps/web`, `packages/engines`, `packages/schemas`, `services/api`, `services/worker`, `infra/`.
- Core API on Postgres with organisations, teams, roles and an audit log. Sync v2 migrated from the pilot.
- OIDC sign-in with MFA; sessions in Redis; shared rate limits.
- Terraform for dev, staging and prod; backups with a tested restore; SLOs and alerting.
- Start the security programme: policies, access reviews and a vendor inventory.
- **Exit:** a pilot organisation of about ten users sharing projects; restore drill passed; policies adopted.

### Phase C — Enterprise features (months 4–8, 8–10 people)

- SAML SSO and SCIM; an admin console; data residency in the EU and US; customer-managed keys.
- Team research: shared projects, dual-reviewer screening with conflict resolution, comments, protocol sign-off and version history.
- Compute service: R/Python/GPU jobs, nf-core pipelines and per-tenant quotas (ML Stage 3, oncology #8).
- Billing and usage metering; the self-hosted Helm edition; a status page.
- An independent penetration test, with its findings fixed.
- **Exit:** two or three paying pilots; a clean retest.

### Phase D — Compliance and scale (months 6–12 and beyond)

- SOC 2 Type I, then Type II.
- A HIPAA programme and BAAs only when a customer needs protected health information on the platform. GDPR: DPA, records of processing, a DPIA template.
- For pharma: audit-trail and e-signature controls in the spirit of 21 CFR Part 11, and an IQ/OQ/PQ validation package.
- WCAG 2.2 AA with a published VPAT; a 99.9% availability SLA.
- ML Stage 4 (federated pilot) and Stage 5 (sourced assistant).
- **Exit:** a SOC 2 Type II report; the first enterprise contract with SSO, a DPA and a dedicated deployment.

## 6. People and budget (indicative)

| Phase | Team |
|---|---|
| A | 2 full-stack engineers, or the current team plus Claude/Codex sessions |
| B | 2 backend, 1 frontend, 1 platform/SRE, 1 scientific software engineer; part-time product and design |
| C–D | 8–12 engineers; a security and compliance lead; a QA and validation specialist; customer success |

Main non-salary costs:
- cloud hosting (small at pilot scale, growing with GPU compute);
- a managed identity provider;
- a SOC 2 audit and compliance-automation tooling;
- an annual penetration test;
- legal: the entity, terms, DPA and licensing;
- cyber and professional liability insurance.

Get quotes before committing.

## 7. Decisions only the owner can make

- **Licence model:** proprietary, or open-core (open engines for scientific credibility, proprietary platform). This also decides repository visibility.
- **Legal entity, name and trademark:** confirm that "Cerebro OS" is available in your markets.
- **First customer segment:** academic labs, hospital research groups or pharma/biotech. Each implies a different compliance order.
- **Cloud provider and region:** including whether EU hosting is needed at launch.
- **AI provider** for the assistant: any provider except OpenAI, per policy.
- **Hiring versus contracting** for Phase B, and the budget.
- **Regulatory line:** stay research-use only. The device-twin tools sit close to medical-device engineering; clinical use would bring IEC 62304, ISO 13485 and FDA obligations.

## 8. Next ten actions

| # | Action | Owner |
|---|---|---|
| 1 | Decide licence model and repository visibility; make `main` the default branch and protect it | Owner |
| 2 | Fix the workspace-wipe bug in `store.load()` | Claude |
| 3 | Fix client-IP derivation; add sync quotas and a sign-in queue | Claude |
| 4 | Escape the injection sinks and validate imported and synced ids | Claude |
| 5 | Make provenance honest: `logRun` everywhere, per-engine versions, corrected copy | Claude |
| 6 | CI: all browser tests, route smoke tests, accessibility scan, lint and format, pinned actions | Claude |
| 7 | Release pipeline: one version source, tags, changelog, image with SBOM and scan | Claude |
| 8 | Choose cloud, identity provider and first customer segment | Owner |
| 9 | Engage counsel: entity, terms, privacy, DPA template, contributor IP | Owner |
| 10 | Write the Phase B technical design (schemas, API contract, sync v2, tenancy) for review | Claude, with owner sign-off |

## 9. Method and limits

- **Checks run:**
  - All 155 tests pass on Node 22 in about 26 seconds.
  - All 108 modules pass the syntax check.
  - The generated host configs match the policy.
- **Independent audits:** a security audit and an architecture, testing and operations audit. Both were read-only and ran live tests against a local server on port 4701 with a throwaway key.
- **Owner-facing review:** product, licensing, compliance and documentation were reviewed separately, and the key findings were confirmed in the code.
- **Not verified:**
  - browser behaviour of the injected-markup paths (scripts are blocked by CSP);
  - a load test of the sign-in lockout;
  - request smuggling;
  - the edge functions beyond client-IP handling.
