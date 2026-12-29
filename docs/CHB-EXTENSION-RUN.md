# Replaying the eligible CHB-MIT recordings

Use the [extension protocol](CHB-EXTENSION-PLAN.md) frozen in commit `1e8622a03f89f05bc1a4d653814cd57bc57a0686`. This study extends the original held-out sample. It adds monitoring time from the same 15 participants. Interpret any results as retrospective signal engineering. The software has no clinical use or live alerts.

## Inputs and access

Use Guttag J (2010), [CHB-MIT Scalp EEG Database v1.0.0](https://doi.org/10.13026/C2K01R), PhysioNet, under [ODC-By 1.0](https://physionet.org/content/chbmit/view-license/1.0.0/). See [Shoeb (2009)](https://hdl.handle.net/1721.1/54669) and [Pollard et al. (2026)](https://doi.org/10.1038/s44360-026-00096-z). No endorsement is implied. Respect privacy and the release conditions. Never attempt reidentification.

1. Complete the [original benchmark](CHB-SIGNAL-RUN.md) with its text inventory, 44 private receipts and locked threshold. Retain those directories unmodified. Use the same interpreter and dependencies, including Python 3.12.16, NumPy 2.3.5 and Node 24.24.0. The CLI checks source hashes and software versions. Use Linux and LF file endings.
2. Choose a restricted directory outside the checkout for the new receipts. Keep the three directories distinct and non-nested. Keep all private records out of shared folders, browsers, logs intended for publication and synced account data. Use private temporary storage for the waveform in progress. Up to two waveforms can be open, with a maximum of 256 MiB each, in addition to decoding working memory. A full replay involves tens of GB of incoming data.
3. The offline check recomputes the existing published aggregate and requires an exact match before accepting any of the 30 original evaluation receipts. The other 14 receipts concern development only. Missing, changed or additional files in the extension directory require investigation. Do not delete the originals or accept a recomputed threshold.

## Acquisition

Run from the repository root in an authorized workspace. Set `PRIVATE` to the same private directory used for the original benchmark.

```sh
umask 077
: "${PRIVATE:?choose an existing private directory}"
mkdir -m 700 -p "$PRIVATE/chb-extension" "$PRIVATE/chb-temp"
export TMPDIR="$PRIVATE/chb-temp"
python -B scripts/chb_extension.py "$PRIVATE/chb-text" "$PRIVATE/chb-signal" "$PRIVATE/chb-extension"
```

An incomplete but valid inventory returns status 2 with a JSON coverage line. An invocation with invalid CLI arguments can also return 2 with an explanatory error and no valid coverage. Other failures may stop before any output. Inspect the exit status, evidence and error log together. The default operation never requests a recording.

For an authorized transfer, run the following command. Use one worker on a host with limited resources. A limit counts new attempts, including failed transfers.

```sh
python -B scripts/chb_extension.py "$PRIVATE/chb-text" "$PRIVATE/chb-signal" "$PRIVATE/chb-extension" --fetch --workers 1 --limit 3
```

To continue, repeat with the same paths. Omit `--limit` for the rest of the inventory. An optional `--stop-utc` accepts an absolute UTC time in `YYYY-MM-DDTHH:MM:SSZ` form. No new objects start after that deadline. A running object can still finish. Do not start a second writer. Acquisition uses an exclusive directory lock, temporary unlinked waveforms and durable per-file receipts. A restaged check verifies every receipt, the detector version, the original calibration and source metadata. A hard stop between linking and closing a receipt may leave a temporary entry. Preserve a copy and investigate any unexpected entry before restarting.

The progress log counts measured channel samples, verified EDF bytes and coverage. Keep error positions private. A failed transfer generates no receipt and can be retried. An input conflict stays unresolved unless the source and method can be reconciled under the same protocol. A digest confirms content consistency. It cannot establish that an operator or input source is trustworthy.

## Offline analysis

After the writer releases the directory lock, replay the aggregate from local evidence. This step rechecks both the earlier benchmark and new receipts. It does not download or rescore waveforms.

```sh
python -B scripts/chb_extension_export.py "$PRIVATE/chb-text" "$PRIVATE/chb-signal" "$PRIVATE/chb-extension" > "$PRIVATE/chb-review.json"
```

The default prints only coverage until completion and then the full group aggregate. A private preview with `--private-interim` includes verified counts and identification bounds. Missing positive files block estimated sensitivity and delay. Missing negative files block the background rate. Any missing file blocks the overall false-alarm rate. All incomplete previews return 2. Keep them private because subtracting successive snapshots can reveal information about a single recording. No participant identifiers, event lists or source paths belong in a public aggregate.

Compare two final exports byte for byte. Review discrepancies, original inclusion, exposure and signed delays before releasing one aggregate. Receipts are bound to the release and the method, including the acquisition script. The operator can reproduce the result offline from receipts or make an independent clean replay in a separate directory with the same inputs and pinned software. A replay with the same participants adds no evidence of transport to a new site.

## Technical exclusions

The [separate coverage audit](CHB-COVERAGE-PLAN.md) can confirm an unsupported montage after the main writer has finished and transient transfers have been retried. Do not use this step instead of regular signal acquisition. In default offline mode it reads only the private receipts, text and verified source index. Explicit acquisition retrieves unscored objects again for a header-only review. It neither evaluates the detector nor supplies missing alarms. The coverage directory must be private, empty on first run and separate from the other three.

```sh
umask 077
mkdir -m 700 -p "$PRIVATE/chb-headers"
python -B scripts/chb_coverage.py "$PRIVATE/chb-text" "$PRIVATE/chb-signal" "$PRIVATE/chb-extension" "$PRIVATE/chb-headers" --fetch
python -B scripts/chb_coverage.py "$PRIVATE/chb-text" "$PRIVATE/chb-signal" "$PRIVATE/chb-extension" "$PRIVATE/chb-headers" --private-report > "$PRIVATE/chb-coverage.json"
```

A status of 2 still indicates incomplete signal evaluation, even with zero unresolved headers. A confirmed montage exclusion is a verified technical limitation. An unresolved file can reflect transport failure, clock or marker problems, an unexpected parse error or a file still eligible for regular processing. Investigate unresolved inputs separately. Never move a header receipt into the scored directory. If scoring later succeeds, preserve the original audit separately and start a fresh coverage directory. A private report can contain bounds even when its point estimates are unavailable.

The primary study requires recordings with enough distinct derivations. Its numerical criteria remain unchanged. The arithmetic bounds cover only the possible count range given measured duration and alarm spacing. They are not clinical rates, imputations, confidence intervals or evidence of operation on a different montage.
