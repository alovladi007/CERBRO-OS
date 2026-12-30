# How much of a restored EEG cache can be verified?

The [offline inventory](../scripts/eeg_cache_recovery.py) counts intact, missing and rejected scoring inputs separately. Use it before spending time on a [two-pass cohort replay](EEG-COHORT-SESSION.md). It does not download data, unpack recordings onto disk, repair a cache, score a trial or train a model.

## Compare two local inventories

Open **Research laboratories → Study inventory → Review a restored cache** at `/app/#research-labs/study-inventory/cache`. Choose the current report and optionally the earlier report from the same process. Use the original sorted JSON with its final newline, up to 4 KiB each. The [browser reader](../web/lib/eeg-cache-review.mjs) checks every denominator and release fingerprint against the installed references, rejects inconsistent pilot overlap and independently computes whether the shared spatial comparator is present.

A positive change means the current report counted more verified files. It does not establish which files changed. Omitted sources have no change value. A complete set of external files still needs a complete PhysioNet cache. The pilot ZIP can corroborate release entries, but never counts as an extra recording. The comparison stays in the tab, outside study exports and project storage. **Clear reports** drops both selections and invalidates pending reads. This check cannot authenticate a report or inspect anything on disk.

## Pilot cross-check on December 30, 2026

All **24 archived EDF files** matched the entries for their exact names in the [PhysioNet release checksum list](https://physionet.org/files/eegmmidb/1.0.0/SHA256SUMS.txt). The downloaded list matched the existing SHA-256 pin `7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208`. The [pilot reader](../scripts/imagery_pilot_source.py) first verified the saved ZIP and its internal inventory. The new check then hashed each recording against the publisher's list. No new participant recordings were downloaded.

Two private scratch configurations were checked twice each in fresh processes. The two JSON outputs for each configuration matched byte for byte. Both returned exit code 2. The pilot copy was kept separate from each source directory.

| Source directory contents | Verified of 327 | Missing | Rejected | Matching pilot files absent from directory |
| --- | ---: | ---: | ---: | ---: |
| Release index alone | 0 | 327 | 0 | 24 |
| Index plus the 24 verified pilot EDFs | 24 | 303 | 0 | 0 |

The SHA-256 digests of standard output, including its final newline, were `8a2ed9145ad50f286d1c436b215e3fbeceea659fa2afd4697f2efa61cdd2a913` and `6ba33d0e1d4dc7ea590d0acfafe01e811e3f2a73ea8fb6fcbdf91993f0201f5e` in table order. The temporary copies were removed after the check. This verifies overlap for the [archived pilot](IMAGERY-PILOT-RESULTS.md). The counts describe these two directories only. They say nothing about the contents of another operator's backup. Neither Graz nor Cho was supplied. No new accuracy estimate follows from these checks.

## Full imagery and Graz inventories

A [separate replay later that day](EEG-REPLAY-DEC30.md) supplied the 327 original imagery recordings and all 18 Graz files. All 345 were verified and the pilot added zero recordings. Cho was omitted. The earlier 24-file result above describes a different directory.

## Repeat on authorized storage

Use Linux, CPython 3.12, NumPy, SciPy and cryptography in the existing research environment. Stop writers. Use trusted cache files from the original acquisition procedures. Use canonical absolute paths outside any Git checkout, operator-owned directories with mode 0700 and single-link regular files with mode 0600. Keep the directories separate. Store reports privately outside the scanned directories, with new filenames for every attempt.

```bash
umask 077
set -C
python -I -B scripts/eeg_cache_recovery.py "$PHYS" --kit "$PILOT_ZIP" > "$REPORTS/pilot-check.json"
```

The source directory must contain the original pinned SHA256SUMS.txt. The ZIP is optional and only checks overlap. To check restored external inputs, supply either or both of the corresponding directories.

```bash
python -I -B scripts/eeg_cache_recovery.py "$PHYS" --graz "$GRAZ" --cho "$CHO" > "$REPORTS/input-check.json"
```

- Exit 0 means that every requested group passed the recording checks. Omitted external groups remain unverified. Only groups listed in `completeInputs` have every recording prerequisite, including the shared PhysioNet spatial comparator. Run the [full input audit](EVIDENCE-AUDIT.md) and all development and cohort checks separately.
- Exit 2 gives partial counts. Restore missing positions from approved sources. Investigate rejected positions separately, preserving the failed copy. A damaged original EDF blocks fallback to a packed file. Packed files count once after reconstruction in memory and verification of the original digest. No entry in the ZIP can fill a gap or add another observation.
- Exit 1 withholds the report. Check paths, permissions, release index, optional pilot and whether the inventory changed during the scan. File and directory metadata checks detect common changes but cannot guarantee a snapshot against concurrent writers.

Only required positions are inspected. Extra files are outside scope. Graz uses the pinned 18 original MAT digests. Cho uses the 52 numeric reductions written by the original uncompressed NumPy cache writer and checks their typed array digests. A repackaged archive can fail the layout check. The original Cho MAT bytes and excluded channels cannot be verified from those reductions. Generated tests for both external paths are in [the recovery suite](../tests/test_eeg_cache_recovery.py).

See [source terms and attribution](EEG-TRANSFER-RESULTS.md) and [Cho study](CHO-TRANSFER-PROTOCOL.md). The pilot uses Gerwin Schalk (2009), [PhysioNet EEG Motor Movement/Imagery Dataset v1.0.0](https://doi.org/10.13026/C28G6P), ODC-By 1.0. A digest match cannot establish permission to reuse data or who produced a backup.
