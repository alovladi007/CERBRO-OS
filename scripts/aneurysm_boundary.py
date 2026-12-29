"""Offline, aggregate-only Lausanne boundary audit. Use a separate approved closed inventory."""
import argparse
from contextlib import contextmanager
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import resource
import signal
import struct
import subprocess
import sys
import time
import warnings

if __name__ == "__main__":
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "UV_THREADPOOL_SIZE"):
        os.environ[key] = "1"
    # The historical replay launches its original Node bridge using this environment.
    for key in tuple(os.environ):
        if key.startswith("NODE_"):
            del os.environ[key]
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np
import scipy

import aneurysm_reader_check as reader
from aneurysm_reader_check import source, reference, masks, initial


ROOT = source.REPO
SCHEMA = "cerebro-aneurysm-boundary-v1"
METHOD = "cerbro-voxel-centre-boundaries-v1"
PLAN = "0a7f1454608173e4ba78ba3945c7165f12791f4f"
PLAN_SHA = "833a59a48816725c417176f10f567b656dad0c7df9068564f478f94424c52961"
STAGING_SHA = "9d21c148d6da87ab81981da1e911b3448f62e062bb4e08ae5c3f739d47deea2b"
READER_SHA = "e208b44d23d94fa7e89a01f275534816968e151c471be0f9f0511d06ae52b73e"
EXTENSIONS_SHA = "4a2ca35a7b68e1147aad6fbfe96fa340d0dd90d42ec033609e701367d6e62eed"
ORIGINAL_SHA = "00980df817baf79083787d548ee6f85ef3d12e3ce34f60384e805e6d004e1172"
INPUTS = "45335e503fbbe8cae43323eada3b3989999fb069cea9975c2b53cda87271dc15"
COMPARATOR = "web/lib/lesion-boundaries.mjs"
COMPARATOR_SHA = "eba38845c4702875d5dc4e2592faa6629d072451e67b7bc9ed9dca0cd0e9be64"
BRIDGE = "scripts/aneurysm_boundary.mjs"
FILES = ("scripts/aneurysm_boundary.py", BRIDGE, COMPARATOR, "web/lib/lesion-masks.mjs",
         "tests/test_aneurysm_boundary.py", "tests/lesion-boundaries.test.mjs")
VERSIONS = dict(python="3.12.16", numpy="2.2.6", scipy="1.15.3", nibabel="5.3.2", node="v24.24.0")
COVERAGE = {"primary": (104, 77, 85, 100, 600), "replication": (52, 41, 44, 50, 300)}
SEEDS = {"primary": 394911, "replication": 394912}
MEASURES = ("hd95Mm", "surfaceDice", "voxelDice", "stepMm", "missedFraction", "excessFraction")
SCORE_LIMIT = 1e-12
MM_LIMIT = 1e-10
TOLERANCE = 0.5
MAX_RSS_KIB = 384*1024
MAX_SECONDS = 1800


class Blocked(ValueError):
    """Fixed categories only. Never emit a path, source detail or per-mask diagnostic."""


def require(condition, category):
    if not condition:
        raise Blocked(category)


def method_lock():
    hashes = {name: initial.digest(ROOT/name) for name in FILES}
    return sha256(source.canonical(list(hashes.items()))).hexdigest(), hashes


def provenance(approved):
    lock, files = method_lock()
    require(lock == approved and files[COMPARATOR] == COMPARATOR_SHA and
            files["web/lib/lesion-masks.mjs"] == masks.MASK_SHA, "codeLock")
    require(initial.digest(ROOT/"docs/ANEURYSM-BOUNDARY-PLAN.md") == PLAN_SHA and
            initial.digest(ROOT/"docs/ANEURYSM-READER-STAGING.md") == STAGING_SHA, "plan")
    path = ROOT/"docs/ANEURYSM-READER-RESULTS.json"
    require(initial.digest(path) == READER_SHA, "readerReport")
    prior = json.loads(path.read_bytes())
    require(reader.method_lock() == (prior["codeLock"], prior["codeSha256"]) and
            prior["inputsSha256"] == INPUTS == reader.INPUTS and
            prior["originalReportSha256"] == ORIGINAL_SHA == reader.FIRST and
            prior["followupReportSha256"] == EXTENSIONS_SHA == reader.FOLLOWUP, "readerLock")
    # Checks all three historical protocols and the exact source/reader/overlap code.
    reader.provenance()
    require({**reader.VERSIONS, "scipy": scipy.__version__} == VERSIONS, "runtime")
    return {"schema": SCHEMA, "status": "measured", "scope": "synthetic-index-shifts",
            "plan": PLAN, "planSha256": PLAN_SHA, "method": METHOD, "codeLock": lock, "codeSha256": files,
            "originalReportSha256": ORIGINAL_SHA, "followupReportSha256": EXTENSIONS_SHA,
            "readerReportSha256": READER_SHA, "inputsSha256": INPUTS, "versions": VERSIONS,
            "dataset": "ds003949", "release": "1.0.1", "doi": "10.18112/openneuro.ds003949.v1.0.1",
            "license": "CC0", "credit": prior["credit"], "methodAssignment": "unknown",
            "toleranceMm": TOLERANCE, "bootstrapDrawsPerGroup": 10_000}


def layout(directory, original):
    root = source.storage(directory)
    # Only the immutable original may sit under a separate managed workspace's Git ancestor.
    require(not any(os.path.lexists(p/".git") for p in (root, *root.parents)), "workingDirectory")
    other = source.storage(original)
    require(root == other or not (root.is_relative_to(other) or other.is_relative_to(root)), "workingDirectory")
    return root, other


def file_state(folder, maximum):
    state = {}
    for child in folder.iterdir():
        require(len(state) < maximum, "contents")
        state[child.name] = reader.identity(child.lstat())
    return state


def verify_staging(root, original):
    # The three unlisted files in the original staging amendment are never opened.
    closed = file_state(root, 245)
    native = closed if root == original else file_state(original, 248)
    require(len(closed) == 245 and closed.keys() <= native.keys(), "contents")
    total = sum(identity[2] for identity in closed.values())
    if root != original:
        total += sum(identity[2] for identity in native.values())
        require(not ({v[:2] for v in closed.values()} & {v[:2] for v in native.values()}), "links")
    require(total <= 60_000_000, "storage")
    visits, items = reader.verify_inputs(root)
    require(len(items) == 242, "contents")
    expected = dict(items)
    for name, digest in source.PINS.items():
        key = "metadata/"+name
        info = closed[source.private_path(root, key).name]
        expected[key] = reader.Object(info[2], digest, info)
    for key, item in expected.items():
        filename = source.private_path(root, key).name
        require(item.identity == closed[filename], "sourceChanged")
        if key not in items:
            with reader.verified_stream(root, key, item.size, previous=item):
                pass
        if root != original:
            other = reader.Object(item.size, item.sha256, native[filename])
            with reader.verified_stream(original, key, item.size, previous=other):
                pass
    require(closed == file_state(root, 245) and native == file_state(original, 248), "sourceChanged")
    return visits, items, closed, native


def exact_replay(root):
    previous = reference.run(root)
    serialized = (json.dumps(previous, indent=2, allow_nan=False)+"\n").encode("utf-8")
    require(sha256(serialized).hexdigest() == EXTENSIONS_SHA, "priorReplay")
    return previous


def resources(start):
    # Python executes the historical replay in process. All Node children
    # (version probes, prior overlap and new comparator) run strictly serially.
    parent = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    child = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    return {"elapsedSeconds": round(time.monotonic()-start, 3), "parentPeakKiB": parent,
            "largestChildPeakKiB": child, "sumPeaksKiB": parent+child, "limitKiB": MAX_RSS_KIB,
            "limitSeconds": MAX_SECONDS}


def guard(child=None):
    peak = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    if child is not None:
        # Linux retains a child's high-water mark after a transient buffer has been freed.
        with open(f"/proc/{child.pid}/status", encoding="ascii", errors="replace") as handle:
            mark = next((line.split() for line in handle if line.startswith("VmHWM:")), None)
        require(mark and mark[2] == "kB", "child")
        peak = max(peak, int(mark[1]))
    require(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss + peak <= MAX_RSS_KIB, "memory")


@contextmanager
def bridge():
    with subprocess.Popen(["node", "--v8-pool-size=1", "--max-old-space-size=64", "--max-semi-space-size=2",
                           "--expose-gc", str(ROOT/BRIDGE)], cwd=ROOT, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, close_fds=True,
                          env=reader.child_environment()) as child:
        try:
            yield child
            child.stdin.write(b"D")
            require(reply(child, final=True) == {"done": True}, "child")
            child.stdin.close()
            require(child.wait(timeout=15) == 0 and not child.stdout.read(1), "child")
        finally:
            if child.poll() is None:
                child.kill()
                child.wait(timeout=15)
    guard()


def reply(child, *, final=False):
    child.stdin.flush()
    line = child.stdout.readline(4096)
    require(0 < len(line) < 4096 and line.endswith(b"\n"), "child")
    if not final:
        guard(child)
    message = json.loads(line)
    require(isinstance(message, dict), "child")
    return message


def write_offsets(child, offsets):
    require(0 < len(offsets) <= masks.MAX_POSITIVE and offsets.dtype == np.dtype("<u4"), "offsets")
    raw = memoryview(offsets).cast("B")
    for i in range(0, len(raw), 16384):
        part = raw[i:i+16384]
        require(child.stdin.write(part) == len(part), "child")


def serialized_grid(mask, xyz):
    data = masks.crop(mask, xyz)
    require(data is not None and data["space"] == mask.code, "crop")
    shape = data["shape"]
    lo = np.maximum(0, xyz.min(axis=1)-1)
    hi = np.minimum(mask.shape, xyz.max(axis=1)+2)
    require(tuple(hi-lo) == shape, "crop")
    original = np.array(data["affine"], dtype=np.float64)
    encoded = original.astype("<f4").astype(np.float64)
    local = mask.affine[:3].copy()
    local[:, 3] += local[:, :3] @ lo
    require(np.isfinite(encoded).all() and masks.agree(local, encoded, shape) and
            masks.agree(original, encoded, shape), "geometry")
    codes = np.asarray(data.pop("points"), dtype="<u4")
    check = offsets(xyz, lo, shape)
    require(np.array_equal(check, codes), "offsets")
    return shape, lo, original, encoded[:, :3], codes


def offsets(coords, lo, shape):
    # Convert native coordinates only after face clipping. A flat offset
    # cannot reveal wrapping between two different rows or planes.
    x, y, z = (axis-start for axis, start in zip(coords, lo))
    require(all(np.all((values >= 0) & (values < n)) for values, n in zip((x, y, z), shape)), "crop")
    return np.asarray(x+shape[0]*(y+shape[1]*z), dtype="<u4")


def native_shift(xyz, native_shape, lo, shape, axis, sign):
    keep = (xyz[axis]+sign >= 0) & (xyz[axis]+sign < native_shape[axis])
    require(keep.any(), "emptyShift")
    moved = xyz[:, keep]
    moved[axis] += sign
    return offsets(moved, lo, shape)


def boundary_points(codes, shape, linear):
    from scipy.ndimage import binary_erosion, generate_binary_structure

    # Reversing the dimensions preserves x-fast offsets in C-contiguous
    # storage. Erode on the finite crop and retain only the boundary.
    filled = np.zeros(shape[::-1], dtype=bool)
    filled.reshape(-1)[codes] = True
    require(np.count_nonzero(filled) == len(codes), "offsets")
    eroded = binary_erosion(filled, structure=generate_binary_structure(3, 1),
                            iterations=1, border_value=0)
    np.logical_xor(filled, eroded, out=filled)
    del eroded
    require(0 < np.count_nonzero(filled) <= 150_000, "boundaryCount")
    flat = np.flatnonzero(filled)
    del filled
    x = flat % shape[0]
    y = flat // shape[0] % shape[1]
    z = flat // (shape[0]*shape[1])
    # Same serialized sform and multiply/add order as the JS implementation.
    # Each mask has the same translation, so subtracting the common origin yields zero.
    points = np.empty((len(flat), 3), dtype=np.float64)
    for j, (a, b, c) in enumerate(linear):
        points[:, j] = a*x+b*y+c*z
    require(np.isfinite(points).all(), "geometry")
    return points


def directed(a, b):
    from scipy.spatial import cKDTree

    distances, _ = cKDTree(b).query(a, k=1, p=2, eps=0, distance_upper_bound=np.inf, workers=1)
    require(np.isfinite(distances).all() and np.min(distances) >= 0, "reference")
    outside = int(np.count_nonzero(distances > TOLERANCE))
    index = (19*len(distances)+19)//20-1
    distances.partition(index)
    return outside, float(distances[index])


def expected(a, b, dice):
    missed, ref95 = directed(a, b)
    excess, pred95 = directed(b, a)
    return {"referencePoints": len(a), "predictedPoints": len(b), "missedPoints": missed, "excessPoints": excess,
            "reference95Mm": ref95, "predicted95Mm": pred95, "hd95Mm": max(ref95, pred95),
            "surfaceDice": (len(a)+len(b)-missed-excess)/(len(a)+len(b)), "voxelDice": dice}


def validate(actual, target, n):
    require(isinstance(actual, dict) and actual.get("method") == METHOD and actual.get("status") == "measured"
            and actual.get("toleranceMm") == TOLERANCE and actual.get("voxels") == n, "comparison")
    distance_error = dice_error = 0.
    for key, value in target.items():
        found = actual.get(key)
        require(type(found) in (int, float) and math.isfinite(found) and found >= 0, "numerics")
        error = abs(found-value)
        if key.endswith("Mm"):
            require(error <= MM_LIMIT, "distance")
            distance_error = max(distance_error, error)
        elif key.endswith("Dice"):
            require(found <= 1 and error <= SCORE_LIMIT, "dice")
            dice_error = max(dice_error, error)
        else:
            require(type(found) is int and found == value, "boundaryCount")
    require(actual["hd95Mm"] == max(actual["reference95Mm"], actual["predicted95Mm"]), "distance")
    return distance_error, dice_error


def identity(response, points, n):
    require(response.get("rejected") == 3, "affineControl")
    errors = validate(response.get("identity"),
                      dict(referencePoints=points, predictedPoints=points, missedPoints=0, excessPoints=0,
                           reference95Mm=0., predicted95Mm=0., hd95Mm=0., surfaceDice=1., voxelDice=1.), n)
    require(errors == (0., 0.), "identity")


def swapped(data):
    return {**data, "referencePoints": data["predictedPoints"], "predictedPoints": data["referencePoints"],
            "missedPoints": data["excessPoints"], "excessPoints": data["missedPoints"],
            "reference95Mm": data["predicted95Mm"], "predicted95Mm": data["reference95Mm"]}


def displacement(data, step, clipped):
    if clipped:
        return
    require(data["referencePoints"] == data["predictedPoints"] and data["hd95Mm"] <= step+MM_LIMIT, "stepBound")
    if step < TOLERANCE-MM_LIMIT:
        require(data["missedPoints"] == data["excessPoints"] == 0, "stepBound")


def verify_shift(response, truth, overlap, clipped, step, n):
    counts = response.get("overlap")
    require(type(response.get("clipped")) is int and response["clipped"] == clipped and
            isinstance(counts, list) and all(type(v) is int for v in counts) and
            tuple(counts) == tuple(overlap[:3]), "overlap")
    fwd, rev = response.get("forward"), response.get("reverse")
    errors = [validate(fwd, truth, n), validate(rev, swapped(truth), n)]
    direct = {key: fwd[key] for key in truth}
    errors.append(validate(rev, swapped(direct), n))
    for record in (truth, fwd, rev):
        displacement(record, step, clipped)
    values = (fwd["hd95Mm"], fwd["surfaceDice"], fwd["voxelDice"], step,
              fwd["missedPoints"]/fwd["referencePoints"], fwd["excessPoints"]/fwd["predictedPoints"])
    return values, tuple(map(max, zip(*errors)))


def one(mask, child):
    xyz = np.array(np.unravel_index(mask.foreground, mask.shape, order="F"))
    _, overlaps = masks.shifts(mask, xyz)
    shape, lo, original, linear, codes = serialized_grid(mask, xyz)
    n = math.prod(shape)
    ref = boundary_points(codes, shape, linear)
    child.stdin.write(struct.pack("<c5I12d", b"C", *shape, mask.code, len(codes), *original.flat))
    write_offsets(child, codes)
    identity(reply(child), len(ref), n)
    values, errors, clipped_cases = [], [], 0
    for axis in range(3):
        step = math.hypot(*linear[:, axis])
        require(math.isfinite(step) and step > 0, "step")
        for sign in (-1, 1):
            shifted = native_shift(xyz, mask.shape, lo, shape, axis, sign)
            clipped = len(codes)-len(shifted)
            clipped_cases += int(clipped > 0)
            overlap = overlaps[len(values)]
            require(clipped == overlap[2]-overlap[1] and len(shifted) == overlap[0]+overlap[1], "clipping")
            pred = boundary_points(shifted, shape, linear)
            truth = expected(ref, pred, overlap[3])
            del pred
            child.stdin.write(struct.pack("<I", len(shifted)))
            write_offsets(child, shifted)
            row, error = verify_shift(reply(child), truth, overlap, clipped, step, n)
            values.append(row)
            errors.append(error)
    require(len(values) == len(overlaps) == 6, "directions")
    return np.mean(values, axis=0), tuple(map(max, zip(*errors))), clipped_cases


def summarize(group, people, visits, scores):
    individuals = []
    num_visits = num_masks = 0
    for person in people:
        keys = [key for key in visits if key[0] == person]
        require(keys, "coverage")
        if any(key not in scores for key in keys):
            continue
        require(all(len(scores[key]) == len(visits[key]) > 0 for key in keys), "coverage")
        individuals.append(np.mean([np.mean(scores[key], axis=0) for key in keys], axis=0))
        num_visits += len(keys)
        num_masks += sum(len(visits[key]) for key in keys)
    rows = np.asarray(individuals, dtype=np.float64)
    require(len(rows) > 0 and rows.shape == (len(individuals), len(MEASURES)) and np.isfinite(rows).all(),
            "coverage")
    generator = np.random.Generator(np.random.PCG64(SEEDS[group]))
    draws = np.concatenate([rows[generator.integers(len(rows), size=(500, len(rows))), 0].mean(axis=1)
                            for _ in range(20)])
    return {"expectedIdentifiers": len(people), "identifiers": len(rows), "visits": num_visits,
            "masks": num_masks, "directions": 6*num_masks, "means": dict(zip(MEASURES, rows.mean(axis=0).tolist())),
            "seed": SEEDS[group], "meanHd95IntervalMm": np.quantile(draws, [.025, .975], method="linear").tolist()}


def groups(visits, scores, previous):
    partitions = reference.metrics.split(visits)
    results = {}
    for group, required in COVERAGE.items():
        summary = summarize(group, partitions[group], visits, scores)
        original = previous["groups"][group]
        for key, value in zip(("expectedIdentifiers", "identifiers", "visits", "masks", "directions"), required):
            require(summary[key] == original[key] == value, "coverage")
        require(abs(summary["means"]["voxelDice"]-original["means"]["dice"]) <= SCORE_LIMIT, "priorDice")
        results[group] = summary
    return results


def compare_one(root, key, item, child):
    _, meta, labels = reader.python_mask(root, key, item, decode=True)
    mask = masks.Mask(meta.grid.shape, meta.grid.code, meta.grid.affine, labels, 1)
    return one(mask, child)


def comparison(root, visits, items, previous):
    def read(key):
        item = items[key]
        with reader.verified_stream(root, key, item.size, previous=item) as (stream, _):
            return b"".join(iter(lambda: stream.read(reader.CHUNK), b""))

    eligible, headers = reference.check_headers(visits, read)
    require(headers == previous["headers"] == {"objects": 198, "candidates": 151, "excludedNoUnits": 47,
                                               "framedBlocks": 151}, "coverage")
    scores = {}
    deviations = []
    seen = set()
    clipped = 0
    with bridge() as child:
        for visit, names in visits.items():
            visit_rows = []
            for key in names:
                if key not in eligible:
                    continue
                require(key not in seen, "coverage")
                row, error, count = compare_one(root, key, items[key], child)
                seen.add(key)
                deviations.append(error)
                visit_rows.append(row)
                clipped += count
            if len(visit_rows) == len(names):
                scores[visit] = visit_rows
    require(seen == eligible and len(seen) == 151, "coverage")
    distance, dice = map(max, zip(*deviations))
    checks = {"identities": len(seen), "affineRejections": 3*len(seen), "exactShiftedForegrounds": 6*len(seen),
              "independentComparisons": 6*len(seen), "swaps": 6*len(seen), "clippedShifts": clipped,
              "unclippedStepChecks": 6*len(seen)-clipped,
              "maxDistanceDiscrepancyMm": distance, "maxDiceDiscrepancy": dice}
    return {"headers": headers, "checks": checks, "groups": groups(visits, scores, previous)}


def run(directory, original, approved):
    report = provenance(approved)
    root, other = layout(directory, original)
    frozen = verify_staging(root, other)
    visits, items, _, _ = frozen
    previous = exact_replay(root)
    guard()
    require(frozen == verify_staging(root, other), "sourceChanged")
    results = comparison(root, visits, items, previous)
    require((root, other) == layout(directory, original) and frozen == verify_staging(root, other),
            "sourceChanged")
    require(report == provenance(approved), "codeLock")
    guard()
    return {**report, "verifiedInputs": len(items), "verifiedListings": len(source.PINS),
            "exactPriorReplay": True, **results}


def timeout(*_):
    raise Blocked("timeout")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("lock", help="Show the method digest without opening any study data.")
    verify = actions.add_parser("verify", help="Run only after approval and generated controls.")
    verify.add_argument("directory", type=Path, help="Closed private working inventory outside Git.")
    verify.add_argument("--original", type=Path, required=True, help="Original private source inventory.")
    verify.add_argument("--code-sha256", required=True, help="Published method digest supplied independently.")
    args = parser.parse_args()
    if args.action == "lock":
        print(method_lock()[0])
        return 0
    start = time.monotonic()
    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(MAX_SECONDS)
    result = {"schema": SCHEMA, "status": "blocked"}
    try:
        require(sys.platform.startswith("linux") and len(os.sched_getaffinity(0)) == 1, "singleCPU")
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            measured = run(args.directory, args.original, args.code_sha256)
        receipt = json.dumps(measured, indent=2, sort_keys=True, allow_nan=False)
        usage = resources(start)
        require(usage["largestChildPeakKiB"] > 0 and usage["sumPeaksKiB"] <= MAX_RSS_KIB, "memory")
        require(time.monotonic()-start <= MAX_SECONDS, "timeout")
    except Blocked as error:
        result["reason"] = str(error)
    except (reader.Blocked, reference.Blocked, masks.Ineligible):
        result["reason"] = "priorGates"
    except (KeyboardInterrupt, subprocess.TimeoutExpired):
        result["reason"] = "interrupted"
    except MemoryError:
        result["reason"] = "memory"
    except Exception:
        result["reason"] = "inputOrRuntime"
    finally:
        signal.alarm(0)
    if "reason" in result:
        receipt = json.dumps(result, indent=2, sort_keys=True)
    print(json.dumps(resources(start), sort_keys=True), file=sys.stderr)
    print(receipt)
    return int("reason" in result)


if __name__ == "__main__":
    raise SystemExit(main())
