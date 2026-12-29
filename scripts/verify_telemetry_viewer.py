"""Audit the private Sleep Telemetry browser reader. Emit only a verified group summary."""
from hashlib import sha256
from pathlib import Path
import json
import os
import shutil
import stat
import struct
import subprocess
import sys

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
sys.path.insert(0, str(HERE))

LOCKS = {
    "docs/SLEEP-TELEMETRY-VIEWER-PLAN.md": "8835a2931ad66bf937d8ed4f2f9e8d28944888cd53bfc86ec537ab92484aa6de",
    "scripts/sleep_cassette.py": "56fdce25473fa44e28e839c489c35477501491a8da4e86fba924e6aa4fa4cf0a",
    "scripts/sleep_telemetry.py": "5728458959d8e89b4bb24f5519f36061c4fbf86aa8d4151eaa7a531aea5883eb",
    "scripts/sleep_viewer_pairs.py": "d477c125136a8c416590a8a9471495e74982a7911ed8bda3e4660c723bcedb0a",
    "scripts/sleep-viewer-audit.mjs": "8076b6b923e33e9d5e4337f9d30616d149d64dd3349b062e8e283a6529c740b8",
    "web/lib/sleep-telemetry-evidence.mjs": "8d5d799c300d5b7c104927ede0406a0de0a8079f712ea33c0a4f2b8ba28dc990",
    "web/lib/signal.mjs": "bd902f88dbfbf19dc8ff854a5a1eb37e72ec162308d83795e8e7605814c8b050",
    "web/lib/sleep-layout.mjs": "e56b5bd4e5de636a26dbf1b3f5e1da5ba584ccacbc907f510030f085a871cb82",
    "web/lib/sleep-epoch.mjs": "12c4d497322c0ab5d6e3520d11c96ad11543527fcf2b298e2f826eb031c5bc3e",
    "web/lib/sleep-pairs.mjs": "97f4ad1ebc61655c49d3cf0a6e483259bd635f13cf1de458c8a34140e124faf0",
    "web/lib/telemetry-pairs.mjs": "06e586c801e1b241f3e7602453496a641a847cb92cd6e4d20a46cc42355500b1",
}
STAGES = ("W", "1", "2", "3+4", "R")
EXPECTED = dict(retained=39835, movement=83, unknown=2672, amplitude=2856)


class AuditError(Exception):
    pass


def require(ok, gate):
    if not ok:
        raise AuditError(gate)


def pins():
    for name, digest in LOCKS.items():
        path = REPO/name
        require(path.resolve(strict=True) == path and sha256(path.read_bytes()).hexdigest() == digest, "implementation")
    return sha256(Path(__file__).read_bytes()).hexdigest()


def stamps(paths):
    result = {}
    for p in paths:
        meta = p.lstat()
        require(stat.S_ISREG(meta.st_mode) and meta.st_nlink == 1 and meta.st_uid == os.geteuid()
                and 0 < meta.st_size <= 60_000_000, "input-type")
        result[p] = (meta.st_dev, meta.st_ino, meta.st_size, meta.st_mtime_ns, meta.st_ctime_ns)
    return result


def validate_roots(index_root, night_root):
    for root in (index_root, night_root):
        require(root.is_absolute() and root.resolve(strict=True)==root and root.is_dir()
                and root.stat().st_uid == os.geteuid() and root.stat().st_mode & 0o077 == 0
                and not root.is_relative_to(REPO) and not REPO.is_relative_to(root), "private-roots")
    require(not index_root.is_relative_to(night_root) and not night_root.is_relative_to(index_root), "overlap")


def inspect_js(node, root, pair):
    args = [node, "--max-old-space-size=96", str(HERE/"sleep-viewer-audit.mjs")]
    child = subprocess.run(args, cwd=REPO, input=json.dumps([str(root/x) for x in pair]).encode(), timeout=120,
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env={"UV_THREADPOOL_SIZE":"1"})
    require(not child.returncode and 0<len(child.stdout)<8192, "browser-reader")
    return json.loads(child.stdout)


def inspect_python(root, pair):
    import numpy as np
    import sleep_cassette as cassette
    import sleep_telemetry as telemetry

    psg, tail = telemetry.reblock(telemetry.read(root, pair[0]))
    hypno = telemetry.read(root, pair[1])
    require(psg[168:184] == hypno[168:184], "clock")
    frames, scale, offset = cassette.header(psg)
    labels = cassette.annotation(hypno, len(frames))
    sample, meta = sha256(), sha256()
    counts = [0]*5
    totals = dict.fromkeys(EXPECTED, 0)
    kept = []
    for start in range(0, len(frames), 32):
        data = frames[start:start+32].reshape(-1, 3, 3000)*scale[None,:,None]+offset[None,:,None]
        sample.update(data.astype("<f8", copy=False).tobytes())
        spans = np.ptp(data, axis=2)
        valid = ((spans>=1-1e-9) & (spans<=1000+1e-9)).all(axis=1)
        for j, passed in enumerate(valid):
            k = start+j
            label = int(labels[k])
            take = bool(passed and label>=0)
            if take:
                kept.append(k)
                counts[label] += 1
            key = "unknown" if label == -1 else "movement" if label == -2 else "retained" if take else "amplitude"
            totals[key] += 1
            meta.update(struct.pack("<bB3d", label, int(take), *spans[j]))
    require(len(kept)>=3, "feature-count")
    selected = [kept[0],kept[len(kept)//2],kept[-1]]
    x = frames[selected].reshape(3,3,3000)*scale[None,:,None]+offset[None,:,None]
    features = cassette.spectral(x).reshape(3,36)
    return dict(sample=sample.hexdigest(), meta=meta.hexdigest(), epochs=len(labels), tail=tail,
                totals=totals, support=counts, features=[dict(i=i, values=row.tolist()) for i,row in zip(selected,features)])


def compare(expected, found):
    from math import isfinite
    require(type(found) == dict and set(expected) == set(found), "keys")
    for key in ("epochs","tail","sample","meta","totals","support"):
        require(found[key] == expected[key], key)
    peak = 0.
    require(len(found["features"]) == 3, "feature-count")
    for a,b in zip(expected["features"],found["features"]):
        require(a["i"] == b["i"] and len(b["values"]) == 36, "feature-positions")
        for x,y in zip(a["values"], b["values"]):
            error = abs(y-x)
            require(isfinite(error) and error <= 1e-11+1e-10*abs(x), "spectral")
            peak = max(peak, error)
    return peak


def run(index_root, night_root):
    code = pins()
    validate_roots(index_root, night_root)
    node = shutil.which("node")
    require(node and sys.version_info[:2] == (3,12) and sys.byteorder == "little", "host")
    import numpy as np
    import scipy
    import sleep_viewer_pairs as viewer
    import sleep_telemetry as telemetry
    from sleep_pairs import module as cassette_module

    require(np.__version__=="2.3.5" and scipy.__version__=="1.17.0", "dependencies")
    node_version = subprocess.check_output([node,"--version"], timeout=10, env={}).decode().strip()
    require(node_version.startswith("v24."), "node")
    path = index_root/"index"
    initial = stamps([path])
    require(path.stat().st_size <= 1024**2, "index-size")
    raw = path.read_bytes()
    pairs = viewer.parse(raw)["telemetry"]
    require(sorted((r["PSG"][1], r["Hypnogram"][1]) for r in telemetry.inventory(raw).values()) == pairs, "pairing")
    require(viewer.module(pairs) == (REPO/"web/lib/telemetry-pairs.mjs").read_text()
            and cassette_module(raw) == (REPO/"web/lib/sleep-pairs.mjs").read_text(), "viewer-index")
    source = (REPO/"web/lib/sleep-telemetry-evidence.mjs").read_text()
    prior = json.loads(source.removeprefix("export const telemetry = ").strip().removesuffix(";"))
    matrix = prior["scopes"]["full"]["models"]["combined"]["confusion"]
    require(tuple(prior["stages"]) == STAGES and prior["index"] == viewer.INDEX, "reference")
    initial.update(stamps([night_root/d for pair in pairs for d in pair]))
    totals = dict.fromkeys(EXPECTED,0)
    epochs = tail = 0
    counts = [0]*5
    peak = 0.
    for pair in pairs:
        found = inspect_js(node, night_root, pair)
        expected = inspect_python(night_root, pair)
        peak = max(peak, compare(expected, found))
        epochs += expected["epochs"]
        tail += expected["tail"]
        for k,v in expected["totals"].items():
            totals[k] += v
        counts = [x+y for x,y in zip(counts,expected["support"])]
    require(stamps(initial) == initial and pins()==code, "drift")
    require(epochs == sum(totals.values()) == 45446 and tail == 430 and totals == EXPECTED
            and counts == list(map(sum,matrix)) and sum(counts) == totals["retained"], "cohort")
    return dict(schema="cerbro-sleep-viewer-check-v1", planSha256=LOCKS["docs/SLEEP-TELEMETRY-VIEWER-PLAN.md"],
                indexSha256=viewer.INDEX, scriptSha256=code, node=node_version, numpy=np.__version__,
                scipy=scipy.__version__, python=sys.version.split()[0], nights=len(pairs), people=22,
                totalEpochs=epochs, trailingSeconds=tail, audit=totals, stages=STAGES, support=counts,
                calibratedValues=epochs*9000, eegValues=epochs*6000, eogValues=epochs*3000,
                matchedSampleDigests=len(pairs), matchedEpochMetadataDigests=len(pairs),
                spectralEpochs=3*len(pairs), spectralValues=3*36*len(pairs), maxAbsoluteError=peak,
                attribution=prior["attribution"], doi=prior["doi"], license=prior["license"])


if __name__ == "__main__":
    os.umask(0o077)
    try:
        require(len(sys.argv)==3, "arguments")
        report = run(*map(Path,sys.argv[1:]))
        print(json.dumps(report, indent=2, sort_keys=True, allow_nan=False))
    except AuditError as problem:
        sys.exit("Stopped at "+str(problem)+". No aggregate available.")
    except Exception:
        sys.exit("Reader or input unavailable. No aggregate available.")
