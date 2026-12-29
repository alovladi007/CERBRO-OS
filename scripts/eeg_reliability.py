"""Read one verified EEGMMIDB recording at a time and audit synchronized signal replay."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile, TemporaryDirectory

import numpy as np

import motor_release
import physionet_fetch as source
import physionet_ranges as ranges
from physionet_fetch import ensure

PROTOCOL = "cdc3da6a38cccd5ef232b1c7391f41603b5a4868"
GROUPS = {
    "baseline": (1, 2),
    "unilateralExecution": (3, 7, 11),
    "unilateralImagery": (4, 8, 12),
    "bilateralExecution": (5, 9, 13),
    "bilateralImagery": (6, 10, 14),
}
PICKS = ("C3", "FC3", "CP3", "C1", "C5", "C4", "FC4", "CP4", "C2", "C6")
MAX_LAG = 8
LAGS = tuple(range(-MAX_LAG, MAX_LAG + 1))


@dataclass(frozen=True)
class Recording:
    names: tuple[str, ...]
    digital: np.ndarray  # one-second record × channel × native sample
    minimum: np.ndarray
    maximum: np.ndarray
    clock_ok: bool

    @property
    def rate(self):
        return self.digital.shape[-1]


def parse(data):
    """Strict release-specific reader. Require unity conversion from digital counts to µV."""
    offset = 256 * 66
    ensure(len(data) >= offset and data[:8].strip() == b"0" and int(data[184:192]) == offset
           and data[192:197] == b"EDF+C" and float(data[244:252]) == 1
           and int(data[252:256]) == 65, "Unsupported continuous EEG header")
    seconds = int(data[236:244])

    def fields(column, width=8):
        start = 256 + 65 * column
        return [data[i:i+width].strip() for i in range(start, start + 65 * width, width)]

    labels = fields(0, 16)
    names = tuple(label.decode("ascii").upper().rstrip(".") for label in labels[:-1])
    ensure(labels[-1] == b"EDF Annotations" and len(set(names)) == 64 and all(names)
           and set(PICKS) <= set(names), "Unexpected channel map")
    ensure(set(fields(96)[:-1]) == {b"uV"}, "Unexpected signal units")
    low, high = (np.array(fields(c)[:-1], dtype=np.int32) for c in (120, 128))
    ensure(np.all((-32768 <= low) & (low < high) & (high <= 32767))
           and np.array_equal(np.array(fields(104)[:-1], dtype=float), low)
           and np.array_equal(np.array(fields(112)[:-1], dtype=float), high),
           "Unexpected signal calibration")
    sizes = list(map(int, fields(216)))
    rate, width = sizes[0], sum(sizes)
    ensure(rate in (128, 160) and sizes[:-1] == [rate] * 64 and sizes[-1] >= 4
           and seconds > 0 and len(data) == offset + seconds * width * 2,
           "Invalid sampling rate or payload length")
    block = np.frombuffer(data, dtype="<i2", offset=offset).reshape(seconds, width)
    digital = block[:, :64*rate].reshape(seconds, 64, rate)
    for i in range(seconds):
        pos = offset + 2 * (i * width + 64 * rate)
        time = re.match(rb"([+-][0-9]+(?:\.[0-9]+)?)\x14\x14\x00",
                        data[pos:pos+min(32, sizes[-1]*2)])
        if not time or float(time[1]) != i:
            return Recording(names, digital, low, high, False)
    return Recording(names, digital, low, high, True)


def quality(recording):
    """Descriptive channel-second flags on raw data, without filtering or resampling."""
    data = recording.digital
    lo = recording.minimum[None, :, None]
    hi = recording.maximum[None, :, None]
    outside = (data < lo) | (data > hi)
    endpoints = (data == lo) | (data == hi)
    rails = (endpoints | outside).any(axis=-1)
    span = data.max(axis=-1).astype(np.int32) - data.min(axis=-1)
    flat, large = span == 0, span > 300
    return dict(
        files=1, seconds=len(data), samples=data.size, channelSeconds=span.size,
        hz128Files=int(recording.rate == 128), hz160Files=int(recording.rate == 160),
        hz128Seconds=len(data) if recording.rate == 128 else 0,
        hz160Seconds=len(data) if recording.rate == 160 else 0,
        clockFailures=int(not recording.clock_ok), flatChannelSeconds=int(flat.sum()),
        allFlatSeconds=int(flat.all(axis=1).sum()), railChannelSeconds=int(rails.sum()),
        railSamples=int(endpoints.sum()), outOfRangeSamples=int(outside.sum()),
        largeChannelSeconds=int(large.sum()), flaggedSeconds=int((flat | rails | large).any(axis=1).sum()),
    )


def _normalize(x):
    centered = x - x.mean(axis=1, keepdims=True)
    norm = np.linalg.norm(centered, axis=1, keepdims=True)
    return centered / np.where(norm > 0, norm, 1)


def match(reference, candidate):
    """Infer (source index, lag) per input, with None for weak or conflicting evidence."""
    x, y = np.asarray(reference, dtype=float), np.asarray(candidate, dtype=float)
    ensure(x.ndim == 2 and x.shape == y.shape and x.shape[0] > 0
           and x.shape[1] > 2 * MAX_LAG + 3 and np.isfinite(x).all() and np.isfinite(y).all(),
           "Invalid synchronized input")
    dx = np.diff(x)
    inner = _normalize(np.diff(y)[:, MAX_LAG:-MAX_LAG])
    scores = np.stack([
        inner @ _normalize(dx[:, MAX_LAG-d:dx.shape[1]-MAX_LAG-d]).T
        for d in LAGS
    ], axis=-1).reshape(len(x), -1)
    tentative = []
    for row in scores:
        second, best = np.partition(row, -2)[-2:]
        source_index, lag_index = divmod(int(row.argmax()), len(LAGS))
        tentative.append((source_index, LAGS[lag_index]) if best >= .80 and best-second >= .05 else None)
    claims = Counter(item[0] for item in tentative if item)
    return [item if item and claims[item[0]] == 1 else None for item in tentative]


def aligned(candidate, mapping):
    """Reorder the synchronized candidate on a common, non-wrapping interior interval."""
    ensure(len(mapping) == len(candidate) and all(mapping)
           and {item[0] for item in mapping} == set(range(len(candidate)))
           and all(item[1] in LAGS for item in mapping), "Unresolved routing")
    out = np.empty_like(candidate[:, MAX_LAG:-MAX_LAG])
    for channel, (origin, lag) in enumerate(mapping):
        out[origin] = candidate[channel, MAX_LAG+lag:candidate.shape[1]-MAX_LAG+lag]
    return out


def replay(recording, digest):
    if not recording.clock_ok or len(recording.digital) < 36:
        return dict(skipped=1)
    # Preserve five preceding samples so that the simulated delay does not wrap.
    order = [recording.names.index(c) for c in PICKS]
    x = recording.digital[19:36, order].transpose(1, 0, 2).reshape(len(PICKS), -1).astype(float)
    ref = x[:, recording.rate:]
    routed = ref.copy()
    routed[[0, 5]] = ref[[5, 0]]
    routed[1] = x[1, recording.rate-5:-5]
    gain = np.linspace(.98, 1.02, len(x))[:, None]
    offset = np.linspace(-3, 3, len(x))[:, None]
    rng = np.random.default_rng(int(digest, 16))
    fault = gain * routed + offset + rng.normal(size=ref.shape)
    control = gain * ref + offset + rng.normal(size=ref.shape)
    detected, clean = match(ref, fault), match(ref, control)
    swap = detected[0] == (5, 0) and detected[5] == (0, 0)
    delay = detected[1] == (1, 5)
    exact = swap and delay and all(item == (i, 0) for i, item in enumerate(detected) if i not in (0, 1, 5))
    result = dict(
        recordings=1, controls=1, swapsDetected=int(swap), swapMisses=int(not swap),
        delaysDetected=int(delay), delayMisses=int(not delay), exactRecoveries=int(exact),
        falseAlarms=int(any(item and item != (i, 0) for i, item in enumerate(clean))),
        abstentions=int(None in clean), faultAbstentions=int(None in detected),
    )
    if all(detected):
        truth = ref[:, MAX_LAG:-MAX_LAG]
        result.update(correctedRecordings=1,
                      rawError=float(np.sqrt(np.mean((truth-fault[:, MAX_LAG:-MAX_LAG])**2))),
                      correctedError=float(np.sqrt(np.mean((truth-aligned(fault, detected))**2))))
    return result


def summarize_replays(outcomes):
    row = {key: outcomes[key] for key in (
        "recordings", "controls", "swapsDetected", "swapMisses", "delaysDetected", "delayMisses",
        "falseAlarms", "abstentions", "faultAbstentions", "exactRecoveries", "skipped", "correctedRecordings"
    )}
    n = outcomes["correctedRecordings"]
    for kind in ("raw", "corrected"):
        row[kind+"RmseUv"] = round(outcomes[kind+"Error"] / n, 6) if n else None
    return row


def check_mne(data, recording, folder):
    """Compare all calibrated EEG values with MNE's independent EDF implementation."""
    import mne

    path = folder / "verified.edf"
    with path.open("xb") as f:
        f.write(data)
    try:
        edf = mne.io.read_raw_edf(path, preload=True, verbose="ERROR")
        names = tuple(label.upper().rstrip(".") for label in edf.ch_names)
        x = edf.get_data(units="uV")
        expected = recording.digital.transpose(1, 0, 2).reshape(len(names), -1)
        ensure(names == recording.names and edf.info["sfreq"] == recording.rate
               and x.shape == expected.shape and np.allclose(x, expected, rtol=0, atol=1e-8),
               "EDF signal cross-check failed")
    finally:
        path.unlink()


def selected(root, scope):
    ensure(scope in ("all", "imagery"), "Unknown scope")
    checks = motor_release.release(root)
    names = motor_release.NAMES if scope == "all" else source.IMAGERY
    return {name: checks[name] for name in names}


def download(name, digest, *, opener=None):
    """Resume short publisher responses in memory. A changed digest stops the run."""
    ensure(name in motor_release.NAMES, "Unexpected recording")
    url = ranges.BASE + "eegmmidb/1.0.0/" + name[:4] + "/" + name
    return ranges.read_verified(url, digest, source.LIMIT, opener)


def retrieve(root, name, digest):
    path = root / name
    if not path.exists() and not path.is_symlink():
        data = download(name, digest)
        with NamedTemporaryFile(dir=root) as temp:
            temp.write(data)
            temp.flush()
            try:
                os.link(temp.name, path)
            except FileExistsError:
                pass  # A parallel download won the race. Verify its bytes below.
    source.verified(path, digest)


def fetch(root, scope, workers):
    root.mkdir(mode=0o700, exist_ok=True)
    root = source.private(root)
    source.retrieve(root, source.INDEX, source.PIN)
    checks = selected(root, scope)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        jobs = [pool.submit(retrieve, root, name, digest) for name, digest in checks.items()]
        failures = 0
        for i, job in enumerate(jobs, 1):
            failures += int(job.exception() is not None)
            if i % 50 == 0 or i == len(jobs):
                print(f"{i} downloads checked, {failures} failed", file=sys.stderr, flush=True)
    ensure(not failures, "Incomplete release. Inspect the private directory and retry.")


def audit(root, scope, cross_check=False):
    root = source.private(root)
    checks = selected(root, scope)
    totals = Counter()
    groups = {}
    outcomes = {4: Counter(), 12: Counter()}
    with TemporaryDirectory(dir=root) as temp:
        for i, (name, digest) in enumerate(checks.items(), 1):
            run = int(name[5:7])
            group = next(label for label, runs in GROUPS.items() if run in runs)
            data = source.verified(root / name, digest)
            recording = parse(data)
            if cross_check:
                check_mne(data, recording, Path(temp))
            row = dict(quality(recording), bytes=len(data))
            totals.update(row)
            groups.setdefault(group, Counter()).update(row)
            if run in outcomes:
                outcomes[run].update(replay(recording, digest))
            if i % 50 == 0 or i == len(checks):
                print(f"Verified and analyzed {i}/{len(checks)} files", file=sys.stderr, flush=True)
    people = len({name[:4] for name in checks})
    totals["participants"] = people
    for label, summary in groups.items():
        ensure(summary["files"] == people*len(GROUPS[label]), "Incomplete group")
        summary["participants"] = people
    for results in outcomes.values():
        ensure(results["recordings"] + results["skipped"] == people, "Incomplete replay")
    if cross_check:
        import mne
    return dict(
        schema="eeg-reliability-v1", scope=scope,
        source=dict(title="Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet",
                    doi="https://doi.org/10.13026/C28G6P", license="ODC-By 1.0", indexSha256=source.PIN),
        protocol=PROTOCOL, scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
        numpyVersion=np.__version__, totals=totals, groups=groups,
        crossCheck=(dict(method=f"MNE {mne.__version__}", files=totals["files"], samples=totals["samples"])
                    if cross_check else None),
        replay={f"r{run:02}": summarize_replays(value) for run, value in outcomes.items()},
        limitations=[
            "Samples are scalar EEG measurements. Multiple recordings come from the same 109 people.",
            "Flat, rail and large-range flags can overlap. They do not establish signal loss or pathology.",
            "The channel swap and delay are simulated on real EEG with a synchronized reference.",
            "Both replays use the same cohort. Hardware performance and external validity remain untested.",
        ],
    )


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="Private flat EDF cache outside the source tree")
    parser.add_argument("--scope", choices=("all", "imagery"), default="all")
    parser.add_argument("--fetch", action="store_true", help="Download missing files before local analysis")
    parser.add_argument("--workers", type=int, choices=range(1, 9), default=4)
    parser.add_argument("--check-mne", action="store_true", help="Verify every signal with a second EDF reader")
    parser.add_argument("--module", action="store_true", help="Write the browser evidence module to stdout")
    args = parser.parse_args()
    if args.fetch:
        fetch(args.root, args.scope, args.workers)
    report = audit(args.root, args.scope, args.check_mne)
    payload = json.dumps(report, allow_nan=False, sort_keys=True, indent=2)
    print("export const evidence = " + payload + ";" if args.module else payload)
