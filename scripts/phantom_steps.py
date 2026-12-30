"""Offline signed step localization on a pinned CC0 head-phantom replay."""
from hashlib import sha256
from pathlib import Path
import argparse
import json
import os
import platform
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PLAN = "a96bc0af71aa51d4934e98bf61aadc94bf417911b0a275fbce71d9102bef9c3f"
PRIOR = "22574c8c32da93210cbb88aeca860881095c9732746a5334f5f9ae9638863edf"
METHOD = "30e0c9c578090534976a9956f464da377d83286036360a89ed8ce423e740d9f3"
HALF, TOL = 128, 64
SPANS = ((5120, 12800), (5696, 9920), (7424, 11648))
LEVELS = (10, 25, 50, 100)

for key in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ[key] = "1"

import numpy as np


def require(condition):
    if not condition:
        raise ValueError("Phantom step verification failed")


def fingerprint(path):
    return sha256(path.read_bytes()).hexdigest()


def serialize(value):
    return (json.dumps(value, sort_keys=True, indent=2, allow_nan=False) + "\n").encode("ascii")


def source_operator():
    require(fingerprint(HERE / "phantom_shift.py") == METHOD)
    require(fingerprint(ROOT / "docs/PHANTOM-STEPS-PLAN.md") == PLAN)
    require(fingerprint(ROOT / "docs/PHANTOM-SHIFT-RESULTS.json") == PRIOR)
    sys.path.insert(0, str(HERE))
    try:
        import phantom_shift as original
    finally:
        del sys.path[0]
    require(Path(original.__file__).resolve() == HERE / "phantom_shift.py")
    return original


def scores(x):
    """Two independent filters. Row 0 tests the transition at sample HALF."""
    require(x.ndim == 2 and len(x) >= 2*HALF and x.shape[1] > 0 and np.isfinite(x).all())
    cumulative = np.zeros((len(x)+1, x.shape[1]))
    np.cumsum(x, axis=0, dtype=np.float64, out=cumulative[1:])
    fast = (cumulative[2*HALF:] - 2*cumulative[HALF:-HALF] + cumulative[:-2*HALF]) / HALF
    kernel = np.repeat([1., -1.], HALF) / HALF
    direct = np.stack([np.convolve(y, kernel, mode="valid") for y in x.T], axis=1)
    require(np.isfinite(fast).all() and np.max(np.abs(fast-direct)) <= 1e-7)
    return fast, direct


def peaks(values, thresholds):
    require(values.ndim == 2 and thresholds.shape == (values.shape[1],) and np.isfinite(values).all())
    require(np.isfinite(thresholds).all() and (thresholds >= 0).all())
    events = []
    for channel, row in enumerate(values.T):
        active = np.abs(row) > thresholds[channel]
        candidates = np.flatnonzero(active)
        for ix in candidates[np.argsort(-np.abs(row[candidates]), kind="stable")]:
            if active[ix]:
                events.append((int(ix)+HALF, channel, 1 if row[ix] > 0 else -1))
                active[max(0, ix-HALF):ix+HALF+1] = False
    return sorted(events)


def detect(error, thresholds):
    a, b = scores(error)
    events = peaks(a, thresholds)
    require(events == peaks(b, thresholds))
    return events


def measure(events, channel, amplitude, span):
    start, end = span
    require(end-start > 2*TOL and amplitude != 0)
    sign = 1 if amplitude > 0 else -1
    targets = [(start, channel, sign), (end, channel, -sign)]
    # Compare greedy nearest-edge matching to a scan of all admissible pairs.
    unused = set(events)
    require(len(unused) == len(events))
    matches = []
    for t, c, s in targets:
        eligible = [(abs(u-t), u, j, d) for u, j, d in unused if j == c and s == d and abs(u-t) <= TOL]
        if eligible:
            _, u, j, d = min(eligible)
            unused.remove((u, j, d))
            matches.append((t, u))
    scans = {}
    for u, c, polarity in events:
        for t, expected, direction in targets:
            if (c, polarity) == (expected, direction) and t-TOL <= u <= t+TOL:
                scans[t] = min(scans.get(t, (TOL+1, 0)), (abs(t-u), u))
    require(matches == sorted((t, pair[1]) for t, pair in scans.items()))
    return len(unused), [abs(t-u) for t, u in matches]


def summarize(outcomes):
    errors = [v for _, matched in outcomes for v in matched]
    count = len(outcomes)
    return dict(scenarios=count, edges=2*count, matched=len(errors), missed=2*count-len(errors),
                extra=sum(n for n, _ in outcomes), both=sum(len(m) == 2 for _, m in outcomes),
                clean=sum(len(m) == 2 and n == 0 for n, m in outcomes),
                maxErrorSamples=max(errors, default=None))


def study(archive):
    require(platform.python_version() == "3.12.16" and np.__version__ == "2.3.5")
    original = source_operator()
    previous = original.study(archive)
    require(sha256(serialize(previous)).hexdigest() == PRIOR)
    kit, _ = original.read_kit(archive)
    brain, eyes, walk = [original.decode(kit[k+".npz"]) for k in ("Brain", "Eyes", "Walking")]
    require(np.array_equal(brain[0], walk[0]))
    prediction = original.predict(brain[0], original.fit(brain, eyes).weights)
    calibration, _ = scores(eyes[1]-prediction)
    thresholds = np.max(np.abs(calibration), axis=0)
    require(not peaks(calibration, thresholds))
    measured = walk[1]
    original_bytes = measured.tobytes()
    observed = detect(measured-prediction, thresholds)
    for k in range(4):
        for kind in ("constant", "sham"):
            require(detect(original.inject(measured, kind, (k,))-prediction, thresholds) == observed)
    outcomes, primary, by_magnitude = [], [], {}
    for level in LEVELS:
        block = []
        for amplitude in (-level, level):
            for span in SPANS:
                for channel in range(4):
                    altered = measured.copy()
                    altered[span[0]:span[1], channel] += amplitude
                    result = measure(detect(altered-prediction, thresholds), channel, amplitude, span)
                    block.append(result)
                    if amplitude == 100 and span == SPANS[0]:
                        require(np.array_equal(altered, original.inject(measured, "step", (channel,))))
                        primary.append(result)
        by_magnitude[str(level)] = summarize(block)
        outcomes.extend(block)
    controls = {}
    for kind, channels in original.DYNAMIC:
        found = detect(original.inject(measured, kind, channels)-prediction, thresholds)
        group = controls.setdefault(kind, dict(scenarios=0, flagged=0, detections=0))
        group["scenarios"] += 1
        group["flagged"] += int(bool(found))
        group["detections"] += len(found)
    require(measured.tobytes() == original_bytes and len(outcomes) == 96 and len(primary) == 4)
    require(sum(r["scenarios"] for r in controls.values()) == 18)
    return dict(schema="cerebro-phantom-steps-v1", dataset=previous["dataset"], credit=previous["credit"],
                license=previous["license"], archiveSha256=original.ARCHIVE, software=previous["software"],
                planSha256=PLAN, implementationSha256=fingerprint(Path(__file__)), priorSha256=PRIOR,
                sampleRateHz=original.HZ, framesPerCondition=original.LENGTH, channels=original.CHANNELS,
                meanFrames=HALF, toleranceSamples=TOL, thresholdUv=thresholds.tolist(),
                unmodified=dict(detections=len(observed),
                                perChannel=[sum(j == i for _, j, _ in observed) for i in range(4)],
                                originalOffsetWindows=previous["stress"]["unmodified"]["dc"], constantAndShamUnchanged=True),
                primary=summarize(primary), allSteps=summarize(outcomes), byMagnitudeUv=by_magnitude,
                otherChanges=controls, intervalSamples=SPANS,
                scope="One measured Walking excerpt reused for digital controls. No independent hardware qualification.")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("kit", type=Path)
    args = cli.parse_args()
    sys.stdout.buffer.write(serialize(study(args.kit)))
