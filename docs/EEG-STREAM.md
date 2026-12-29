# Streaming the EEGMMIDB reliability audit

Use [eeg_stream.py](../scripts/eeg_stream.py) to run the [reliability protocol](EEG-RELIABILITY-PLAN.md) with a sparse, read-only cache. The input must already contain the pinned PhysioNet `SHA256SUMS.txt`. The script never modifies the input directory. Only an explicit `--fetch` permits network access. Read the [study and data-use terms](EEG-RELIABILITY.md) before using an authorized private research volume.

## Run and resume

Use Linux with `memfd_create`, `/proc/self/fd`, writable `/dev/shm`, CPython 3.12 and the [reference dependencies](../scripts/requirements-transfer.txt). Choose two separate operator-owned directories outside the checkout, browser, shared folders and web roots. Both directories must be private with mode 0700. Use a **new dedicated directory** for counters. The script will create its final component when absent. Use a local filesystem that supports advisory directory locks, atomic rename and directory synchronization.

```sh
umask 077
export CACHE="$HOME/cerbro-reliability"
export STATE="$HOME/cerbro-stream-counters"
python -B scripts/eeg_stream.py "$CACHE" "$STATE" --scope imagery
python -B scripts/eeg_stream.py "$CACHE" "$STATE" --scope all --fetch
python -B scripts/eeg_stream.py "$CACHE" "$STATE" --scope all --verify-only
```

The first command can independently verify an existing complete imagery cache without downloading anything. It is optional. Run the second command directly for a sparse cache. Repeat the same command after an interruption. The state directory can be reused when expanding from imagery to all runs. For a bounded batch, append `--limit 20` to process up to 20 new recordings. Every incomplete scope exits nonzero, including intentional batch stops. An offline run processes any available recordings and retains the verified counters.

A successful invocation writes the requested audit summary as JSON on stdout and progress on stderr. A **zero exit code and a successful verification** are required before using the output. Each complete scope has two files in the state directory.

| File | Purpose |
| --- | --- |
| `imagery.mjs`, `all.mjs` | Aggregate only, in the exact `eeg-reliability-v1` module format of the original script |
| `imagery.audit.json`, `all.audit.json` | Streaming provenance with binding, aggregate and counter digests, source counts and coverage |

The provenance distinguishes EDFs first analyzed from cache and from verified transfers. Retries and subsequent verification passes never increase coverage. Keep the entire state private. Only reviewed aggregate modules and aggregate provenance are candidates for publication. Compare modules as bytes or parse their JSON payloads without executing them. Neither report is proof of a hardware fault, clinical validity or independent replication.

## What gets checked

1. The original [release reader](../scripts/motor_release.py) verifies the pinned index, layout, complete 109 × 14 inventory and unique recording digests. The stream binds counters to that ordered manifest, the protocol, script fingerprints, Python, NumPy, SciPy and MNE versions. It checks the original analysis script against SHA-256 `e3e89fe3118830175249e9ce4828dfe51524df4a6251ade1b6b81d5357bfc5aa`.
2. A present EDF must match its size bound and digest. A missing EDF can be read into memory through the existing [download and range checks](../scripts/physionet_ranges.py). A changed digest, invalid range or unexpected redirect stops processing. No credentials or alternative mirrors are used.
3. Every new file passes through the original [EDF parser, signal-quality counters and independent MNE check](../scripts/eeg_reliability.py). The original synchronized replay runs only on protocol runs 04 and 12. MNE requires a filename. The adapter gives it a private temporary symlink to an anonymous Linux memory file. No new EDF is saved to a filesystem. The file descriptor closes on success, failure or process exit. Operating-system swap and crash dumps are separate host controls. Use an approved host with these configured for the data.
4. The program reloads counters and sums in canonical participant and run order, preserving floating-point accumulation across interruptions. Every group must match the [independent inventory](../web/lib/eeg-reliability.mjs) for files, EDF bytes and scalar EEG samples. The 327-file imagery module must match the original module byte for byte, including versions, quality statistics, replay denominators and errors. Its pinned SHA-256 is `6c128b89a7e377498169936e8c23447d420be7af119ed6bb548d257e4f55670a`. This check gates the full report. Complete release coverage requires 1,526 files, 3,613,708,800 bytes and 1,780,056,064 samples. The imagery recordings are included in that total.
5. On restart, all stored counters must pass authentication, identity, schema and arithmetic checks. Locally retained source files for saved counters are hashed again. All complete reports and provenance are reconstructed and compared with any existing output. `--verify-only` requires all corresponding artifacts and performs no acquisition, repair or new analysis. A missing raw file need not be fetched again to check its authenticated counters. For independent signal-level replication, repeat the run into a new private state directory and compare the aggregate bytes.

## Storage and failure behavior

The runner uses one worker and sets numerical thread counts to one. RAM needs include one input of up to 5 MB, its in-memory MNE copy, decoder working arrays and compact counters. It never accumulates waveforms between recordings. Each private counter is capped at 4,096 bytes. The release therefore needs under 6.3 MB of counter payload, plus filesystem overhead, one small staging file and the aggregate artifacts.

An exclusive, nonblocking lease on the state directory prevents two runners from using it simultaneously. New files are staged with mode 0600, flushed, synchronized, atomically renamed and read back. A normal restart discards an interrupted staging file under the lease. The local HMAC-SHA256 key protects against accidental damage and mixing counters from different runs. It is stored beside the counters, so it cannot establish authenticity against an operator who controls that directory. Do not share, edit, replace or merge key or counter files.

An unexpected file, broken private permissions, changed binding, corrupted record, mismatched cached EDF or inconsistent report stops the run. Preserve the affected state for inspection. Use a fresh state directory after an intentional dependency or implementation change. Do not remove individual counters to make a mismatch disappear.

## Generated verification

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 \
  python -B -m unittest discover -s tests -p 'test_eeg_stream.py' -v
```

The tests construct a miniature EDF+C release with both native rates. They compare both scopes against the original full-cache MNE audit, then exercise transfer interruption, corruption, leases, atomic restart, replay accounting, read-only verification and failure cleanup. Generated tests contribute no human observations. The [completed release](EEG-RELIABILITY.md#verified-coverage) used 860 retained EDFs and 666 verified transfers. The [aggregate provenance](EEG-RELIABILITY-AUDIT.json) records both counts and the complete evidence digest.

Source credit goes to Gerwin Schalk (2009), [EEG Motor Movement/Imagery Dataset v1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, [ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/). See the [original attribution and study limitations](EEG-RELIABILITY.md#source-credit).
