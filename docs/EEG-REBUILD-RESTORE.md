# Recovering a paused five-fold training workspace

The [local recovery drill](../scripts/eeg_rebuild_restore.py) checks
whether the current model selections, partial epochs, timing records
and development bindings survive an encrypted round trip. Run it with
all training schedulers paused. It needs the separately retained,
unchanged development archive. The [single-fit drill](EEG-RUN-RESTORE.md)
also includes the development archive and verifies a completed fit.

## Run on a trusted Linux CPU host

Use the [frozen training environment](EEG-DEVELOPMENT-REBUILD.md) with
cryptography 46.0.3 and one CPU. Supply the absolute path to the
development archive, all five fold directories under one work root,
and an empty, private scratch directory outside Git. Keep scratch,
reports and source data separate. Each input and its immediate private
directory must be owned by the current operator, with no group or public
access. Use private, encrypted storage appropriate for the source data.

```sh
umask 077
set -euC
taskset -c "$CPU" python -I -B scripts/eeg_rebuild_restore.py \
  "$DEV" "$WORK" "$SCRATCH" > "$PRIVATE/fold-restore.json"
```

Check the exit status first. A missing, zero-byte or incomplete result
cannot support a recovery claim. Verify that the scratch directory is
empty after a successful run. If the host or process failed, treat
any remaining scratch files as private incident material. An operating
system kill may prevent routine cleanup.

## What the drill verifies

1. Check the pinned software, model sources, version bindings and
   development tensor commitments. Take nonblocking exclusive locks
   on the workspace, folds and checkpoint directories, using the same
   lock mechanism as the training writer.
2. Inspect the exact checkpoint inventory and all retained timing
   receipts. Accept only the known source layout and at most 24 MiB of
   fold contents. Require observations in at least one fold. Preserve
   partial epochs and missing timings as recorded.
3. Create a temporary authenticated, encrypted copy using the installed
   AES-GCM implementation. Retain the key, nonce and exact file index
   only in the running process. A new directory receives the recovered
   files. The original workspace is never a restore target.
4. Compare every file, require distinct file identities and rerun the
   [progress reader](../scripts/eeg_development_progress.py) on the
   restored directories. Require the same aggregate bytes. Check
   stability of the restored and original inputs, the development
   archive and source bindings. Remove temporary output before printing
   a receipt.

The version 2 receipt binds the original, checked progress file by SHA-256
over all its bytes including the final newline. A change to a fold's
timing can change this digest without changing fit totals. The digest
inside the progress file covers a different message. Retain both.
Version 1 receipts lacked this binding and cannot substitute for version 2.
The new receipt uses integer microseconds for the five phases. Their
sum must equal the total. It also reports counts, process peak memory
and public source references. Keep it private until reviewed.
An operator may save progress inventories before and after the drill
and compare them. The inventory tool returns exit code 2 for a valid,
unfinished run. The drill itself returns 0 for a successful recovery
even when many fits remain.

No material is uploaded. The recovered copy and ephemeral key are
deliberately discarded. This measures a same-host recovery path. It
does not create an enduring backup, recover the development source
from a remote site, prove key custody, identify an independent
reviewer, train a model, verify selected losses or authorize evaluation.
The two-reader join and cohort checks remain separate requirements.

## Compare the three operator files

Keep the five writers paused and run the [progress inspector](EEG-DEVELOPMENT-PROGRESS.md)
immediately before and after the drill. With either an unfinished or a
finished workspace, both progress exports must be byte-identical. A
return code of 2 is valid for unfinished progress only. The drill must
return 0. Keep the exit codes separately.

Open **Research laboratories → Study inventory → Which paired starts remain?**
Choose the progress JSON from before the drill. Expand **Compare a recovery
drill with this snapshot**. Select the original version 2 receipt and the
second progress file. Select **Check recovery**. The client reconstructs
both progress reports and the expected receipt, including the exact
operator hashes, snapshot fingerprint, number of model files, timing
gaps and number of included records. Check both file digests against
the operator's independently recorded values. The worklist export still
contains planning information only. Clearing drill files keeps the first
input selected and removes the comparison.

Matching aggregates cannot establish who operated the host, when a file
was written, or whether two independent observations were made. Someone
could select the same progress file twice. Keep the two original runs,
execution logs and separate host evidence under the applicable controls.
