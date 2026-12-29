# Resuming a browser review

A browser failure on a long test run should keep its original record. Use the [local operator](../scripts/browser_qualification.py) for a frozen candidate on a trusted Linux host with Playwright, NumPy, Node and one Chromium executable. It uses [routine discovery](CI-QUALIFICATION.md) and the same private history format as the [Python runner](QUALIFICATION-RESUME.md), with a separate schema, directory and executable fingerprint. The regular CI workflow can continue using its existing single command.

## Prepare the host

Use a clean Git checkout or unpack a trusted Git archive into an empty directory. No untracked files, generated previews, bytecode, virtual environment or dependency directory can be inside the checked source. Keep the environment, browser and private state elsewhere. Supply independently recorded complete commit and tree IDs. An archive can demonstrate agreement with the tree alone. Use a fresh, dedicated profile and temporary space. Standard browser tests use generated projects and loopback. Reserve the fixture ports for a single operator, without a live server.

Supply a canonical absolute path in `CHROMIUM_BIN`. If `CHROMIUM_EXECUTABLE` is set it must agree. The ledger binds the browser bytes and runtime including paths and package versions. Preserve the same settings when resuming. A browser binary hash does not identify all operating-system libraries. Maintain the host image separately. The scripts are trusted code. The runner cannot contain an untrusted candidate or attest to its assertions.

```bash
umask 077
mkdir -m 700 "$LEDGER"
export CHROMIUM_BIN
base=("$LEDGER" --commit "$COMMIT" --tree "$TREE")
python -I -B scripts/browser_qualification.py start "${base[@]}" \
  --max-suites 2 --max-seconds 600 --min-available-mib 2048 --min-free-mib 256
```

Include `--archive` in the base arguments for an extracted tree. Limits here are examples. Memory and free space checks precede each suite. Space is checked on the ledger filesystem and the temporary filesystem. These are admission checks only. Give the whole job an appropriate host resource budget and leave room for other processes. Individual suites have a 1,200-second maximum.

## Resume without changing the denominator

Keep the printed summary separate from the private ledger. Retain each `checkpointSha256` outside the operator’s write access. Resume requires an observed checkpoint from the same history. Verification requires the actual final checkpoint. An earlier matching prefix cannot establish completion.

```bash
python -I -B scripts/browser_qualification.py resume "${base[@]}" \
  --checkpoint-sha256 "$CHECKPOINT" --only tests/imagery-calibration-browser.py
python -I -B scripts/browser_qualification.py resume "${base[@]}" \
  --checkpoint-sha256 "$NEXT_CHECKPOINT" --max-suites 5
python -I -B scripts/browser_qualification.py verify "${base[@]}" \
  --checkpoint-sha256 "$FINAL_CHECKPOINT"
```

A selected script earns credit within the complete discovered group. It cannot shrink the denominator. Unattempted scripts precede retries on an unrestricted resume. Each passing script counts once. The child must return normally and write proof to the parent. Exiting early with status zero, timing out, failing a check, or leaving only an attempt record cannot earn credit. The next resume closes an abandoned attempt as interrupted after the writer lock becomes available. Earlier failed attempts remain in the summary even after a passing retry. Review the original failure before any release. If a source or runtime changes, preserve the previous history and start a new review.

The summary includes repository-relative fixture names and statuses. Child output, workstation paths and project contents stay out of the receipt. Use an isolated developer run of the same frozen fixture to diagnose a failure. Input-dependent, PostgreSQL and privately enabled paths require their own evidence. No private recording options are forwarded by this operator. Tests requiring a recording are excluded from routine discovery. A complete report alone cannot establish the optional fixture results, release approval, deployment, or access to participant data.

| Exit | Meaning |
| --- | --- |
| 0 | All routine scripts have a passing attempt for the same source and runtime. |
| 2 | Work paused or the requested verification covers an incomplete history. Check pending attempts, unverified paths and earlier failures. |
| 1 | The inputs, history or runtime could not be verified, or a full run ended with unresolved failures. |
