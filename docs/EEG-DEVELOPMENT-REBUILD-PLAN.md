# Full development-only rebuild on Python 3.12

Freeze before starting these 100 fits. Repeat the [existing encoder protocol](EEG-ENCODER-PROTOCOL.md) on the pinned development cache already recreated from EEGMMIDB. This is a reproducibility exercise on the same trials. The two earlier 100-fit publications and the single-slot recovery exercise stay separate. Do not pool their saved fits or participant counts.

## Inputs and scheduler

- Use the verified 2,692 trials from the same 60 development participants. Require ordered array digest `0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf`, the release software versions and the 15-source implementation fingerprint in [the recovery supervisor](../scripts/eeg_restart_rehearsal.py). No holdout inputs, online requests, imported model files or previous-run checkpoints.
- Start five new private fold directories. Each has its own lock. A fold includes both windows for each of its ten assigned seeds. Use 6100–6109 through 6140–6149, with 40 epochs per window and the original within-development model selection. Retain the original checkpoint and validation methods. No changes to optimizer, preprocessing, selection, or subject assignment. No training outcome changes concurrency or priority. Allow concurrent single-threaded CPU processes as resources permit.
- Record completed windows, saved epochs, elapsed time, CPU time, software and peak process RSS. A block may pause on an epoch boundary. Resume only with verified checkpoints from this same rebuild and preserve all completion records. A truncated file, a changed implementation or any conflict stops that fold. Keep tensors, individual loss values and detailed operator logs outside Git.
- A complete rebuild requires exactly 50 distinct starts in each window and ten matched pairs per fold, for 4,000 training epochs. Retain all valid slots even if the time budget expires, report missing or partial slots explicitly, and avoid all efficacy estimates from incomplete training.

## Evaluation gates

Audit the five private roots separately and jointly. Collect into a fresh private directory without overwriting originals. Recompute validation loss on every selected fit using both frozen readers, with absolute tolerances 1e-12 for PyTorch and 1e-6 for NumPy. Compare the independently trained pre-cue 6100 selection against the [earlier single-slot rehearsal](EEG-RESTART-REHEARSAL.md), including epoch, stored loss and all 21 tensors. Report a discrepancy without replacing a fit. Keep environment effects and between-run variability explicit.

Do not open held-out recordings for this run until all fitted-state, loss-replay and selection checks pass. Report availability for each evaluation cohort separately. Any subsequent test scoring must preserve the original frozen comparison, including matched spatial-model trials and participant resampling. The earlier studies have already exposed the aggregate outcome. A new execution is not a prospective test on unfamiliar data. Never change selection in response to the published results. No clinical or new-site conclusion can be drawn from a training rebuild.
