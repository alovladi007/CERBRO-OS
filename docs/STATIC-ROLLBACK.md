# Local static rollback rehearsal

**Static restore matched. Migration still needs review.** A controlled
A → B → A rehearsal restored every prior static file and all 187 previous
shell URLs at both `/` and `/CERBRO-OS/web/`. Successful installation of
either historical worker could still accept stale response bytes. These
numbers describe the two named Git objects only.

## Reproduce offline

Use Node 20 or newer on POSIX with both approved Git objects already
present. The [runner](../scripts/static-rollback.mjs) accepts no arbitrary
Git reference. It reads the pinned web trees without fetching, switching
branches, executing application modules or serving traffic. It builds two
private temporary release directories, verifies the inventory and switches
a relative symlink by local rename. It verifies staged and active bytes
before and after each switch. It removes its directory in a finalizer.
Allow roughly 41 MB of temporary disk space.

```sh
node --single-threaded --v8-pool-size=1 --max-old-space-size=96 --no-addons scripts/static-rollback.mjs
CEREBRO_STATIC_REHEARSAL=1 node --test --test-concurrency=1 tests/static-rollback.test.mjs
```

If commit identities differ between mirrors but the identical approved
web tree objects are present locally, `--trees` verifies the tree and
content pins directly. This mode makes no claim about the parent commit.
An absent required object fails the run. The default [test suite](../tests/static-rollback.test.mjs)
can check the parser, staging safeguards and URL validation in shallow
clones. The opt-in end-to-end test requires both historic trees.

The December 29, 2026 rehearsal used Node 24.24.0 with one CPU and a
96 MiB JS heap limit. Peak resident memory for the instrumented Node
process was 107,236 KiB. All four tests passed. With the above Node
version, SHA-256 of the two-space JSON output including its final LF was
`f6f0c926f64ac4182f1cecd3699ee8acbfd6fe82be3bd995291b568a447dcf1d`
for commit mode and
`5cbe5ee888e4ea181fcb2a049756b4bc4eb4a367469ec47c9061a428c1f8b66a`
for tree mode. Runtime version is recorded in the output.

## Pinned releases

| | Previous A | Candidate B |
| --- | --- | --- |
| Commit | `34492ce9ebbef52a1efead0056003ceec54cc670` | `5c246ea3e4903f3df4eb3ae901a41adb8c5b3e94` |
| Web tree | `1826ce73140b598a34316b86c292d9121b25f2ae` | `fbefb45ccde298d2da9400e8d053fbb4b795e3db` |
| Cache version | `1.53.0-comparison` | `1.61.0-tables` |
| Files and bytes | 219 files, 20,121,723 bytes | 257 files, 20,486,434 bytes |
| Distinct shell files | 186 | 224 |
| Offline URLs and response bytes | 187, 1,980,772 bytes | 225, 2,343,886 bytes |
| App and library modules in shell | 174 of 174 | 212 of 212 |
| Distinct preload targets | 145 | 173 |
| Install batches | 1 of 187 URLs | 29 of up to 8 URLs |

The shell has two URLs for the app entry page. A model inference worker
imports a separately served ONNX runtime that neither release precaches.
The public landing page and downloaded weights also fall outside the shell.
Offline URL coverage does not establish offline inference.

The runner checks every Git blob identity and a second SHA-256 manifest
of the ordered JSON array of path and body-digest pairs. It refuses
symlinks in either release tree, unexpected file modes, aliases, traversal,
missing and extra files, and content drift. Each tree is limited to 512
files, 16 MiB per blob and 32 MiB total. Only the two independently pinned
service-worker scripts execute in a Node context. The VM is intended for
the reviewed scripts only. The host supplies cache, request and response
stand-ins. No browser or HTTP server runs. The static scan checks the
shell, literal local module references, preload tables, app entry assets,
manifest and CSS references. It cannot infer every dynamic request.

## Failure probes

1. **Interrupted installation.** Failing the last URL left B with 224
   partial entries during update. The interrupted A rollback left zero
   staged URLs because its single batch failed. Neither failed install
   requested activation. Every earlier shell URL still matched. Retrying
   the complete installation restored the expected generation.
2. **Stale successful response.** The host substituted the other release's
   body for `app/js/main.mjs` while returning status 200. Both historical
   workers requested immediate activation. The independent comparison
   caught one incorrect digest in each direction and retried before
   dispatching activation. This demonstrates a possible failure under
   controlled conditions, without evidence that a live host served it.
3. **Mixed client.** After switching the origin to B, A's network-first
   handler cached B's main module in A's namespace. Network loss then
   prevented the updated module from loading its new paired screening
   view. Nineteen shared shell URLs changed bytes across these releases.
4. **Removed route.** After reverting the origin to A, B's worker
   returned HTTP 404 online for the removed view, even though it still
   served its cached copy offline. A's successful activation removed that
   cache and the view became unavailable offline.
5. **Isolation.** Both scopes preserved sentinel model, other-scope and
   unrelated application caches. API, non-GET and external requests
   bypassed the handlers. These checks model URL routing and cache
   effects. They do not simulate browser eviction, HTTP caching, tab
   lifetimes, service-worker scheduling, storage quotas or concurrent
   registrations.

## Operational boundary

Both revisions share identical workspace store source. B adds a separate
local review-key database, synthetic and public evidence routes, and
sync client methods. Restoring static bytes cannot guarantee older
screens can interpret newer data. Keep user exports and protect local
keys. Avoid clearing site data to address a shell mismatch. Close old
tabs and check a fresh controlled navigation at both scopes in a real
browser before relying on a rollback. Test online and offline reloads,
retained local workspace state, review-key access and API compatibility.
Compare served asset bodies to an independent release manifest and
review invalidation of stable URLs on the actual host.

This does not replace the [stabilization gates](STABILIZATION.md),
[deployment checks](DEPLOYMENT.md), [sync recovery procedure](SYNC.md)
or [separate AWS controls](../deploy/aws/README.md). No infrastructure
was provisioned and no live system, application data, DNS or credentials
were changed. The historical failure probes remain useful after future
worker changes because the runner never reads the current checkout's
worker.
