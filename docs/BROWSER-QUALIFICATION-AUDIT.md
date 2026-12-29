# Independent review of a browser qualification history

The [read-only auditor](../scripts/browser_qualification_audit.py) checks a completed or partial history from the [browser operator](BROWSER-QUALIFICATION.md). It recomputes the frozen source and full discovery inventory using trusted tools, checks all attempts against an independently retained checkpoint and separates routine coverage from excluded inputs. It never launches Chromium, imports a candidate test, runs a suite, creates a ledger or closes an unfinished attempt.

The writer's `verify` command can inspect a ledger on its original host. This separate check also works from a recovered copy, rejects an unpublished staging file and holds any history with a recorded source or runtime change, even if a retry later passed. A selected subset of scripts cannot change the denominator.

## Collect inputs independently

- Use a reviewed tool checkout distinct from the frozen candidate. Preserve the exact original source without generated files, dependencies, caches or extra folders, as described in [frozen checkout preparation](QUALIFICATION-RESUME.md). The candidate's `qualification.py`, `qualification_resume.py` and `browser_qualification.py` must be identical to the trusted copies. Candidates can predate this auditor. Use trusted local Git configuration with no network or remote object retrieval.
- Obtain `COMMIT` and `TREE` as complete Git IDs, plus `HEAD_PIN`, `RUNTIME_PIN` and `CHROMIUM_PIN` from the independently retained browser summary's `checkpointSha256`, `runtimeSha256` and `chromiumSha256`. An archive establishes a tree match only. Verify the commit-to-tree relationship separately. Do not derive the expected pins from the restored ledger.
- Preserve a private, canonical 0700 directory outside both checkouts containing only the owner-only, single-link 0600 `qualification.json`. Keep summaries elsewhere. Stop concurrent writers. The check takes a nonblocking advisory lock and rereads the evidence. An unexpected file, including `.qualification.next`, triggers a hold. Preserve the original directory before investigating an interrupted write. Never promote an unpublished file to grant a pass.
- Use a trusted offline POSIX machine with no operational credentials or participant inputs. Supply absolute paths. The auditor reads only discovered program sources, the requested history, the optional routine receipt and the tools needed for the selected mode. Use an isolated interpreter with bytecode writes disabled.

## Check the original local environment

Run from a trusted working directory. Set `PY` to the original browser-environment Python path including the virtual environment. Restore the forwarded settings, including PATH, HOME, temporary directories, locale, Playwright and loader paths. Export `CHROMIUM_BIN` as the original canonical executable path. If set, `CHROMIUM_EXECUTABLE` must agree. Omit `--archive` only for a clean Git candidate.

```bash
umask 077
base=("$TRUSTED/scripts/browser_qualification_audit.py" "$SOURCE" "$LEDGER"
      --archive --commit "$COMMIT" --tree "$TREE"
      --checkpoint-sha256 "$HEAD_PIN" --runtime-sha256 "$RUNTIME_PIN"
      --chromium-sha256 "$CHROMIUM_PIN")
"$PY" -I -B "${base[@]}" --require-bench-packages
```

The local check reads browser bytes and runs small Python metadata probes from the private directory before and after evidence checks. It reproduces the writer's environment, interpreter, installed distribution list and Git and Node identities. It checks the active versions with `importlib.metadata.version`. The writer sorts all installed labels, so changing the search order of duplicate distributions can otherwise leave the runtime hash unchanged. The strict flag requires Python 3.12, Playwright 1.56.0 and NumPy 2.2.6, the [browser bench versions](../.github/workflows/twin-qualification.yml). Without it the report still shows `localBenchPackageVersionsMatch`. A false value means a local history can have full script coverage while differing from that CI profile. Neither mode establishes package provenance, native library identity, the browser process used by a past test, or hosted CI status.

## Review a recovered history without installed tools

Use the same base arguments and a trusted Python 3.12 interpreter. This mode requires the same three external evidence pins. It skips Python tool probes and does not open Chromium. The report identifies `runtimeMode` as `historical-pins-only` and leaves the present package comparison null. It cannot be combined with `--require-bench-packages`.

```bash
"$PY" -I -B "${base[@]}" --detached
```

By default the exact final head must match, including for partial histories. If an interrupted job produced additional events after the latest independently retained checkpoint, supply that last known checkpoint and explicitly request `--inspect-tail`. This option works in both modes.

```bash
"$PY" -I -B "${base[@]}" --detached --inspect-tail
```

The entire chain must be valid and contain the known checkpoint. Only its confirmed prefix earns credit. Later events are counted in `unanchoredEvents` and an open tail is flagged separately. Even a tail containing all remaining passes cannot produce completion. The anchored pending index describes the claim open at the trusted checkpoint. It can differ from the last observed event. Consult the original execution records before using the normal writer to resume on the same host. Preserve failure evidence and start a separate history after any recorded source or runtime change.

## Link a separately audited routine candidate

Optionally supply the original one-line JSON and independently retained `summarySha256` from the [two-group Python audit](QUALIFICATION-AUDIT.md). Preserve the final newline and store that file outside both candidate and ledger. Its summary pin is the canonical digest defined by that auditor, distinct from a raw file digest.

```bash
"$PY" -I -B "${base[@]}" --detached \
  --routine-report "$ROUTINE_REPORT" --routine-summary-sha256 "$ROUTINE_PIN"
```

The report must come from the compatible trusted auditor and cover both completed groups with matching commit, tree, source and discovery digests. The checker compares suite and method counts, method IDs, permitted skips, separate group identities and totals. A hold or a pass from another revision cannot be combined. This link checks the supplied receipt only. The browser auditor never reads the two original Python histories or adds their passes to the browser count.

## Read the result

| Exit | Status | Interpretation |
| --- | --- | --- |
| 0 | `complete` | Every discovered routine browser script has one credited pass, no pending claim and no unconfirmed suffix. Review runtime mode and retries. |
| 2 | `partial` | Verified prefix or incomplete coverage. Check untouched, pending and unresolved work separately. |
| 1 | `hold` | Evidence is missing, conflicting, corrupted, incompatible or changed during review. No credit is reported. Investigate the fixed reason and preserve the source records. |

The counts `creditedSuites`, `neverAttempted`, `unresolvedSuites` and `pending` partition the routine denominator. A failed script with an open retry appears in pending. All earlier failures remain in `outcomes`. The unresolved indices and pending index use the zero-based order of the trusted discovery result's browser group. The list digest is `browserListSha256`. Use the same frozen candidate to resolve indices privately.

`recoveredOutcomes` counts prior unsuccessful attempts for scripts that eventually passed. A completed history with retries has `cleanFirstPass` false. An attempt without a recorded duration contributes to `untimedAttempts`, including an open claim. The sum `measuredAttemptMs` covers measured attempts only. Lost time, total campaign duration, CPU use and costs cannot be inferred. The output excludes machine paths, child messages, credentials and event rows. To verify `summarySha256`, remove that field and apply `qualification_resume.digest` to the remaining object. Keep the expected value separately.

A routine pass is a script completion record. It cannot establish every branch or assertion independently of the trusted writer. Scripts with optional branches count once for their routine path. No credit is given for external recordings, opt-in PostgreSQL paths or private options. The auditor grants no deployment, publication, access or release authorization. A locally rewritten history accompanied by substituted external pins cannot be detected by this procedure.

## Generated regression checks

```sh
python -I -B -m unittest discover -s tests -p test_browser_qualification_audit.py
```

The [fixtures](../tests/test_browser_qualification_audit.py) use a disposable tree, inert executable, metadata-only Python environment and generated event sequences. They exercise open attempts, earlier failures, active package order, stale checkpoints, source and runtime changes, missing suites, staging and locks, mixed candidate summaries and changes under an advisory lock. No live browser or private history is needed.
