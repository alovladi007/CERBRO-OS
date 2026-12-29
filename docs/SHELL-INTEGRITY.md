# Verified offline shell updates

The [historical rollback rehearsal](STATIC-ROLLBACK.md) reproduced two
ways to mix releases. An installation accepted an older asset with status
200. A network-first worker also overwrote an old cache with a newer
module that depended on a route absent from that cache. The current
[worker](../web/sw.js) binds each shell to a particular set of bytes
through installation, offline use and repair.

## Build and check

Use Node 20 or newer. Add all new app and library modules to `SHELL`.
Keep a recognizable display version for operators. The content hash
changes even when someone forgets to update that version. After
generating the route preloads, run the digest generator last.

```sh
node scripts/gen-host-configs.mjs
node scripts/shell-integrity.mjs --write
node scripts/gen-host-configs.mjs --check
node scripts/shell-integrity.mjs --check
node --test --test-concurrency=1 tests/shell-integrity.test.mjs tests/offline-install.test.mjs
```

The [generator](../scripts/shell-integrity.mjs) reads the literal
`SHELL` list without executing worker code. It requires the core assets
and every `.mjs` under `web/app/js` and `web/lib`. It rejects duplicate
paths, symlinks, unexpected URLs, missing modules and oversized files.
Limits are 512 shell URLs, 2 MiB per file and 16 MiB total. Both
`app/` and `app/index.html` refer to the same file and count toward
the budget. API responses, local recordings, model weights, optional
inference runtimes and the public landing page are outside this list.

The generated block inside `sw.js` maps sorted URLs to decoded lengths
and SHA-256 digests. The outer digest covers the UTF-8 JSON serialization
of this map. A read-only check fails on stale bytes. The write step
replaces just the marked block and refuses a detected concurrent worker
edit. Review and release the worker alongside the assets. There is no
second manifest to fetch or invalidate. Hashes bind bytes relative to
the installed worker. They do not authenticate whoever supplied it.

## Lifecycle and rollback

1. Publish the complete, matching static release. Ensure each listed URL
   responds directly with status 200. Set correct media types and allow
   ordinary transport compression. Disable transformations such as HTML
   injection or script rewriting. The hashes cover decoded bytes. Response headers
   require a separate check. A redirect, stale 200, partial body, oversized body,
   failed download or cache write stops installation. Invalidate stale
   CDN objects and retry against consistent bytes.
2. Installation uses at most eight concurrent requests per batch with
   HTTP cache bypass. The worker checks lengths and hashes before caching
   each body. A failed batch settles before the newly created partial
   generation is removed. A cache already present under the same key is
   retained. Cache keys contain the scope, display version and digest.
3. The browser's [default waiting phase](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope/skipWaiting)
   keeps updates from taking over live clients. An install that sees both
   an active and a [waiting worker](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/waiting)
   rejects further staging. Close **all** windows and installed app tabs
   using the previous worker, then reopen and retry any newer update.
   Activation removes superseded caches in this scope and claims clients.
   Only root activation removes legacy unscoped version caches. Model and
   other application caches remain separate. This guard bounds ordinary
   staging. Crashes or interrupted historical installations can leave
   extra cache entries until a successful activation.
4. Current clients serve their generation's verified shell even if the
   origin has rolled forward or back. Query variations select the same
   static bytes. A missing or damaged cache entry can be repaired only
   from a matching download. A repair with different bytes produces a
   network error. Unlisted app and library modules fail closed. API,
   cross-origin, non-GET and unrelated static requests stay outside the
   shell cache.
5. To roll back, restore a complete matching release. Prefer a reviewed
   worker with the same verification policy for that release. Restoring
   a legacy worker restores its original network-first and immediate
   activation behavior. During the first upgrade from such a worker,
   previously controlled tabs can still mix releases before they close.
   A waiting update may also activate before a later rollback can stage.
   Coordinate closing tabs, successful update checks and a fresh controlled
   navigation before relying on a changed release. Never clear site data
   as a substitute for checking workspace and local key compatibility.

## Repeat the upgrade exercise

With the reviewed Git objects from [the static rehearsal](STATIC-ROLLBACK.md)
available locally, use the following additional test on POSIX.

```sh
CEREBRO_STATIC_REHEARSAL=1 node --test --test-concurrency=1 tests/static-rollback.test.mjs tests/offline-install.test.mjs tests/shell-integrity.test.mjs
```

The [upgrade test](../tests/offline-install.test.mjs) extracts the pinned
1.61.0-tables web tree through the same isolated Git and SHA-256 checks
as the historical rehearsal. At both `/` and `/CERBRO-OS/web/` it
installs that historical worker, substitutes its older research labs
view during a new install, checks that the install fails, then confirms
the prior offline view still works. The retry uses the checkout's actual
assets. After simulated activation it switches the origin back to the
old tree, verifies the changed view and the added sleep transitions
module and compares **every** current offline URL to the checkout.

The December 29, 2026 local run on Node 24.24.0 passed all four historical
tests, four installation tests and three generator tests. The working
1.63.0-models snapshot exercised 231 URLs and 2,406,123 decoded bytes per
scope. These counts describe that test snapshot. Rerun after changing
preloads or shell content. Tests use real streams, payloads and Web
Crypto with modeled service-worker events, network and cache storage.
They cannot establish browser scheduling, eviction behavior, production
host compatibility or recovery of user data. Before a live release,
verify multiple open windows, normal and offline reloads, a failed
update, browser storage retention and rollback at each deployed scope.
