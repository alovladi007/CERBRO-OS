# Independent Node qualification handoff

A second reviewer can use the [offline auditor](../scripts/node_qualification_audit.py) on a recovered [Node qualification history](NODE-QUALIFICATION.md). Each invocation reads one frozen source and one ledger. It checks the complete inventory, attempts and retained TAP counts without executing candidate code. It never starts Node, a browser or PostgreSQL, reads a Walking recording, installs dependencies or repairs evidence.

## What to retain

- Preserve the original source including executable bits. Independently retain the full commit and tree IDs, the writer's `sourceSha256` and `runtimeSha256`, and each trusted `checkpointSha256`. The preview's `initialCheckpointSha256` identifies the empty history. Obtain these through a separately controlled record. Values copied from the restored ledger cannot detect substitution of that ledger.
- Use a reviewed tool checkout separate from the candidate and a trusted offline Linux Python 3.12 environment. The auditor fingerprints the original writer, TAP parser, discovery, resume and Python audit modules in the tool checkout. Together they must match the history's `runnerSha256`. The candidate can predate those tools. Keep a copy of the exact tools and auditor for later review.
- Stop writers. Preserve the original and inspect a private canonical directory outside both checkouts, mode 0700, owned by the reviewer. It must contain only the reviewer's single-link, mode 0600 `qualification.json`. Keep reports, trusted pins and any dependencies elsewhere. An occupied lock, staging file or unexplained change during inspection triggers a hold.
- Optionally keep the writer's preview or final report as its original single sorted JSON line including the final LF. Keep its **raw file SHA-256** separately. This supports reporting the exact enabled prerequisites. The ledger contains an opaque runtime fingerprint and no plaintext list of switches.

## Run a read-only review

Use absolute canonical paths. Supply `--archive` only for an unchanged extraction with no Git metadata. Independently check the commit-to-tree mapping for an archive. For a clean Git checkout omit that option. Local Git then verifies HEAD and the tree. The auditor hashes the whole source twice, compares discovery against an independent file inventory under tests and integrations, and verifies the ledger's exact binding. It locks and rereads the state without writing to it.

```bash
umask 077
base=("$TRUSTED/scripts/node_qualification_audit.py" "$SOURCE" "$STATE"
      --archive --commit "$COMMIT" --tree "$TREE"
      --source-sha256 "$SOURCE_PIN" --runtime-sha256 "$RUNTIME_PIN"
      --checkpoint-sha256 "$HEAD_PIN")
"$PY" -I -B "${base[@]}"
```

For a final gate, include a previously trusted **different, earlier** checkpoint from the same history if one is available. The checker requires that exact prefix. Add the optional receipt pair only when independently retained. Save the output outside the ledger and candidate.

```bash
"$PY" -I -B "${base[@]}" --require-complete \
  --prior-checkpoint-sha256 "$EARLIER_PIN" \
  --receipt "$ORIGINAL_REPORT" --receipt-sha256 "$REPORT_FILE_PIN"
```

A preview must match the source, runner, runtime, file inventory, gate counts and initial checkpoint. An execution report must also match every cumulative counter and the exact checkpoint being credited. Any start in a file blocked by the reported prerequisites triggers a hold. A filtered batch never reduces the discovery denominator. The report cannot reconstruct a filtered batch's chosen names from its digest. A receipt showing static checks enabled can accompany an extracted copy of a previously verified Git run.

If a process died after the latest independently retained head, use that head as `HEAD_PIN` and explicitly inspect the suffix.

```bash
"$PY" -I -B "${base[@]}" --inspect-tail --require-complete
```

The default requires the exact final head. With `--inspect-tail` the whole chain is validated and any recorded `changed` outcome still blocks the audit. Only the confirmed prefix earns credit. The suffix contributes to `unconfirmedEvents` alone, even if it contains passes. The open claim count describes the anchored prefix. Use the original operator and independent operational records to investigate pending work and recover safely.

| Status | Exit | Interpretation |
| --- | --- | --- |
| `complete` | 0 | Every discovered Node file passed in this history. No unconfirmed suffix remains. Review previous failures. |
| `partial` | 0 by default, 2 with `--require-complete` | A valid incomplete history or anchored prefix. Use the explicit gate for automation. |
| `hold` | 1 | A fixed reason identifies the failed check. No summary digest or credit is issued. Preserve the evidence. |

## Hand off one aggregate per candidate

After disclosure review, retain the single JSON summary and its independently stored `summarySha256`. Recompute that digest with `qualification_resume.digest` on the parsed object after removing `summarySha256`. This is a canonical object digest. The auditor emits no file names, suite titles, timestamps, machine paths, environment values, raw TAP or event rows. Runtime hashes can link runs on one machine. Preserve the underlying ledgers and receipts privately.

Keep a separate row for each candidate, runtime, runner and checkpoint. Useful handoff columns are `candidateSha256`, `runtimeSha256`, `runnerSha256`, `coverage.checkpointSha256`, `status`, `coverage.creditedFiles`, `coverage.files`, `coverage.retries` and `summarySha256`. A digest alone cannot authenticate the operator or establish when a run occurred.

- `candidateSha256` covers the exact commit, tree, source manifest and discovery digest. Compare the entire `candidate` object when associating [Python](QUALIFICATION-AUDIT.md) or [browser](BROWSER-QUALIFICATION-AUDIT.md) summaries. Matching Node file lists or equal pass counts cannot bridge a changed release. Never add counts across candidates, parallel ledgers or repeated checkpoints. Keep superseded summaries for audit.
- `creditedFiles`, `neverAttempted`, `pending` and `unresolvedFiles` partition the full file count. `prerequisites` gives files, attempts by distinct file and credited files for PostgreSQL, static rollback and Walking. Without a pinned writer receipt, `blockedFiles`, `blockedByGate` and `enabledGates` remain null. An untouched file alone says nothing about operator access.
- A credited pass requires the original writer's strict TAP gate with zero skips and TODOs. `creditedTapSkips` is therefore zero. Individual skip counts in rejected attempts were never stored and `rejectedAttemptSkips` is null. An `invalid-tap` outcome can have several causes. Conditional tests that never registered cannot be inferred.
- `outcomes` retains every finished attempt. `recoveredOutcomes` counts earlier unsuccessful attempts on files that eventually passed. `unresolvedOutcomes` counts the last failed outcomes on files without an open retry. `cleanFirstPass` stays false after a retry. `measuredAttemptMs` excludes unknown durations. Check `untimedAttempts` before interpreting it.

This review matches historical runtime fingerprints. It does not inspect the present machine's binaries or reparse discarded TAP. To recheck the installed environment, use the original writer's `verify` in the approved environment. No audit grants release approval, resource access, scientific validation or credit for other workflows.

## Lightweight generated controls

```sh
python -I -B -m unittest discover -s tests -p test_node_qualification_audit.py
```

The [tests](../tests/test_node_qualification_audit.py) use tiny generated Git trees, inert scripts and constructed histories. They cover omitted files, candidate substitution, stale heads, interrupted claims, inconsistent receipts, changed evidence, repeated credit and impossible TAP claims. They never qualify an actual release.
