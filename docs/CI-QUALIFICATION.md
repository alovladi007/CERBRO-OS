# CI test discovery and qualification

The [discovery script](../scripts/qualification.py) inventories tests in the
current checkout. It uses the Python standard library. Listing and checking
do not import suites, run model code, contact a host, open a browser or
read any research inputs.

For a fixed Git revision, use the [snapshot procedure](QUALIFICATION-SNAPSHOTS.md).
It compares the test inventory, exact source files and selected method
hashes without changing the current checkout.

```sh
python3 -B scripts/qualification.py --check
python3 -B scripts/qualification.py --json
python3 -B scripts/qualification.py --list browser
python3 -B scripts/qualification.py --list external
```

To pause and resume real browser execution, see [the Chromium operator](BROWSER-QUALIFICATION.md). This preserves the full routine denominator when selecting one or more scripts. Keep separate evidence for local data, database and hosting checks.

## What the review found

On December 29, 2026 the local working tree had 96 Node suites, 25
routine browser scripts, one recording-dependent browser script and 85
Python unittest files. Python contained 447 declared test methods with
11 explicit data-dependent skips. Static discovery took 15,876 KiB peak
resident memory in one Linux run. Counts can change as files are added.
The inventory counts declarations. Execution and skip results come from
the individual jobs.

At review time the browser workflow listed 15 scripts. It missed cohort,
connectome contrasts, event review, model installation, phantom shift,
shell upgrade, signal audit, signed review, sleep review and table replay.
The phantom review script requires a local recording. It stays separate.

The Python syntax tree identifies imports and runtime probes. An additional
explicit assignment puts `test_sleep_continue.py` in the CPU encoder
environment. The acquisition path checks the original sleep study's
published NumPy 2.3.5, SciPy 1.17.0 and scikit-learn 1.8.0 versions even
before loading a training module. The original text search happened to
route that file correctly because a test asserted PyTorch stayed unloaded.
Import-only detection placed it in the primary environment and broke two
acquisition tests there. Both passed on the original numerical stack.
With this rule the 85-file snapshot above splits into 77 primary and eight
encoder-environment suites. Keep the study's version checks intact.

## Integration

Use separate jobs on Ubuntu 24.04. Keep Node 22 available in the Python
jobs as well. BrainVision, EEG report collection and imagery tests invoke
Node for independent comparisons. Run on pull requests and pushes to
`main`. Include report-only changes. Some tests hash the protocol in
`docs/` or verify published article tables. A filter restricted to
`scripts/`, Python tests and `web/lib/` can miss these changes.

| Job | Setup | Command |
| --- | --- | --- |
| Node matrix | Node 20 and 22 with `npm ci --ignore-scripts` | Retain `npm run check`, `npm run check:hosts` and `npm test` |
| Disposable PostgreSQL fixtures | Ubuntu 24.04, Node 22, PostgreSQL 16, Python 3.12 with NumPy 2.3.5 and SciPy 1.17.0 | Run the [seven serial suites](#disposable-postgresql-fixtures) in the existing CI workflow |
| Browser bench | Node 22, Python 3.12, Playwright 1.56.0 with Chromium and NumPy 2.2.6 | Run `python scripts/qualification.py --check` and `npm run check:hosts` before `python scripts/qualification.py --run browser` |
| Synthetic and public aggregate regression | Python 3.12, NumPy 2.2.6 and SciPy 1.15.3 | `python scripts/qualification.py --run python` then `python -m compileall -q scripts` |
| CPU encoder recovery | Python 3.12, NumPy 2.3.5, SciPy 1.17.0 and PyTorch 2.8.0 from the CPU wheel index | `python scripts/qualification.py --run encoder` |

Both scientific environments also use MNE 1.10.2, nibabel 5.3.2,
cryptography 46.0.3, h5py 3.15.1 and scikit-learn 1.8.0. Use the
existing separate environments. Keep a single owner for each job when
replacing the browser list and the two Python shell loops. A job-name
change may require checking the repository's existing required checks.

The runner launches one subprocess per file from the repository root.
It limits common numerical thread pools to one, applies a 20-minute
timeout per file, continues after test failures and reports any failed
file at the end. Several browser scripts share port 4701. Run the bench
serially on a worker where that loopback port is available. The runner
accepts `CHROMIUM_BIN` or `CHROMIUM_EXECUTABLE`. A clean checkout
uses Playwright's installed Chromium by default. The
[upgrade check](../tests/shell-upgrade-browser.py) restarts Chromium
with its own disposable profile.

## Disposable PostgreSQL fixtures

The ordinary Node tests can skip database coverage if the local driver or
server tools are missing. Check the separate `postgres-fixtures` job in
[CI](../.github/workflows/ci.yml) for a result on generated records.
It requires the optional `pg` driver installed from the lockfile and a
matching set of `postgres`, `initdb`, `pg_ctl`, `pg_dump` and `pg_restore`
under the runner's root-owned `/usr/lib/postgresql/16/bin`. Changes to the
runner image that remove this installation require a toolchain review.

The job runs these suites one at a time with Node's TAP reporter.

| Suite | Required coverage |
| --- | --- |
| `accounts.test.mjs` | PostgreSQL accounts, team permissions, pilot migration and recovery |
| `restore-inventory.test.mjs` | Stale and fresh restored states against a generated inventory |
| `replay-accounting.test.mjs` | Worker cancellation and resource accounting controls |
| `replay-accounting-postgres.test.mjs` | Retry, cancellation and lost-worker accounting against the queue |
| `replay-readiness.test.mjs` | Method and version checks, lease status, incomplete counts and reader failures |
| `replay-readiness-postgres.test.mjs` | A reader with five column grants, unchanged queue rows, expired attempts, unknown methods and hidden work |
| `team-replay-drill.test.mjs` | A restricted worker, an empty input directory and restoration of the failed job |

Each report must have a positive test count, a passing named case or suite,
zero failures, cancellations, skips and pending tests. The job also checks
for explicit TAP skip and TODO directives, including on parent suites.
Keep the corresponding name check in sync with intentional test renames.

Tests receive a minimal environment without service URLs, user credentials
or private study inputs. The [fixture](../tests/postgres-fixture.mjs) creates
temporary clusters bound to IPv4 loopback on port 4703, each with a fresh
SCRAM password. Local TAP reports go into private temporary storage and
are removed at exit. The fixture disables fsync. A pass provides evidence
about application behavior on generated data. Production backup durability,
the contents of any deployed database and successful replays on real
recordings require separate verification.

## Comparing test identities

Discovery records the fully qualified Python test method names in
`methodIds` and SHA-256 for each test file in `sourceSha256`. It
rejects duplicate class or method names, module-level test functions
that unittest would omit, and unrecognized data gates. Multiple
`skipUnless` decorators contribute their combined input names.

Before launching each file and after the child exits, the Python and
browser group runner compares that file with its discovered bytes.
Python also compares the collected test IDs with all declarations
before execution. It then checks each method start and stop against the
same list, including expected skipped methods. These comparisons retain
multiplicity. Subtests remain part of their containing method. A dynamic
loader that drops, duplicates or silently substitutes a case fails the
group even when the remaining methods succeed. This check does not
measure assertion quality or inspect arbitrary imports.

## What can fail

- A missing group, unexpected test or helper path, test symlink, changed
  input convention, or missing or duplicated Node suite stops discovery.
  The Node check compares the package script's current test patterns with
  the actual top-level and integration files.
- The Python runner uses fresh unittest discovery for each file. Zero
  routine tests, failures and unexpected skips fail the job. Expected
  skips come from individual reviewed `skipUnless` conditions on named
  external inputs. A missing encoder dependency or a platform skip fails
  qualification. Use Linux with the CPU runtime, POSIX locking and shared
  memory available.
- Test conventions still require review. Syntax-tree inspection cannot
  follow arbitrary dynamic imports or environment aliases. The runner
  forwards a small set of process and browser settings. It does not
  provide network or filesystem isolation. Use disposable test runners
  with no patient data, production credentials or mounted data stores.

## Separate evidence

- The JSON inventory names optional Python input gates and optional
  browser branches. Use the [private runner](PRIVATE-QUALIFICATION.md)
  for explicit Python selections and run a specific original browser
  check in an approved environment for those branches. The group runner
  strips these settings.
  `PHANTOM_NPZ` is required by `phantom-review-browser.py` and optional
  for `phantom-shift-browser.py`. New browser scripts with mandatory
  files should be classified explicitly.
- A clean checkout tests the model catalog. If pinned weights already
  exist, `model-installation-browser.py` also tests inference. Record
  full-model qualification separately and use `CEREBRO_REQUIRE_NER=1`
  on the direct test when inference is required.
- Account replay with an actual study cache, private aggregate checks, the real Walking recording
  and the [historical rollback](STATIC-ROLLBACK.md) have separate inputs.
  Inspect their results separately from routine CI. The standalone
  `tests/verify_fmri_capacity.py` capacity exercise is outside discovery.
- No workflow-permission rejection was observed in this review. Local
  discovery cannot establish remote job status, branch protection or a
  requirement for a particular approval. Check hosted results for the
  exact submitted revision. Routine tests need no release attestation,
  research-data credentials or production deployment.
