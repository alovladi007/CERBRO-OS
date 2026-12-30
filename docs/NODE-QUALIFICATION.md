# Serial Node checks on a frozen release

The [local operator](../scripts/node_qualification.py) runs one Node test file at a time. It uses [repository discovery](CI-QUALIFICATION.md), which also checks that the package test command covers each discovered file once. A pass requires a fresh completion marker, a successful process exit and a [complete TAP report](../scripts/node_tap.py) without failures, cancellations, skips or TODOs. Results are local evidence only. No command authorizes release, deployment, access to recordings or use of production services.

## Choose the scope before starting

Use a trusted isolated Linux host with one CPU, no credentials, no mounted private data beyond any specifically approved input, and no external network. Some tests start disposable loopback services. Reserve the necessary fixture ports and use a dedicated private HOME and temporary filesystem. Supply a reviewed Python 3.12 environment with the scientific dependencies needed by the tests. The replay fixtures use NumPy 2.3.5 and SciPy 1.17.0. Use a trusted PATH with the intended Node and Git. The operator uses the invoking Python path for both `PYTHON` and `REPLAY_PYTHON`.

Set `SOURCE` to an absolute canonical directory containing an unmodified candidate. Keep the trusted tools, dependencies, generated files and ledger outside it. Obtain `COMMIT` and `TREE` independently. As with the [Python operator](QUALIFICATION-RESUME.md), a Git checkout must match HEAD and the entire tree. A clean extracted archive requires `--archive` and independent verification of the commit-to-tree relationship. No source branch is switched. Running reviewed tests can execute arbitrary code. Neither a hash nor this runner can isolate an untrusted checkout.

The following options enable additional work. With an option absent, **the entire dependent file remains uncredited**, including any ordinary tests in that file. A partial run still uses the full denominator. Ambient fixture options, database settings, Node options and private replay settings are excluded. The recognized gates apply to this release's reviewed files. Inspect changes to transitive imports and new fixtures before running another release.

| Explicit option | What the operator needs |
| --- | --- |
| `--postgres-bin "$PG_BIN"` | A canonical directory of trusted, executable, non-group-writable PostgreSQL tools named `postgres`, `initdb`, `pg_ctl`, `pg_dump` and `pg_restore`. Verify matching builds externally. Supply the locked driver as described below. This enables the generated PostgreSQL fixtures only. |
| `--postgres-tcp` | Optional with `--postgres-bin`. Uses the existing fixture's private loopback mode instead of its default local socket. No database URL is accepted. |
| `--static-rehearsal` | A Git candidate with both approved [historical snapshots](STATIC-ROLLBACK.md) already present. The existing tests check pinned objects and restored asset coverage. An extracted archive cannot enable this option. |
| `--walking-npz "$WALKING"` | A separately authorized original [Walking phantom file](PHANTOM-SHIFT-RESULTS.md) at a canonical absolute path outside the source. The reader requires 2,256,426 bytes and the published SHA-256. Only the phantom-shift and [phantom-steps](PHANTOM-STEPS-RESULTS.md) suites receive this path. |

For PostgreSQL mode, use an isolated parent directory for the checkout. Provision the lockfile's exact package tree externally in `$SOURCE/../node_modules`. Node's module resolver checks that ancestor. Keep `node_modules` out of the source. Use the reviewed lockfile with optional dependencies and installation scripts disabled when provisioning. The operator checks package versions, rejects symbolic links and limits this directory to 2,048 entries, 32 MiB total and 8 MiB per file. It hashes the tree and the five PostgreSQL binaries. Those hashes detect later drift against a recorded run. Verify package origin and registration of the intended PostgreSQL tools separately. The operator never installs packages or contacts a registry.

## Inspect and run batches

Use the tools from a trusted checkout, `PY` as the absolute interpreter path, and an empty private `STATE` directory. The following Bash example leaves all additional inputs disabled. Use `--archive` in `base` only for a clean extraction.

```bash
umask 077
mkdir -m 700 "$STATE"
runner="$TRUSTED/scripts/node_qualification.py"
base=(--commit "$COMMIT" --tree "$TREE" --heap-mib 192)
"$PY" -I -B "$runner" preview "$SOURCE" "${base[@]}"
```

Review `files`, `selectedFiles`, `enabledGates`, `blockedByGate`, `fileListSha256` and the runtime, source and discovery fingerprints. Preview verifies the selected environment and any supplied files, including the Walking input when requested. It launches no suite and creates no state. To attempt every current file, first review all permissions and prerequisites. Then extend the same Git checkout's options **before creating a history** and preview again.

```bash
base+=(--postgres-bin "$PG_BIN" --static-rehearsal --walking-npz "$WALKING")
"$PY" -I -B "$runner" preview "$SOURCE" "${base[@]}"
```

Keep `initialCheckpointSha256` from the reviewed preview separately. It identifies the empty history and can help recover a first batch lost before a summary was printed. Keep every later `checkpointSha256` independently of the writable ledger. A fingerprint alone cannot authenticate who performed a run.

```bash
"$PY" -I -B "$runner" start "$SOURCE" "$STATE" "${base[@]}" \
  --only tests/edf.test.mjs tests/recording-replay.test.mjs \
  --max-files 1 --max-seconds 300 --min-available-mib 1024

"$PY" -I -B "$runner" resume "$SOURCE" "$STATE" "${base[@]}" \
  --checkpoint-sha256 "$LAST_PIN" --max-files 8 --max-seconds 900

"$PY" -I -B "$runner" verify "$SOURCE" "$STATE" "${base[@]}" \
  --checkpoint-sha256 "$FINAL_PIN"
```

The examples give scheduling choices. `--only` takes distinct, exact repository-relative file names. The operator hashes their sorted indices as `selectionSha256`. Restricting a batch never removes files from the denominator. Untouched files precede retries. Repeating an already passing file earns no additional credit. Rerun a failed input independently in a protected developer environment for diagnostics. Public summaries exclude file names, test titles, machine paths, child logs, credentials, error messages and individual inputs.

## Evidence and recovery

| Exit | Status | Meaning |
| --- | --- | --- |
| 0 | `preview` | Inventory and runtime were inspected. No tests ran. |
| 0 | `complete` | Every discovered Node file earned a passing attempt in the same history. Check all prior failures. |
| 2 | `paused` | A selected batch ended, a gate is blocked, a limit was reached, or unfinished work remains. Inspect the reason, outcomes and checkpoint. |
| 1 | `failed` | An unrestricted pass ended with unresolved test failures. The history is retained. |
| 1 | `hold` | Inputs, runtime, evidence or source could not be verified. No suite credit is reported. |

A ledger uses the existing private file lock and atomic replacement functions with a distinct Node schema. Starts are durable before launching a child. A killed process can leave an open attempt. Verify first, preserve the original evidence and confirm that no child processes or disposable database clusters remain. The next resume closes the abandoned claim as interrupted with unknown duration. Process group termination cannot guarantee cleanup of detached services. A failed PostgreSQL file stops scheduling for operator review. Never reuse a production server. Recover only on a trusted host after checking the attempted operations and any leftover scratch files.

An observed earlier head can locate the same history for resumption. A surviving suffix after that checkpoint still requires independent operator review. Verification requires the exact current head. Preserve failed histories and start a separate one if a bound setting, release, helper, runtime, prerequisite or heap size changes. Do not combine credits across ledgers. A recorded source or tool change blocks further credit in that history. If the staging file alone survives, preserve the directory and investigate separately.

Each process has at most 1,200 seconds and 1 MiB of captured TAP. Output remains in memory and is discarded after parsing. The default 192 MiB V8 old-space limit is adjustable from 64 through 512 MiB. Native allocations, subprocesses and PostgreSQL are additional. Use host limits for total resources. The memory floor checks admission before each file. The wall budget covers setup and execution scheduling. Final source and environment checks may take additional time.

`creditedFiles` measures progress. `creditedTests` and `creditedSuites` are the counts reported by Node for those passing files. Every result must agree with its subtest line, number and nested plan, including the top-level plan. Selected fixture cases have additional required top-level markers matching the deployment checks. Empty modules and early zero exits cannot pass by being counted as a file. The completion hook tests normal runner behavior and cannot attest to the honesty of candidate code. Conditional private branches that never register as tests do not become verified by a clean TAP result. This operator grants no credit to the browser, Python or separately gated private workflows.

## Generated controls

Run `python -I -B -m unittest discover -s tests -p test_node_qualification.py`. The [controls](../tests/test_node_qualification.py) use temporary Git fixtures, brief generated Node tests and inert package metadata. They verify parser rejection, retained failures, interrupted claims, missing prerequisite counts, drift, filtered environments and exact final heads. They do not start PostgreSQL or a browser, read protected inputs or qualify a real release. The generated process checks have been exercised with Node 24.24.0. The runner also accepts Node 20 and 22 and stops on an unrecognized TAP layout. Qualify each intended runtime separately.
