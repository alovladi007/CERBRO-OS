# Recovering the complete single-slot EEG run

**All ten recovered files matched, and a fresh verification process
reproduced the published result.** The December 29, 2026 same-host
exercise took 50.396 seconds. The verification used only the recovered
copies of the inputs and fitted models. It trained zero additional
epochs. No retained backup or second host was tested.

Can the stored development input, selected models, resumable states and
verification records reproduce the [published restart result](EEG-RESTART-REHEARSAL.md)
from fresh files alone? The [local drill](../scripts/eeg_run_restore.py)
answers this question for the exact original run. The original receipts
include the first run's timing records. A different training run, even
one with identical selected parameters, has different timings and is
outside this check.

## Measured recovery

| Phase | Elapsed seconds |
| --- | ---: |
| Check inputs, archive and encrypt | 6.352 |
| Read back, restore and compare files | 3.836 |
| Replay the original verification | 36.588 |
| Recheck both file sets and remove temporary files | 3.619 |
| **Total from the supervisor clock** | **50.396** |

The nested verification worker took 35.835 seconds of the replay
interval, including 19.078 seconds of CPU time. Peak resident memory
was 401,236 KiB for that worker and 173,840 KiB for the restore
supervisor. Times round independently. The total starts after the
supervisor checks the environment and available storage. It does not
include interpreter startup for the restore command itself.

The [observed aggregate](EEG-RUN-RESTORE.json) preserves the exact
success output, SHA-256
`9584bf5c0e6231ee961fd65a623bc40d0b0b6951c375e0376434e47020437e80`.
The [runner](../scripts/eeg_run_restore.py) has SHA-256
`7a6d0dca9518c9fa3fe83bdfd30bc76f6620d59ae2addbef5f0048f098fedae6`
at commit `12cf0661dfc326268ddbb4e0d42793384a897b92`.
Both sets of files were stable at their comparison points, all
recovered files were distinct from the originals and the temporary
directory was removed. Independent operation and backup durability
remain unmeasured. A single observation sets no recovery time target.

## What is recovered

The fixed allowlist contains ten files.

* The development cache for 2,692 trials from the same 60 people.
* The original plan and four receipts for continuous training,
  interruption, resumption and verification.
* The retained epoch-20 state and the first observed replacement at
  epoch 21, including the optimizer and CPU random state.
* The two selected pre-cue checkpoints, one per training path, for
  the same seed, fold and study slot.

The drill uses no held-out or external trials. It neither fits a model
nor changes the original study. Passing it adds no participants, epochs,
design slots or prediction scores.

## Local procedure

Use an approved Linux host with no network access and the same pinned
environment as the [restart rehearsal](EEG-RESTART-REHEARSAL.md).
The release environment uses CPython 3.12.16, NumPy 2.3.5, SciPy 1.17.0,
MNE 1.10.2, PyTorch 2.8.0+cpu and PyCA cryptography 46.0.3. Choose one
available logical CPU. Stop all writers and preserve the original
inputs. Use the original training file, complete rehearsal directory
and an existing private scratch parent outside the checkout. Scratch
may share the training file's parent. Keep it outside the rehearsal
directory. Use canonical absolute paths, 0700 directories and private
regular files with a single hard link.

Allow at least 250 MiB free on the scratch filesystem plus headroom
for concurrent work. The in-memory archive is bounded at approximately
71 MiB. Its plaintext and ciphertext can coexist in memory. Also allow
for the [verification worker's](../scripts/eeg_restart_rehearsal.py)
separate peak. Use protected memory and local storage appropriate to
the source terms.

```sh
umask 077
taskset -c "$CPU" "$PY" -I -B scripts/eeg_run_restore.py "$TRAINING" "$ORIGINAL_RUN" "$SCRATCH"
```

The command requires no operator key, account or service. It emits a
group report on success. A nonzero exit, missing report or interrupted
check leaves recovery unverified. The script never replaces a prior
file or selects a newer checkpoint.

## How the comparison works

1. Acquire an exclusive advisory directory lock compatible with the
   original rehearsal. Check the runner, its 15 source commitments,
   interpreter and dependency versions, training-array fingerprint,
   exact plan and published public result. Inspect the full file list.
2. Stream each allowlisted member into an uncompressed in-memory ZIP.
   Record its hash, size, filesystem identity and timestamps privately.
   Use one AES-GCM operation from PyCA cryptography with a fresh 256-bit
   key and 96-bit nonce. Only the authenticated ciphertext is written
   as the temporary backup. The key and nonce stay in the supervisor.
3. Read that file back and authenticate it before creating a restore
   destination. Require exactly the ten fixed names in order and the
   expected metadata, lengths and byte digests. The code chooses every
   output path from its own fixed list. It never extracts arbitrary ZIP
   entries. Read the restored files again and compare them with the
   original digests. Require distinct filesystem objects for each pair.
4. Launch the unchanged `--verify-only` command in an isolated process.
   Its arguments contain only the restored input locations. The process
   rechecks both selected models, both resumable states and the original
   PyTorch and independent NumPy validation calculations. Remove only
   the new verification timing from the returned aggregate. Require the
   exact original SHA-256
   `491ee456c0356974bd4b3457fba39cc78dec1e2226eecd376f24ed39a8bece05`.
   The [published verification output](EEG-RESTART-REHEARSAL.json) and
   the source records must separately reproduce that same digest.
5. Re-read the original and recovered files. Compare hashes, file
   identities, lengths and change and modification times. Remove the
   temporary directory and confirm it is gone before reporting success.

The supervisor reports elapsed milliseconds using a monotonic clock.
The replay phase includes process startup, invocation of the original
verification supervisor, comparison and process exit. The nested
verification worker timing is a subset of that interval. The two peak
memory counters refer to separate processes and should not be added
to infer a simultaneous peak.

## Limits and operator responsibilities

This is a same-host readback test. The worker receives fresh file paths
and runs in a new process under the same local user. The host, installed
software and source checkout are shared. File checks establish observed
stability at the comparison points. They cannot rule out an unobserved
intervening change or authenticate an operator's clock.

No usable long-term backup is retained. Loss of the supervisor loses
the ephemeral key. A forced shutdown could also leave private recovered
files behind. Check the dedicated scratch location before reusing it.
Removing files cannot guarantee physical erasure. This test supplies
no evidence for independent backup retention, cross-account recovery,
a second operator, storage durability, key escrow, a new machine or a
clinical deployment. Those decisions remain with the institution.

## Generated tests

```sh
python3 -B -m unittest discover -s tests -p test_eeg_run_restore.py -v
python3 -B -m unittest discover -s tests -p test_operator_evidence.py -v
```

The [nine fixture tests](../tests/test_eeg_run_restore.py) use tiny
generated members and public aggregate controls only. They cover
authenticated readback, damage and wrong-key refusal, unsafe files,
unexpected members, exclusive creation, source change detection,
restored paths, cleanup, redaction and agreement with public digests.
They do not substitute for running the command on the original evidence.
