"""Reproduce a prespecified retrospective equipment-routing screen. No motor labels."""
import argparse
from base64 import b64encode
from collections import Counter
from contextlib import contextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys

if __name__ == "__main__":
    os.umask(0o077)
    sys.dont_write_bytecode = True
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import numpy as np

import eeg_reliability as baseline
from physionet_fetch import ensure, private, verified


ROOT = Path(__file__).resolve().parents[1]
PLAN = "9f8b0e5be6de1c91abcbebce7e0f8571f68ba5ce"
PINS = {
    "docs/EEG-ROUTING-REPEAT-PLAN.md": "b62de4c9675de7a0368a78e8792dbd3d0fadfa5f73c6c4d123a8d8993067737c",
    "scripts/eeg_reliability.py": "e3e89fe3118830175249e9ce4828dfe51524df4a6251ade1b6b81d5357bfc5aa",
    "web/lib/eeg-routing.mjs": "36fffd29fc5f364e8b4fe4ac57c7e76cab43eb6d376a216a45f81e980fffdcc9",
    "web/lib/routing-repeat.mjs": "038e2378d843ddfb8885e7cbab928451b6428f13e806b0bc264cddb8a4fb8bde",
}
RUNS = ("08", "03")
SCENARIOS = ("fault", "synchronous", "noisy", "differentRun", "substitution", "duplicate", "identical")
NEGATIVE = ("synchronous", "differentRun", "substitution", "duplicate", "identical")
METHODS = ("absolute", "relative")
P = 109
SEED = 87021
DRAWS = 10000


def provenance():
    hashes = {name: sha256((ROOT / name).read_bytes()).hexdigest()
              for name in (*PINS, "scripts/routing_repeat.py", "scripts/routing_repeat.mjs",
                           "scripts/physionet_fetch.py", "scripts/motor_release.py")}
    ensure(all(hashes[k] == v for k, v in PINS.items()), "Frozen protocol or comparison code changed")
    return hashes


def best_pair(x, y):
    """Rank channel and lag combinations in channel-major order."""
    def normalize(a):
        z = a - a.mean(axis=1, keepdims=True)
        denom = np.sqrt(np.sum(z * z, axis=1, keepdims=True))
        return z / np.where(denom > 0, denom, 1.)

    dx = np.diff(x, axis=1)
    inner = normalize(np.diff(y, axis=1)[:, 8:-8])
    scores = np.stack([inner @ normalize(dx[:, 8-d:dx.shape[1]-8-d]).T
                       for d in range(-8, 9)], axis=-1).reshape(len(x), -1)
    ensure(np.isfinite(scores).all(), "Invalid derivative comparison")
    best = scores.argmax(axis=1)
    runner_up, top = np.partition(scores, -2, axis=1)[:, -2:].T
    return best, top, runner_up


def relative(x, y):
    x, y = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    ensure(x.ndim == 2 and x.shape == y.shape and 1 <= len(x) <= 16 and 80 <= x.shape[1] <= 8192
           and not x.shape[1] % 4 and np.isfinite(x).all() and np.isfinite(y).all()
           and abs(x).max() <= 1e9 and abs(y).max() <= 1e9, "Invalid synchronized streams")
    winners, first, second = best_pair(x, y)
    best, rival = 1. - np.clip(first, 0., 1.)**2, 1. - np.clip(second, 0., 1.)**2
    keep = (first >= .80) & (rival > 1e-12) & (rival - best >= .20 * rival)
    votes = np.zeros(len(x), dtype=int)
    for u, v in zip(np.hsplit(x, 4), np.hsplit(y, 4)):
        local, top, next_ = best_pair(u, v)
        votes += (local == winners) & (top > 0.) & (top - next_ > 1e-12)
    tentative = [(int(w // 17), int(w % 17 - 8)) if ok else None
                 for w, ok in zip(winners, keep & (votes >= 3))]
    claims = Counter(i[0] for i in tentative if i is not None)
    return [v if v and claims[v[0]] == 1 else None for v in tentative]


def window(recording):
    ensure(recording.clock_ok and len(recording.digital) >= 36 and recording.rate in (128, 160),
           "Invalid sampling clock or interval")
    order = [recording.names.index(c) for c in baseline.PICKS]
    return recording.digital[19:36, order].transpose(1, 0, 2).reshape(10, -1).astype(float)


def conditions(source, donor, digest):
    ensure(source.shape == donor.shape and source.shape in ((10, 2176), (10, 2720)), "Native rate mismatch")
    rate = source.shape[1] // 17
    ref, other = source[:, rate:], donor[:, rate:]
    routed = ref.copy()
    routed[[0, 5]] = ref[[5, 0]]
    routed[1] = source[1, rate-5:-5]
    substitute, doubled = ref.copy(), ref.copy()
    substitute[0] = other[0]
    doubled[0] = ref[5]
    rng = np.random.default_rng(int(digest, 16))
    gain = np.linspace(.98, 1.02, 10)[:, None]
    offset = np.linspace(-3, 3, 10)[:, None]
    for data, sigma in ((routed, 1.), (ref, 1.), (routed, 5.), (other, 1.), (substitute, 1.), (doubled, 1.)):
        yield ref, gain * data + offset + sigma * rng.normal(size=ref.shape)
    yield doubled, doubled


def outcomes(scenario, mapping):
    ensure(scenario in SCENARIOS and len(mapping) == 10, "Unknown comparison")
    claims = [v[0] for v in mapping if v is not None]
    ensure(all(type(a) is int and type(b) is int and 0 <= a < 10 and abs(b) <= 8
               for a, b in (v for v in mapping if v is not None)) and len(claims) == len(set(claims)),
           "Non-unique or out-of-range claims")
    fault = scenario in ("fault", "noisy")
    # Neither duplicate is eligible for an unambiguous assignment.
    invalid = {"differentRun": set(range(10)), "substitution": {0}, "duplicate": {0, 5},
               "identical": {0, 5}}.get(scenario, set())
    truth = [(i, 0) for i in range(10)]
    if fault:
        truth[0], truth[1], truth[5] = (5, 0), (1, 5), (0, 0)
    unaffected = set(range(10)) - (invalid | ({0, 1, 5} if fault else set()))
    wrong = {i for i, v in enumerate(mapping) if v and (i in invalid or v != truth[i])}
    abstained = {i for i, v in enumerate(mapping) if v is None}
    out = dict(anyError=int(bool(wrong)), erroneousChannels=len(wrong), anyAbstention=int(bool(abstained)),
               unresolvedChannels=len(abstained), ineligibleClaims=len(invalid - abstained),
               anyIneligible=int(bool(invalid - abstained)), fullyCorrect=int(not wrong and abstained == invalid))
    if unaffected:
        out.update(unaffectedComplete=int(not (unaffected & (wrong | abstained))),
                   unaffectedCorrect=len(unaffected - wrong - abstained))
    if fault:
        out.update(swap=int(mapping[0] == (5, 0) and mapping[5] == (0, 0)),
                   delay=int(mapping[1] == (1, 5)), unresolvedSwap=int(bool({0, 5} & abstained)),
                   wrongSwap=int(bool({0, 5} & wrong)))
    return out


def dual(child, x, y):
    raw = np.vstack([x, y]).astype("<f8", copy=False).tobytes()
    child.stdin.write(b64encode(raw) + b"\n")
    child.stdin.flush()
    results = [baseline.match(x, y), relative(x, y)]
    response = child.stdout.readline(4096)
    ensure(response.endswith(b"\n") and json.loads(response) == json.loads(json.dumps(results)),
           "Python and JavaScript decisions differ")
    return results


@contextmanager
def comparator():
    with subprocess.Popen(["node", str(ROOT / "scripts/routing_repeat.mjs")], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, env={"PATH": os.environ.get("PATH", os.defpath)}) as child:
        try:
            yield child
        finally:
            child.stdin.close()
            child.wait(timeout=60)
        ensure(child.returncode == 0, "Browser implementation failed")


def contrast(rows, metric, indices):
    ensure(len(rows) == P, "Incomplete participant set")
    a, b = np.asarray([[r[0][metric], r[1][metric]] for r in rows], dtype=int).T
    ensure(np.isin(a, [0, 1]).all() and np.isin(b, [0, 1]).all(), "Invalid paired metric")
    diff = b - a
    estimate = 100 * float(diff.mean())
    changes = diff[indices].mean(axis=1) * 100.
    return dict(absoluteOnly=int((diff == -1).sum()), relativeOnly=int((diff == 1).sum()),
                both=int((a * b).sum()), neither=int(((1 - a) * (1 - b)).sum()),
                changePP=estimate, interval95=np.quantile(changes, [.025, .975]).tolist())


def summarize(rows, indices):
    summary = {}
    for name in SCENARIOS:
        data = rows[name]
        ensure(len(data) == P, "Missing comparisons")
        result = {}
        for j, method in enumerate(METHODS):
            total = Counter()
            for pair in data:
                total.update(pair[j])
            result[method] = dict(total)
        result["paired"] = {k: contrast(data, k, indices) for k in
                            ("swap", "delay", "fullyCorrect") if k in data[0][0]}
        summary[name] = result
    return summary


def screen(results):
    return dict(primaryLowerPositive=results["08"]["fault"]["paired"]["swap"]["interval95"][0] > 0,
                repeatPositive=results["03"]["fault"]["paired"]["swap"]["changePP"] > 0,
                noMoreWrongChannels=all(r["fault"]["relative"]["erroneousChannels"] <=
                                        r["fault"]["absolute"]["erroneousChannels"] for r in results.values()),
                cleanControls=all(r[k]["relative"]["anyError"] == 0 for r in results.values() for k in NEGATIVE))


def run(cache):
    ensure(np.__version__ == "2.3.5", "Use the frozen NumPy 2.3.5 environment")
    before = provenance()
    root = private(cache)
    manifest = baseline.selected(root, "all")
    def read(person, run):
        name = f"S{person:03}R{run}.edf"
        digest = manifest[name]
        return window(baseline.parse(verified(root / name, digest))), digest
    values = {run: {s: [] for s in SCENARIOS} for run in RUNS}
    with comparator() as child:
        for person in range(1, P + 1):
            donor, _ = read(person, "02")
            for task in RUNS:
                source, digest = read(person, task)
                for name, (x, y) in zip(SCENARIOS, conditions(source, donor, digest), strict=True):
                    values[task][name].append([outcomes(name, mapping) for mapping in dual(child, x, y)])
            if person % 10 == 0 or person == P:
                print(f"Verified paired controls for {person}/{P} people", file=sys.stderr, flush=True)
    ensure(provenance() == before and baseline.selected(root, "all") == manifest, "Inputs changed")
    indices = np.random.default_rng(SEED).integers(0, P, size=(DRAWS, P))
    results = {task: summarize(values[task], indices) for task in RUNS}
    flags = screen(results)
    frames = len(SCENARIOS) * len(RUNS) * P
    return dict(schema="cerebro-routing-repeat-v1", protocol=PLAN, files=before, numpy=np.__version__,
                indexSha256=baseline.source.PIN, people=P, recordings=P * 3, frames=frames,
                decisionsChecked=frames * 10 * len(METHODS), primary="08/fault/swap",
                bootstrap=dict(seed=SEED, draws=DRAWS, unit="person"), zeroUpper95=1 - .05**(1 / P),
                gates=flags, passed=all(flags.values()), results=results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    print(json.dumps(run(args.cache), indent=2, sort_keys=True, allow_nan=False))
