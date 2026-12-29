"""Amended routing test. Keep the failed run-02 study independently executable."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

if __name__ == "__main__":
    os.umask(0o077)
    sys.dont_write_bytecode = True
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import numpy as np

import routing_repeat as v1
from physionet_fetch import ensure, private, verified


PLAN = "81d5d6d3aaf3c977aa11aa40d8ca6a4be3af14ee"
PINS = {
    "docs/EEG-ROUTING-NATIVE-PLAN.md": "a69885f8b1bb3caa597e38e9efacfa40935a5eaa5477d6dda2c2bc60054097aa",
    "scripts/routing_repeat.py": "ac5ae549f6aaf7dd926918b64a3817e61f048ddfcd1185b1e5680689487db6f2",
    "scripts/routing_repeat.mjs": "716e5743d87380133b1b36ecceec278fa073e52851d41245ae775547cadca84d",
}


def frozen():
    hashes = v1.provenance()
    for name in ("docs/EEG-ROUTING-NATIVE-PLAN.md", "scripts/routing_native.py"):
        hashes[name] = sha256((v1.ROOT / name).read_bytes()).hexdigest()
    ensure(all(hashes[k] == expected for k, expected in PINS.items()), "Frozen study changed")
    return hashes


def preflight(read):
    counts = Counter()
    digests = set()
    for person in range(1, v1.P + 1):
        rates = set()
        for run in ("03", "07", "08"):
            x, digest = read(person, run)
            ensure(x.shape in ((10, 2176), (10, 2720)), "Invalid source window")
            ensure(digest not in digests, "Duplicate source")
            digests.add(digest)
            rates.add(x.shape[1] // 17)
        ensure(len(rates) == 1, "Incompatible native rates")
        counts[rates.pop()] += 1
    ensure(counts == {128: 3, 160: 106} and len(digests) == 327, "Unexpected rate groups")
    return {str(k): counts[k] for k in sorted(counts)}


def run(cache):
    ensure(np.__version__ == "2.3.5", "Use the frozen NumPy 2.3.5 environment")
    hashes = frozen()
    root = private(cache)
    index = v1.baseline.selected(root, "all")

    def read(person, run):
        name = f"S{person:03}R{run}.edf"
        raw = verified(root / name, index[name])
        return v1.window(v1.baseline.parse(raw)), index[name]

    rates = preflight(read)
    print("All source clocks, digests and intervals passed preflight", file=sys.stderr, flush=True)
    rows = {run: {s: [] for s in v1.SCENARIOS} for run in v1.RUNS}
    with v1.comparator() as child:
        for person in range(1, v1.P + 1):
            donor, _ = read(person, "07")
            for run in v1.RUNS:
                source, digest = read(person, run)
                for label, (x, y) in zip(v1.SCENARIOS, v1.conditions(source, donor, digest), strict=True):
                    pair = v1.dual(child, x, y)
                    rows[run][label].append([v1.outcomes(label, mapping) for mapping in pair])
            if person % 10 == 0 or person == v1.P:
                print(f"Both implementations agree through {person}/{v1.P} people", file=sys.stderr, flush=True)
    ensure(hashes == frozen() and v1.baseline.selected(root, "all") == index, "Inputs changed")
    draws = np.random.default_rng(v1.SEED).integers(0, v1.P, size=(v1.DRAWS, v1.P))
    results = {task: v1.summarize(values, draws) for task, values in rows.items()}
    decisions = v1.screen(results)
    frames = len(v1.SCENARIOS) * len(v1.RUNS) * v1.P
    return dict(schema="cerebro-routing-native-v1", protocol=PLAN, previousProtocol=v1.PLAN,
                previousOutcome="stopped-native-rate-mismatch", donor="07", files=hashes,
                numpy=np.__version__, indexSha256=v1.baseline.source.PIN, people=v1.P,
                peopleByRate=rates, recordings=3*v1.P, frames=frames, primary="08/fault/swap",
                decisionsChecked=frames*10*len(v1.METHODS), zeroUpper95=1-.05**(1/v1.P),
                bootstrap=dict(seed=v1.SEED, draws=v1.DRAWS, unit="person"),
                gates=decisions, passed=all(decisions.values()), results=results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(run(parser.parse_args().cache), indent=2, sort_keys=True, allow_nan=False))
