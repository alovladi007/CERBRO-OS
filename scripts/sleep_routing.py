"""Paired EEG routing across nights. Read only the approved local Telemetry release."""
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
import shutil
from statistics import median
import subprocess
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import verify_edf_decoder as edf
import sleep_routing_scores as scores
import sleep_viewer_pairs as viewer

PLAN = "f4889eb9cba72c05778dd5c12c81716210ca733d"
LOCKS = {
    "docs/SLEEP-ROUTING-PLAN.md": "210d921b007b530205ab89a0a2bb02b9e116b337dcfec5962bcf248127a741d1",
    "scripts/verify_edf_decoder.py": "32c7d39c72d0166969b4462066f171fee12ebc0810b1d3af43395861ce1e9ac7",
    "scripts/sleep_viewer_pairs.py": "d477c125136a8c416590a8a9471495e74982a7911ed8bda3e4660c723bcedb0a",
    "web/lib/telemetry-pairs.mjs": "06e586c801e1b241f3e7602453496a641a847cb92cd6e4d20a46cc42355500b1",
    "scripts/sleep_routing_scores.py": "832072fe35f93fb072eace50407ba1a5c28b769adb9029bd79c0be2002f7d2d6",
    "scripts/sleep-routing-audit.mjs": "5fec2ec271335886cda41e70e85b0086f8b6e1e4ebb62af9197becd26b2db6d6",
}
LAGS = (1, 10, 50)
check = edf.check


def sources():
    pins = {}
    for name in (*LOCKS, "scripts/sleep_routing.py"):
        p = ROOT/name
        check(p.resolve(strict=True) == p and p.is_file(), "operator-path")
        digest = sha256(p.read_bytes()).hexdigest()
        check(name not in LOCKS or digest == LOCKS[name], "operator-changed")
        pins[name] = digest
    return pins


def geometry(psg, hypno):
    """Use reviewed native header checks without using its decoder outputs."""
    report, _, _, _ = edf.native(psg, hypno)
    psg.seek(184)
    offset = int(psg.read(8))
    records = report["records"]
    stride, rem = divmod(os.fstat(psg.fileno()).st_size-offset, records)
    check(not rem and 6000 < stride <= 262144 and stride % 2 == 0, "record-stride")
    psg.seek(offset)
    return records, stride


def energy(x):
    check(x.dtype == np.int16 and x.ndim == 3 and x.shape[1:] == (2, 3000), "sample-block")
    sums = np.empty((*x.shape[:2], 3), dtype="<u8")
    for i, lag in enumerate(LAGS):
        delta = np.subtract(x[:, :, lag:], x[:, :, :-lag], dtype=np.int64)
        np.square(delta, out=delta)
        sums[:, :, i] = delta.sum(axis=2, dtype=np.int64)
    return sums


def coordinates(sums):
    """Apply one joint support mask. Never pair the leads on different windows."""
    check(sums.ndim == 3 and sums.shape[1:] == (2, 3) and sums.dtype == np.dtype("<u8"), "sums")
    keep = (sums > 0).all(axis=(1, 2))
    valid = int(keep.sum())
    check(valid >= 100, "insufficient-support")
    features = []
    for lead in range(2):
        rows = []
        for triple in sums[keep, lead]:
            one, ten, fifty = (int(total)/(3000-lag) for total, lag in zip(triple, LAGS, strict=True))
            rows.append((math.log(one/ten), math.log(ten/fifty)))
        features.append(tuple(median(c) for c in zip(*rows, strict=True)))
    return tuple(features), valid


def measure(psg, hypno):
    records, stride = geometry(psg, hypno)
    epochs, extra = divmod(records, 3)
    sums = np.empty((epochs, 2, 3), dtype="<u8")
    for start in range(0, epochs, 20):
        n = min(20, epochs-start)
        block = psg.read(n*3*stride)
        check(len(block) == n*3*stride, "short-block")
        digital = np.frombuffer(block, "<i2").reshape(n, 3, -1)[:, :, :2000]
        leads = digital.reshape(n, 3, 2, 1000).transpose(0, 2, 1, 3).reshape(n, 2, 3000)
        sums[start:start+n] = energy(leads)
    check(len(psg.read(extra*stride+1)) == extra*stride, "tail")
    proof = dict(epochs=epochs, tailSeconds=extra*10, sumsSha256=sha256(sums.tobytes()).hexdigest())
    values, valid = coordinates(sums)
    return proof, values, valid


def javascript(node, path, digest):
    process = subprocess.run([node, "--max-old-space-size=24", "--max-semi-space-size=1",
                              "--v8-pool-size=1", str(HERE/"sleep-routing-audit.mjs")],
                             input=json.dumps(dict(path=str(path), sha256=digest)).encode(),
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             env={"UV_THREADPOOL_SIZE":"1"}, timeout=150, cwd=ROOT)
    check(process.returncode == 0 and 0 < len(process.stdout) <= 512, "independent-reader")
    record = json.loads(process.stdout)
    check(type(record) is dict and type(record.get("epochs")) is int and
          type(record.get("tailSeconds")) is int, "independent-record")
    return record


def read_night(node, root, initial, pair):
    p, h = (root/d for d in pair)
    with edf.verified(p, pair[0], initial[p]) as psg, edf.verified(h, pair[1], initial[h]) as hypno:
        proof, values, valid = measure(psg, hypno)
        check(proof == javascript(node, p, pair[0]), "sums-disagree")
    return values, proof["epochs"], valid, proof["tailSeconds"]


def run(index_root, night_root):
    pins = sources()
    edf.validate_roots(index_root, night_root)
    node = shutil.which("node")
    check(sys.version_info[:2] == (3, 12) and np.__version__ == "2.3.5" and
          sys.byteorder == "little" and node, "runtime")
    version = subprocess.check_output([node, "--version"], env={}, stderr=subprocess.DEVNULL,
                                      timeout=10).decode().strip()
    check(re.fullmatch(r"v24\.[0-9]+\.[0-9]+", version), "node-version")
    index = index_root/"index"
    initial = {index: edf.stamp(index.lstat())}
    check(initial[index][2] <= 1024**2, "index-size")
    with edf.verified(index, edf.INDEX, initial[index]) as f:
        raw = f.read()
    published = viewer.parse(raw)["telemetry"]
    check(viewer.module(published).encode() == (ROOT/"web/lib/telemetry-pairs.mjs").read_bytes(), "index-map")
    people = edf.grouped_pairs(raw, published)
    for pair in published:
        for key in pair:
            path = night_root/key
            initial[path] = edf.stamp(path.lstat())

    groups = []
    epochs = kept = tails = 0
    for group in people:
        nights = []
        for pair in group:
            values, count, valid, seconds = read_night(node, night_root, initial, pair)
            epochs += count
            kept += valid
            tails += seconds
            nights.append(values)
        groups.append(tuple(nights))
    check((len(groups), epochs, tails, epochs*6000) == (22, 45446, 430, 272676000), "support")
    comparisons = scores.score(groups)
    edf.validate_roots(index_root, night_root)
    check(all(edf.stamp(p.lstat()) == before for p, before in initial.items()) and pins == sources(), "drift")
    return dict(schema="cerebro-sleep-routing-v1", planCommit=PLAN, indexSha256=edf.INDEX,
                sourcesSha256=pins, python=sys.version.split()[0], node=version, numpy=np.__version__,
                attribution="Kemp B (2013), Sleep-EDF Expanded 1.0.0, PhysioNet",
                license="ODC Attribution 1.0", doi="10.13026/C2X676", people=len(groups), nights=44,
                epochs=epochs, retained=kept, zeroEnergy=epochs-kept, tailSeconds=tails,
                eegValues=epochs*6000, lagSamples=list(LAGS), sumsChecked=epochs*6,
                draws=scores.DRAWS, seed=scores.SEED, comparisons=comparisons)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        check(len(sys.argv) == 3, "arguments")
        print(json.dumps(run(*map(Path, sys.argv[1:])), sort_keys=True, indent=2, allow_nan=False))
    except edf.Stop as exc:
        sys.exit(f"Stopped at {exc}. No report.")
    except Exception:
        sys.exit("Input or reader unavailable. No report.")
