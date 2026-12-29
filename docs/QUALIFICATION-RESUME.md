# Resume routine Python qualification

The [offline operator](../scripts/qualification_resume.py) runs one
`python` or `encoder` group in serial, bounded invocations. A complete
result means every discovered suite in that group passed its checks at
least once on the same frozen source and runtime. The summary retains
failed and interrupted attempts. It cannot establish a clean first pass,
hosted CI status, eligibility to access a dataset or permission to release.

Use a dedicated trusted Linux runner with no credentials, mounted private
data or production services. Follow the [current CI setup](CI-QUALIFICATION.md)
and [Python job pins](../.github/workflows/approved-bids-pilot.yml) for the
selected group. Use separate virtual environments and separate evidence
directories. Python, Git and Node should be available externally. Keep
installed dependencies and all generated output outside the source tree.
Do not compile bytecode into this checkout. The tool runs reviewed source
and tests. It cannot sandbox an untrusted archive.

## Prepare a frozen checkout

Obtain the exact 40-character Git commit and root tree IDs independently.
On the trusted release repository, confirm them with these read-only
commands before moving an archive to the isolated machine.

```sh
git rev-parse --verify "$COMMIT^{commit}"
git rev-parse --verify "$COMMIT^{tree}"
```

Use an empty directory and an unmodified extraction of that commit's
`git archive` output, including executable bits and dotfiles. The command
does not extract tar files. With `--archive` the runner recomputes the
Git tree directly from all file bytes, names, modes and directories. It
cannot derive a commit ID from the tree alone. The operator must verify
the commit-to-tree relationship separately. Without `--archive` the runner
also verifies local Git HEAD and its tree. Neither mode changes branches
or fetches objects. The two modes can continue the same checkpoint when
the source and runtime identities match.

The source must contain this runner and the regular qualification runner.
Only the repository root's Git metadata is excluded in Git mode. Reject
extra files, symlinks, nested repositories, special files, empty folders,
over 8,192 files, directory nesting over 40 levels or over 256 MiB of
source. Avoid `node_modules`, Python caches, local logs and editor files.
Use a fresh extraction if the developer checkout contains generated files.

## Run a bounded batch

Choose `GROUP=python` or `GROUP=encoder`, set `PYTHON` to that group's
absolute interpreter path, and set `STATE` to a new absolute directory
outside the source. Run from the frozen extraction. The following limits
are examples for scheduling small batches, not measurements of required
capacity.

```sh
umask 077
mkdir -m 700 "$STATE"

"$PYTHON" -I -B scripts/qualification_resume.py start "$GROUP" "$STATE" \
  --archive --commit "$COMMIT" --tree "$TREE" \
  --max-suites 10 --max-seconds 900

"$PYTHON" -I -B scripts/qualification_resume.py resume "$GROUP" "$STATE" \
  --archive --commit "$COMMIT" --tree "$TREE" \
  --max-suites 10 --max-seconds 900 --min-available-mib 1024 \
  --checkpoint-sha256 "$PREVIOUS_CHECKPOINT"

"$PYTHON" -I -B scripts/qualification_resume.py verify "$GROUP" "$STATE" \
  --archive --commit "$COMMIT" --tree "$TREE" \
  --checkpoint-sha256 "$LATEST_CHECKPOINT"
```

- `start` requires an empty evidence directory. `resume` requires the
  existing ledger. It never silently recreates missing state. `verify`
  compares the current environment, source and ledger without running
  any suite or modifying the ledger. It still launches the small
  interpreter metadata check.
- Retain each `checkpointSha256` in an independent operator log. Use
  `--checkpoint-sha256` with a previously recorded summary on resume or
  verification. A supplied checkpoint must occur in the current history,
  allowing work recorded after the last visible summary to survive an
  eviction. The option can be omitted when an initial invocation died
  before reporting a digest. Investigate the local record independently
  in that case. Local integrity hashes cannot authenticate the author or
  detect replacement with an older valid copy without a trusted checkpoint.
- `--max-suites` caps attempted suites per invocation, from 1 through 4,096.
  By default each unfinished suite gets at most one attempt. Fresh suites
  run before retries, then the oldest outstanding attempt runs first.
- `--max-seconds` accepts 1 through 86,400 seconds. The operator counts
  elapsed time since command entry, stops launching suites at the deadline
  and limits an active child to the smaller of its remaining budget and
  the ordinary 1,200-second timeout. Without this flag the per-suite
  timeout still applies. Startup checks, signal delivery, process cleanup,
  final validation and durable writes can extend the observed time.
- `--min-available-mib` checks a Linux memory floor before each suite.
  It uses MemAvailable and visible cgroup v2 headroom where available.
  An unavailable reading holds the check if the option was requested.
  Zero disables the floor. It neither reserves memory nor enforces an RSS
  ceiling. Other processes can consume available memory after admission.

## How credit is earned

The [existing discovery implementation](../scripts/qualification.py)
selects the exact group, declared test IDs and allowed input-dependent
skips. Its child environment strips optional private inputs and limits
numerical threads. It still forwards the ordinary execution settings.
Use the same interpreter, environment variables and external tools across
batches. Test discovery, the existing command builder, the before/after
test file checks and the unittest collection, start, stop and skip checks
remain in use. A child must both return zero and send a completion marker
after the existing unittest checks. Exiting zero early earns no credit.
Raw child stdout and stderr are discarded.

Each invocation compares the expected root tree at entry and exit. A
second SHA-256 fingerprint covers the sorted paths, executable modes and
contents. Between suites the runner checks file identity, size, mode and
change times across the source tree. Changes can interrupt the batch.
Run on a quiescent, preferably read-only copy. No filesystem scan can
prove absence of every transient change.

The ledger binds the commit, tree, source SHA-256, discovery result,
group and runtime. Runtime identity includes the child interpreter version,
platform, installed distribution names and versions, filtered child
settings, and available Python, Node and Git executable paths and byte
digests. The operator hashes these binaries in chunks up to 1 MiB.
Executable change times and identities are checked between suites. This
comparison detects a changed runtime between invocations. It neither
installs dependencies nor verifies every package or shared library byte.
Check the reviewed CI pins independently and keep environments immutable.

The dedicated directory must be operator-owned mode 0700, without symlink
components. The file `qualification.json` must be an owner-only 0600
regular file with a single link. Reserve up to 4 MiB for the ledger and
another 4 MiB for its unpublished staging copy. The limit is 8,192
attempts, including failures. A local directory lock is inherited by the
executing child. Do not start overlapping runs or remove a lock manually.
If the host kills a parent, wait for the original child to finish and
check for orphaned descendants before resuming.

Each attempt records a zero-based suite index and timestamp before
launch. Its terminal event records outcome and elapsed milliseconds.
The operator synchronizes the complete replacement ledger and directory
on each transition. Only the named committed ledger counts. A crash can
leave `.qualification.next`, which is ignored for credit and reused at
the next write. An outstanding claim seen on resume is retained as an
interruption with unknown duration. A previously credited suite cannot
be credited twice. The ordered suite list is reproducible with
`python3 -B scripts/qualification.py --list "$GROUP"` on the same source.
For diagnostics rerun a failed suite separately in a private environment.
No private log or manual result can be inserted for credit.

## Interpret the report

| Exit and status | Meaning |
| --- | --- |
| 0 · `complete` | Every suite in this group has earned credit. Inspect the complete attempt counts for earlier failures. |
| 2 · `paused` | Suite, clock or memory limit, operator interruption or incomplete verification. Preserve this ledger and resume when appropriate. |
| 1 · `failed` | At least one unresolved suite after this batch. Investigate and retry only on the same frozen source and runtime. |
| 1 · `hold` | Arguments, locks, storage, discovery, source, runtime or ledger evidence failed a check. Investigate before reuse. |

Missing output or any unexpected exit is incomplete. A failed source,
runtime or evidence check never returns success. Recover the original
evidence and matching reviewed environment. Start a separate history
after intentional changes.

`routinesPassed` and `expectedSkips` count methods only in credited
suites. `attempts` includes any pending claim. `measuredAttemptMs` sums
the `timedAttempts` that have durations. This excludes unknown time lost
to eviction. `elapsedMs` covers this invocation. The aggregate omits paths,
test names, package inventories, child messages and machine identities.

## Generated checks

```sh
python3 -I -B -m unittest discover -s tests -p test_qualification_resume.py
```

The [fixtures](../tests/test_qualification_resume.py) build disposable
tiny repositories and launch generated Python suites only. They exercise
Git and archive continuation, per-group identity, interrupted parent and
surviving child lock, time and memory admission, stale source, changed
runtime, missing and edited evidence, unexpected skips, dropped IDs and
premature zero exit. They do not run an encoder, access private data or
qualify an actual release.
