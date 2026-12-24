# Cerebro OS — notes for Claude sessions

Read `docs/ROADMAP.md` first: it holds the product summary, current state and the phased build-out/scaling plan. Product tracks are in `docs/TOOLS.md` (tools by community), `docs/ONCOLOGY.md` (cancer research and data analysis) and `docs/ML.md` (machine learning).

## Rules
- **Ports:** use only the 4700 block (4700 server, 4701 dev, 4702 nginx), bound to 127.0.0.1. Never use the ports reserved by the owner's other local platforms; the list is in `docs/PORTS.md`, and `tests/ports.test.mjs` enforces it. Record any new port in `docs/PORTS.md` and in the test.
- **OpenAI/ChatGPT:** never add OpenAI endpoints, SDKs, embeds or crawler allowances. Policy lives in `web/app/js/policy.mjs`; after changing it, run `npm run gen:hosts`.
- **Honesty:** no fabricated testimonials, logos, usage numbers, certifications or superiority claims. Research use only; not a medical device.
- **Design:** scientific editorial. Tokens are in `web/assets/css/tokens.css`. No gradients, glass, glow or decorative animation; fonts are self-hosted, with no third-party requests.
- **Git:** work on a branch, open a draft PR, merge to `main` only when the owner explicitly says so.

## Commands
```sh
npm start            # http://127.0.0.1:4700  (no npm install needed; Node >= 20)
npm run dev          # http://127.0.0.1:4701 with access logs
npm test             # all Node test suites
                     # Python (scripts/) and browser suites: see .github/workflows/
npm run check        # syntax-check every module
npm run check:hosts  # verify generated host configs match policy.mjs
npm run gen:hosts    # regenerate host configs, CSP meta tags and the preload map (after editing policy.mjs or imports)
npm run import:ranges -- <folder>  # update the crawler block list from saved files (nothing may contact OpenAI)
npm run verify:host -- <url>       # check headers and crawler blocking on a live site
npm run fetch:models    # download + verify model weights (not committed)
npm run test:models     # full model inference check (needs the weights)
```

## Layout
- `web/`: static site root. `index.html` is the landing page; `app/` is the workspace; `lib/` is the scientific engines.
- `server/`: Node server and OpenAI bot policy. Runs without packages; `pg` is optional, for PostgreSQL accounts (docs/SYNC.md).
- `deploy/`: nginx, Cloudflare Worker, Vercel middleware, docker-compose and k8s manifests.
- `web/models/`: model registry (pinned revisions, SHA-256 per file); `web/vendor/`: ONNX Runtime Web with hash manifest.
- `docs/`: ROADMAP, TOOLS, ONCOLOGY, ML, VALIDATION, DEPLOYMENT, PORTS.
- Reference values for tests come from R/Python scripts in `tests/fixtures/`; new engines need one before release.
