"""Produce one private candidate for the frozen Sleep-EDF checkpoint test.

Use Linux CPython 3.12 in the locked encoder environment. Supply three
separate, canonical, absolute, private directories outside the repository.
SCRATCH holds an anonymous temporary file. No model path is accepted.
Use a fourth private directory for fresh receipts. Keep both runs serial.

    set -euC
    umask 077
    export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 MALLOC_ARENA_MAX=1
    export BLIS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 NUMEXPR_NUM_THREADS=1
    for trial in 1 2
    do
        "$PYTHON" -I -B scripts/sleep_checkpoint.py "$CASSETTE" "$TELEMETRY" "$SCRATCH" > "$PRIVATE/test-$trial.json"
    done
    cmp "$PRIVATE/test-1.json" "$PRIVATE/test-2.json"

Review both exit statuses and the identical group receipts before release.
No acquisition, prediction files, individual rows or persistent model.
"""
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PLAN = "docs/SLEEP-CHECKPOINT-PLAN.md"
PROTOCOL = "69932cc724fe6a50cc0c87cbe92729b919f8ec5b"
PLAN_SHA = "c66a66314b137cb33939cadcd0cddee2ecceb8cf3225ea2f7a1144d02b0f7c36"
SCALAR_SHA = "0903f44781158d339642817739e259aecd4f11e8ec38fb0226e97b676121d6aa"
MANIFEST = "ab7df72e9f72afa846b17bed1630c4163b5e7d9771de5449e9bae460a7a9b5a1"
INDEX = "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf"
FEATURES = "1b8753f01a3f2a8a808a0e6d43ecc3f36f1f1e64cbd209ff4f2f268d2d51ba7a"
THREADS = ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
SCOPES = {"full": (39835, 30185), "sleepContext": (39741, 30094)}
AUDIT = dict(epochs=45446, unknown=2672, movement=83, amplitude=2856)
LIMIT_KIB = 256*1024
TOLERANCE = 1e-8


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def encode(obj):
    return (json.dumps(obj, sort_keys=True, indent=2, allow_nan=False) + "\n").encode()


def public_bytes(name):
    path = ROOT/name
    require(path.is_file() and path.resolve() == path and 0 < path.stat().st_size < 500000,
            "Missing frozen artifact")
    return path.read_bytes()


def pins():
    text = public_bytes(PLAN)
    require(sha256(text).hexdigest() == PLAN_SHA, "Protocol drift")
    names = text.decode().split("```text\n", 1)[1].split("```", 1)[0].splitlines()
    require(len(names) == 20 and names == sorted(set(names)), "Invalid source list")
    manifest = sha256()
    for name in names:
        digest = sha256(public_bytes(name)).hexdigest()
        manifest.update(f"{digest}  {name}\n".encode("ascii"))
    require(manifest.hexdigest() == MANIFEST, "Frozen dependencies changed")
    require(sha256(public_bytes("scripts/sleep_checkpoint_scalar.py")).hexdigest() == SCALAR_SHA,
            "Scalar implementation changed")
    return sha256(public_bytes("scripts/sleep_checkpoint.py")).hexdigest()


def offline(event, _args):
    if event in {"socket.connect", "socket.sendto", "socket.bind", "socket.getaddrinfo", "subprocess.Popen",
                 "os.system", "os.exec", "os.posix_spawn"}:
        raise PermissionError("Offline computation only")


if __name__ == "__main__":
    os.umask(0o077)
    sys.addaudithook(offline)
    for key in THREADS:
        os.environ[key] = "1"
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        require(len(sys.argv) == 4 and sys.flags.isolated and sys.dont_write_bytecode,
                "Use python -I -B with three private directories")
        initial_pin = pins()
    except Exception:
        sys.exit("No report. Verify the frozen study, isolated runtime and invocation.")
    sys.path.insert(0, str(ROOT/"scripts"))

import numpy as np
import scipy
import sleep_checkpoint_scalar as scalar
import sleep_telemetry as transfer
from sleep_telemetry import linear


def budget():
    import resource
    require(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss < LIMIT_KIB, "Exceeded memory budget")


def runtime():
    require(sys.platform == "linux" and sys.implementation.name == "cpython" and sys.version_info[:2] == (3, 12)
            and np.__version__ == "2.3.5" and scipy.__version__ == "1.17.0"
            and all(os.environ.get(k) == "1" for k in THREADS), "Use the single-threaded encoder environment")
    for module in (scalar, transfer, transfer.source, linear, linear.paired, linear.paired.original):
        require(Path(module.__file__).resolve() == ROOT/"scripts"/(module.__name__+".py"), "Unexpected import")
    budget()


def references():
    data = public_bytes("web/lib/sleep-telemetry-evidence.mjs").decode().strip()
    target = json.loads(data.removeprefix("export const telemetry = ").removesuffix(";"))
    ref = linear.paired.published()
    require(ref["protocol"] == transfer.source.PROTOCOL and target["plan"] == transfer.PLAN
            and ref["indexSha256"] == target["index"] == transfer.source.INDEX == INDEX
            and ref["featuresSha256"] == target["sourceFeatures"] == linear.LOCK.read_text().strip() == FEATURES
            and ref["stages"] == target["stages"] == ["W", "1", "2", "3+4", "R"]
            and ref["bands"] == list(transfer.source.BANDS)
            and ref["nights"] == 153 and ref["participants"] == 78 and ref["files"] == 306
            and target["nights"] == 44 and target["people"] == 22 and target["audit"] == AUDIT
            and target["trailingSeconds"] == 430 and scalar.PLAN == PLAN_SHA
            and all(target[k] == ref[k] for k in ("doi", "license", "attribution")),
            "Original evidence changed")
    return ref, target


def directories(*roots):
    require(len(roots) == 3 and all(root.is_absolute() and root.resolve(strict=True) == root
            and root.is_dir() and not root.stat().st_mode & 0o077 and root.stat().st_uid == os.geteuid()
            and not root.is_relative_to(ROOT) and not ROOT.is_relative_to(root) for root in roots),
            "Use canonical private directories")
    require(all(not a.is_relative_to(b) for i, a in enumerate(roots) for j, b in enumerate(roots) if i != j),
            "Directories overlap")


def stamp(path, limit):
    meta = path.lstat()
    require(stat.S_ISREG(meta.st_mode) and meta.st_nlink == 1 and 0 < meta.st_size <= limit,
            "Invalid or linked input")
    return meta.st_dev, meta.st_ino, meta.st_size, meta.st_mtime_ns, meta.st_ctime_ns


def inventory_check(cassette, telemetry):
    digests = {"PSG": set(), "Hypnogram": set()}
    for pairs, pattern, count, people in ((cassette, r"SC4[0-9]{2}[12][A-Z]", 153, 78),
                                          (telemetry, r"ST7[0-9]{2}[12]J", 44, 22)):
        slots = set()
        for name, spec in pairs.items():
            require(re.fullmatch(pattern, name) and name[:6] not in slots and set(spec) == set(digests),
                    "Invalid night slots")
            slots.add(name[:6])
            for kind, (_, digest) in spec.items():
                require(re.fullmatch("[0-9a-f]{64}", digest), "Invalid digest")
                digests[kind].add(digest)
        ids = Counter(slot[:5] for slot in slots)
        require(len(slots) == count and len(ids) == people and all(1 <= n <= 2 for n in ids.values()),
                "Incomplete study inventory")
    unique = len(digests["PSG"] | digests["Hypnogram"])
    require(all(len(d) == 197 for d in digests.values()) and unique == 394, "Repeated indexed bytes")
    return dict(psg=len(digests["PSG"]), annotations=len(digests["Hypnogram"]), distinct=unique)


def inventory(training):
    index = training/"index"
    before = stamp(index, 99999)
    data = index.read_bytes()
    require(sha256(data).hexdigest() == INDEX and stamp(index, 99999) == before, "Index drift")
    train, target = transfer.source.inventory(data), transfer.inventory(data)
    return train, target, inventory_check(train, target)


def inputs(training, target, cassette, telemetry):
    # Keep file metadata in memory only. Target content is first opened after refitting.
    result = [stamp(training/"index", 99999)]
    result.extend(stamp(transfer.source.cache_path(training, spec), 1999999) for spec in cassette.values())
    result.extend(stamp(target/digest, 60000000) for spec in telemetry.values() for _, digest in spec.values())
    require(len({item[:2] for item in result}) == len(result) == 242, "Aliased inputs")
    return result


def fit(training, cassette, ref):
    order = sorted({k[:5] for k in cassette}, key=lambda k: sha256(("cerbro-sleep-v1|"+k).encode()).digest())
    folds = [set() for _ in range(5)]
    stages = np.zeros((5, 5), dtype=np.int64)

    def rows():
        for key, item in zip(cassette, linear.nights(training, ref), strict=True):
            person, x, y, _ = item
            require(person == order.index(key[:5]) and 0 < len(y) <= 2880 and x.shape == (len(y), 37),
                    "Development night mismatch")
            folds[person % 5].add(person)
            stages[person % 5] += np.bincount(y, minlength=5)
            yield item

    gram, qr = linear.train_statistics(rows())
    observed = [dict(people=len(ids), epochs=int(counts.sum())) for ids, counts in zip(folds, stages, strict=True)]
    require(observed == ref["folds"] and np.all(stages > 0) and int(stages.sum()) == 408916
            and np.array_equal(gram[:, :, -1, -1], stages) and np.isfinite(gram).all() and np.isfinite(qr).all(),
            "Development support changed")
    budget()
    return linear.fit(gram, qr, -1, slice(0, 36))


def coefficient_bytes(models):
    require(len(models) == 2 and all(m.shape == (37, 5) and m.dtype == np.float64 and np.isfinite(m).all()
                                    for m in models), "Invalid coefficient arrays")
    return b"".join(m.astype("<f8", copy=False).tobytes(order="C") for m in models)


def checkpoint(models, scratch):
    payload = coefficient_bytes(models)
    raw = b"SLPCP001" + bytes.fromhex(PLAN_SHA) + payload
    digest = sha256(raw).hexdigest()
    require(len(raw) == scalar.SIZE == 3000, "Invalid checkpoint length")
    duplicate = None
    try:
        with tempfile.TemporaryFile(mode="w+b", dir=scratch) as writer:
            scalar.validate_descriptor(writer.fileno(), 0)
            require(writer.write(raw) == len(raw), "Short checkpoint write")
            writer.flush()
            os.fsync(writer.fileno())
            duplicate = os.dup(writer.fileno())
        restored = scalar.reload_descriptor(duplicate, digest)
        require(coefficient_bytes(tuple(np.array(block) for block in restored)) == payload,
                "Changed coefficient bits")
        return digest, restored
    finally:
        if duplicate is not None:
            os.close(duplicate)


def infer(features, models, decoded):
    require(features.dtype == np.float64 and features.ndim == 2 and 0 < len(features) <= 2880
            and features.shape[1] == 36 and np.isfinite(features).all(), "Invalid inference features")
    expected = linear.predict(features, models)
    design = np.ascontiguousarray(np.column_stack([features, np.ones(len(features))]))
    scores = []
    for model, block in zip(models, decoded, strict=True):
        original = design @ np.ascontiguousarray(model)
        loaded = design @ np.array(block, dtype=np.float64, order="C")
        require(original.tobytes() == loaded.tobytes(), "Reload changed common-path score bits")
        independent = np.empty_like(original)
        labels = np.empty(len(features), dtype=np.int64)
        for index, row in enumerate(features):
            independent[index], labels[index] = scalar.predict(row.tolist(), block)
        require(np.array_equal(labels, expected) and np.array_equal(independent.argmax(axis=1), labels)
                and np.array_equal(original.argmax(axis=1), expected), "Stage decision disagreement")
        scores.extend((original, independent))
    require(len(scores) == 4 and np.isfinite(scores).all(), "Invalid score paths")
    spread = float(np.max(np.ptp(scores, axis=0)))
    require(0 <= spread <= TOLERANCE, "Score disagreement")
    return expected, labels, spread


def tally(y, window, original, reloaded):
    require(y.ndim == 1 and all(a.shape == y.shape and a.dtype.kind in "iu" and np.isin(a, range(5)).all()
                               for a in (y, original, reloaded))
            and window.shape == y.shape and window.dtype == bool and not y[~window].any(), "Invalid evaluation rows")
    counts = {}
    for scope, take in (("full", slice(None)), ("sleepContext", window)):
        cells = 5*y[take].astype(np.int64) + original[take]
        matrix = np.bincount(cells, minlength=25).reshape(5, 5)
        direct = np.zeros((5, 5), dtype=np.int64)
        for truth, predicted in zip(y[take], reloaded[take], strict=True):
            direct[truth, predicted] += 1
        require(np.array_equal(matrix, direct) and matrix.sum() == len(cells), "Confusion mismatch")
        counts[scope] = matrix
    return counts


def reconcile(matrices, target):
    require(set(matrices) == set(SCOPES), "Unexpected evaluation scope")
    result = {}
    for scope, (epochs, hits) in SCOPES.items():
        counts = matrices[scope]
        ref = target["scopes"][scope]
        require(counts.shape == (5, 5) and counts.dtype == np.int64 and (counts >= 0).all()
                and np.array_equal(counts, ref["models"]["combined"]["confusion"])
                and counts.sum() == ref["paired"]["windows"] == epochs and counts.trace() == hits,
                "Released combined counts disagree")
        for i, item in enumerate(ref["paired"]["stages"]):
            require(counts[i, i] == item["bothCorrect"] + item["corrected"]
                    and counts[i].sum()-counts[i, i] == item["bothWrong"] + item["lost"],
                    "Released correctness margins disagree")
        require(len(ref["paired"]["stages"]) == 5, "Missing reference stage")
        result[scope] = dict(epochs=epochs, agreements=hits, disagreements=epochs-hits, confusion=counts.tolist())
    return result


def check_night(x, audit, extra):
    require(audit.shape == (4,) and audit.dtype.kind in "iu" and np.all((audit >= 0) & (audit <= 2880))
            and 0 < len(x) == int(audit[0])-int(audit[1:].sum()) and extra in (0, 10, 20)
            and x.shape == (len(x), 37) and np.isfinite(x).all(), "Invalid epoch accounting")
    scaled = x[:, 36]*int(audit[0])
    grid = np.floor(scaled)
    require(grid[0] >= 0 and grid[-1] < int(audit[0]) and np.all(np.diff(grid) > 0)
            and np.allclose(scaled, grid+.5, atol=1e-9, rtol=0), "Invalid epoch positions")


def evaluate(root, telemetry, original, decoded, ref):
    matrices = {k: np.zeros((5, 5), dtype=np.int64) for k in SCOPES}
    audit = np.zeros(4, dtype=np.int64)
    nights = Counter()
    trailing = identical = 0
    maximum = 0.
    for key, spec in sorted(telemetry.items()):
        # Exhaust a singleton reader to free the full EDF buffer before opening the next night.
        # Its local participant index is ignored. The study keys were verified separately.
        ((_, x, y, window, counts, extra),) = transfer.rows(root, {key: spec})
        check_night(x, counts, extra)
        direct, independent, spread = infer(x[:, :36], original, decoded)
        current = tally(y, window, direct, independent)
        require(current["full"].sum() == len(x) and current["sleepContext"].sum() == window.sum(),
                "Night counts disagree")
        for scope in SCOPES:
            matrices[scope] += current[scope]
        nights[key[:5]] += 1
        identical += int(np.count_nonzero(direct == independent))
        audit += counts
        trailing += extra
        maximum = max(maximum, spread)
        budget()
    require(len(nights) == 22 and all(n == 2 for n in nights.values()) and audit.tolist() == list(AUDIT.values())
            and trailing == 430 and identical == int(audit[0]-audit[1:].sum()) == 39835,
            "Incomplete transfer")
    return dict(scopes=reconcile(matrices, ref), audit=AUDIT, trailingSeconds=trailing,
                identicalDecisions=identical, decisions=int(matrices["full"].sum()),
                scorePositions=identical*5, maxScoreSpread=maximum, absoluteTolerance=TOLERANCE,
                coefficientBitsEqual=True, samePathScoreBitsEqual=True)


def generated_controls():
    # The complete malformed-input and cleanup checks live in tests/test_sleep_checkpoint.py.
    # This extra check uses generated arrays only and writes no checkpoint.
    model = np.zeros((37, 5), dtype=np.float64)
    model[np.arange(36), np.arange(36) % 5] = np.arange(36)+2
    model[-1] = [-0., .5, .5, 0., 0.]
    raw = b"SLPCP001"+bytes.fromhex(PLAN_SHA)+coefficient_bytes((model, model))
    decoded = scalar.decode(raw, sha256(raw).hexdigest())
    x = np.vstack((np.eye(36), np.zeros((1, 36))))
    expected = np.r_[np.arange(36) % 5, 1]
    first, second, diff = infer(x, (model, model), decoded)
    require(np.array_equal(first, expected) and np.array_equal(second, expected) and diff == 0
            and np.signbit(decoded[0][-1][0]), "Generated controls failed")


def run(training, target, scratch):
    runtime()
    code = pins()
    directories(training, target, scratch)
    generated_controls()
    development, reference = references()
    cassette, telemetry, unique = inventory(training)
    before = inputs(training, target, cassette, telemetry)
    models = fit(training, cassette, development)
    fingerprint, decoded = checkpoint(models, scratch)
    result = evaluate(target, telemetry, models, decoded, reference)
    directories(training, target, scratch)
    require(before == inputs(training, target, cassette, telemetry) and inventory(training) == (cassette, telemetry, unique)
            and pins() == code, "Inputs changed during the run")
    runtime()
    return dict(schema="cerebro-sleep-checkpoint-v1", protocol=PROTOCOL, planSha256=PLAN_SHA,
                codeSha256=code, scalarSha256=SCALAR_SHA, manifestSha256=MANIFEST,
                transferProtocol=reference["plan"], indexSha256=INDEX, featuresSha256=FEATURES,
                checkpointSha256=fingerprint, checkpointBytes=scalar.SIZE,
                classifier="Combined EEG and horizontal EOG. Normal equations and augmented QR.",
                training=dict(people=78, nights=153, epochs=408916),
                evaluation=dict(people=22, nights=44), indexedDigests=unique,
                **{k: reference[k] for k in ("stages", "doi", "attribution", "license")},
                limits="This checks implementation agreement on previously studied, reference-filtered epochs. "
                       "File digests cannot rule out the same people or re-encoded signals across studies. "
                       "Other models' exposure is unresolved. No clinical inference.", **result)


if __name__ == "__main__":
    try:
        candidate = encode(run(*(Path(arg) for arg in sys.argv[1:])))
        require(pins() == initial_pin and len(candidate) <= 8192, "Output or method drift")
        budget()
        sys.stdout.buffer.write(candidate)
    except Exception:
        sys.exit("No report. Check frozen inputs, runtime, checkpoint integrity, arithmetic and resources.")
