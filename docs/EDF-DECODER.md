# Operator check for a mixed-rate EDF replay

The [prospective plan](EDF-DECODER-PLAN.md) at `fe55d964d95f74723f251f18d9b77ab2bf1fa030` fixes one engineering comparison. It covers frames 975 through 3974 inclusive of two EEG leads and horizontal EOG on the native 100 Hz clock. The recording contains other channels at different rates. The decoder test keeps their contribution to the original file offsets and never resamples them.

## Before using recordings

Use a trusted offline Linux host with one available CPU, Python 3.12 and Node 24 on the path. The Python runner imports only standard-library modules and the existing release-index helper. There is no download option. The generated controls below exercise the current reader through a read-only descriptor, check the two calibration directions and test missing evidence, timing, paired denominators and ambiguous changes. They need no operator inputs.

```sh
set -eu
umask 077
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
export MALLOC_ARENA_MAX=2 UV_THREADPOOL_SIZE=1
taskset -c "$CPU" python -I -B tests/test_edf_decoder.py -v
```

Set `CPU` to a single allowed logical CPU. The runner streams each file checksum and reads one 6,000-byte block containing the first three channels from each of four records. The Node child receives only the verified PSG descriptor and selected calibration parameters over private process channels. Its reader has a cumulative 1 MiB slice budget including the second read, a 64 MiB V8 old-space limit and a 30-second process timeout per pair. The target for the two processes together is below 250 MiB resident memory. V8 old space alone cannot enforce a process-wide memory limit. Use host controls when a hard limit is required. No intermediate EDF is created. Do not execute `edf-decoder-audit.mjs` separately or retain its child output, which includes private per-recording comparisons.

## Independent opt-in run

Use only the approved [Sleep Telemetry inputs](SLEEP-TELEMETRY-VIEWER.md) already held locally. Set `CASSETTE` to the private folder containing the published `index` and `TELEMETRY` to the folder containing the 88 digest-named files. Both directories must have separate, absolute, canonical owner-only paths outside the repository. Use a fresh separate owner-only folder `PRIVATE` for results and errors. Keep sources unchanged and exclude concurrent writers. The checks detect many forms of drift. They cannot establish independent custody or permission to use the data.

From the same environment and checkout, execute twice. Preserve each first failure privately. Do not reuse an empty or partial output after a failed command.

```sh
set -euC
umask 077
for run in 1 2
do
  taskset -c "$CPU" python -I -B scripts/verify_edf_decoder.py "$CASSETTE" "$TELEMETRY" \
    > "$PRIVATE/decoder-$run.json" 2> "$PRIVATE/decoder-$run.err"
done
cmp "$PRIVATE/decoder-1.json" "$PRIVATE/decoder-2.json"
sha256sum "$PRIVATE/decoder-1.json"
```

The runner checks release checksums, pairing, the earlier viewer plan and the unchanged replay function. It also requires the range reader SHA-256 `433b85ad5474a58d5234cd6e98b1e4ecb42e5bf42bbf59ad5b9e653932412061`. The aggregate binds the verification scripts, source references and interpreter versions. Compare those identities to a separately reviewed checkout. Record timing and memory measurements independently of the deterministic JSON. Keep local paths out of any released evidence.

## Interpretation

Python reads signed native samples directly and computes its own physical values, time sequence and replay intervals. The two implementations must agree on all comparisons, including the first absolute maximum and every failure boundary. The exchange and sham each have 3,000 comparisons per recording. Delay and direct contrast have 2,999 because they skip the first frame. Restore rereads all 3,000 frames under the original settings. A successful operator command means the comparisons agreed. Read the separate counts of missed, ambiguous and distinguishable changes over the common 2,999 frames. Even perfect numerical agreement can accompany a flat signal with two missed changes.

Review the complete group report before sharing. Do not publish individual details, private comparison hashes, error logs or file paths. Count repeated passes once. These checks run browser algorithms under Node and cover a fixed segment of a previously used cohort. They cannot establish interactive behavior, actual equipment failures or clinical utility.

Uses information from Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/).
