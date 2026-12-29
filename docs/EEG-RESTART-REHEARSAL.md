# EEG checkpoint recovery rehearsal

**The two training paths delivered exactly the same selected model.**
On December 29, 2026, one uninterrupted 40-epoch EEG fit and a second
fit restarted after epoch 20 agreed on the selected epoch, binary64
validation loss, model-state digest and every byte of 21 saved tensors.
This was one pre-cue design slot on the existing development cohort.
The test used no holdout data.

## Observed recovery and verification

The supervisor started the new process 13.335 ms after observing the
pause process exit. It retained the next checkpoint at epoch 21,
66.245 seconds after the stop. The latter includes interpreter startup,
validation of the saved state, one new epoch and observation of the
completed snapshot. It is the time to first observed progress on this
machine. Neither duration includes waiting for an operator.

| Phase | Start UTC | Stop UTC | Elapsed s | Child CPU s | Peak KiB |
| --- | --- | --- | ---: | ---: | ---: |
| Continuous fit | 09:49:04.764 | 09:55:25.993 | 381.229 | 281.991 | 473,516 |
| First 20 epochs and pause | 09:55:26.010 | 09:58:20.145 | 174.134 | 134.489 | 544,860 |
| Resume through epoch 40 | 09:58:20.158 | 10:04:44.426 | 384.267 | 191.894 | 446,716 |
| Compare and replay both | 10:04:44.474 | 10:05:39.646 | 55.172 | 21.902 | 357,628 |
| Separate verification-only run | 10:05:41.784 | 10:07:32.956 | 111.173 | 34.848 | 340,716 |

The restarted path took 558.415 seconds including its automatic
handoff. The two paths ran sequentially on one logical CPU under
changing host load. They also differed in the work needed to write,
verify and resume checkpoints. A single comparison cannot isolate
restart overhead or predict the cost of a larger study.

The two validation readers recomputed the loss on the held inner
fold. For each saved fit, PyTorch differed from the recorded loss by
2.220446049250313e-16 and the independent NumPy implementation by
8.703987530722657e-10. Both met their respective tolerance. A separate
`--verify-only` process reread the retained evidence and reproduced
the complete summary, adding only its own timing.

Selection can precede a pause. The test establishes equality of the
selected deliverable, with separate evidence of resumed work. It does
not establish that every gradient, intermediate tensor or final-epoch
parameter was identical across paths. The verification reused the same
machine and participants. No clinical or transfer conclusion follows.

### Public record

The [aggregate](EEG-RESTART-REHEARSAL.json) preserves the exact
verification-only JSON. The local commit containing the frozen runner
is `16a533b84be7f1610e33018a9e7d4aa67fbeaba0`. Each process checked
its runner and source fingerprints against the original launch plan.

| Item | SHA-256 |
| --- | --- |
| Runner | `96e4d01ec27a9184655d2a8a41708394d330f76436ad1287a550b03ff4595adb` |
| Original output | `491ee456c0356974bd4b3457fba39cc78dec1e2226eecd376f24ed39a8bece05` |
| Published verification-only output | `bb76dc8c556a8d3b2e0fb88f2fa5932fbfad535281cf161af8527ff804ee15c4` |

Run the [public checks](../tests/test_eeg_restart_evidence.py) using
the Python standard library. They check the code commitments, recover
the original output digest after omitting the recheck timing, and
validate the checks and clock arithmetic. They require no research
inputs. A reader still needs the authorized private artifacts to
recompute the validation losses. Hashes cannot authenticate execution.

```sh
python3 -B -m unittest discover -s tests -p test_eeg_restart_evidence.py -v
```

## Fixed comparison

This engineering check asks whether stopping after a saved epoch and
resuming in a clean process reproduces the original uninterrupted fit
on the same host. The original [encoder protocol](EEG-ENCODER-PROTOCOL.md)
specifies the network, AdamW updates, randomization, folds and validation
criterion. Earlier [recovery reports](EVIDENCE-AUDIT.md) describe restored
inventories. Generated restart tests compare short blocks. This rehearsal
adds the uninterrupted 40-epoch control on the actual development split.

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
one-hour deadline. The training path maps the 69 MB input privately.
The original inventory checks also load it into memory. Reserve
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
