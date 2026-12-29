# EEG checkpoint recovery rehearsal

## Fixed comparison

This engineering check asks whether stopping after a saved epoch and
resuming in a clean process reproduces the original uninterrupted fit
on the same host. The original [encoder protocol](EEG-ENCODER-PROTOCOL.md)
specifies the network, AdamW updates, randomization, folds and validation
criterion. Earlier [recovery reports](EVIDENCE-AUDIT.md) describe restored
inventories. Generated restart tests compare short blocks. Neither supplies
the proposed uninterrupted 40-epoch control on the actual development split.

The slot is fixed before training. Use seed 6100, inner fold one, pre-cue
window and all 40 epochs. This is the scheduler's first untouched slot.
The development cache contains 2,692 trials from 60 people. Exactly 48
people with 2,154 trials contribute to parameter estimation. The other 12
with 538 trials contribute only to inner validation, with equal person
weight. Each epoch has 34 updates. Both windows are hashed to check the
existing cache commitment. Only pre-cue signals enter this fit. Do not
read any holdout or external trial arrays.

1. **Continuous.** Run the original `eeg_encoder.fit` directly, with no
   restart snapshots, through epoch 40. Persist only the selected numeric
   state in the private control directory.
2. **Interrupt.** In a fresh interpreter run `eeg_continue.execute` with
   a 20-epoch work budget and the original 40-epoch target. Check the
   sole pending slot, identity, CPU random state, optimizer counters
   and snapshot checksum. Retain the clean boundary using a hard link.
   Wait for that process to exit.
3. **Resume.** Start a new process. Require the same verified epoch-20
   snapshot before invoking the existing scheduler for the remaining
   20 epochs. Retain the first new snapshot observed by the supervisor
   after the writer's atomic replacement. Its actual epoch is checked
   separately. The final fit must be the only completed file in this arm.
4. **Verify.** In a fourth interpreter require identical selected epoch,
   binary64 validation loss, SHA-256 of all named model-state tensors and
   each tensor's bytes. Check both files with the existing fit audit.
   Independently replay both selected states on the same development
   validation fold with the original PyTorch inference and a separate
   float64 NumPy forward pass. The pre-existing absolute validation loss
   error limits are 1e-12 and 1e-6 respectively. The two arms must agree
   within each replay engine. Recheck both saved snapshots and the final
   states before returning a result.

The two paths cover **one** design slot. They contribute no independent
participants, study outcomes or extra completed fits to the original
100-slot study. A controlled boundary pause cannot establish recovery
from mid-write process failure, hardware damage, loss of a filesystem
or a different host. This rehearsal cannot explain differences between
the two [historical encoder evaluations](EEG-ENCODER-RESULTS.md).

## Run locally

Use Linux, CPython 3.12, NumPy 2.3.5, SciPy 1.17.0, MNE 1.10.2 and
PyTorch 2.8.0+cpu. Run the [generated tests](../tests/test_eeg_restart_rehearsal.py)
first. Use an existing uncompressed cache staged by
[eeg_training_cache.py](../scripts/eeg_training_cache.py). Set `PY`
to the trusted interpreter, `TRAINING` to its canonical absolute input
file path, `OUTPUT` to a **new** absolute directory path in operator
storage, and `CPU` to one available logical CPU. The input and its
directory must be private to the operator. All storage must be outside
the checkout on a filesystem supporting hard links and local locks.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
taskset -c "$CPU" "$PY" -B -m unittest discover -s tests -p test_eeg_restart_rehearsal.py -v
taskset -c "$CPU" "$PY" -I -B scripts/eeg_restart_rehearsal.py "$TRAINING" "$OUTPUT"
taskset -c "$CPU" "$PY" -I -B scripts/eeg_restart_rehearsal.py "$TRAINING" "$OUTPUT" --verify-only
```

The [supervisor](../scripts/eeg_restart_rehearsal.py) checks the original
training fingerprint and a commitment to 15 source files. It fixes one
CPU and numerical thread, uses isolated processes with restricted
environment variables, and rejects socket connection attempts in the
Python worker. Use a trusted local machine with no external network
access for the analysis. An RSS watchdog samples worker peak resident
memory and stops work at 900 MiB. It is a polling safeguard, so a hard
host allocation requires an external resource limit. Each phase has a
one-hour deadline. The 69 MB input is memory mapped privately. Reserve
at least 5 MiB for checkpoint and measurement files plus interpreter
scratch space.

The rehearsal creates its output directory once and refuses to replace
a previous run. Four phase receipts and the plan stay in it alongside
the two selected checkpoints and retained restart states. Keep the
weights, optimizer buffers, random state, exact epoch, loss, input paths
and per-fit digests private. A failed run may leave partial evidence.
Inspect it privately and use a new directory for a fresh rehearsal.

The final JSON on standard output omits fitted parameters, loss, selected
epoch, identifiers and state digests. It reports equality checks, absolute
replay errors, checkpoint boundaries and separate timings. The
`--verify-only` mode reads retained artifacts and repeats the verification
without retraining. It adds a separate recheck timing. Preserve the exact
runner and environment for this step.

## Timing definitions

- Start and stop are supervisor UTC clock readings. Each phase's elapsed
  milliseconds use the monotonic clock just before launch through observed
  child termination. This includes interpreter startup, import and exit,
  input verification and the work in that phase. The restart path also
  writes and validates epoch snapshots.
- CPU milliseconds are child user plus system CPU through the end of
  its work. Peak KiB is Linux process high-water RSS. Report peaks per
  phase. The four children do not run concurrently.
- Stop-to-launch measures the automated gap from seeing the interruption
  child exit to launching the resume process. Stop-to-observed-checkpoint
  includes process startup, validation and additional training. It ends
  when the supervisor retains the first observed replacement snapshot.
  The polling interval is approximately 50 ms. The observed epoch can be
  later than 21 under load. Neither interval measures staff response,
  queue latency or institutional downtime.
- A private timing record supports local comparison. The review cannot
  authenticate the operator's clock or prove that stored timing fields
  were untouched. A rerun validates retained numeric results independently
  of those clocks.
