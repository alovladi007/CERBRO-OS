"""Frozen extension-aware follow-up. Only verified offline masks and coded NIfTI geometry are used."""
import argparse
from collections import Counter
from dataclasses import dataclass
import gzip
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import struct
import zlib

if __name__ == "__main__":
    for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[name] = "1"

import nibabel as nib
import numpy as np

import aneurysm_index as initial
import aneurysm_masks as masks
import aneurysm_metrics as metrics
import aneurysm_source as source

PLAN = "f218adc9c0c2936b031fbf6cafafe7e46b288933"
PLAN_SHA = "6b2908871aa45d6426df8d9e8d9dfc84d7ad69349582494fc2dfe5feb20bfa26"
INITIAL_SHA = "00980df817baf79083787d548ee6f85ef3d12e3ce34f60384e805e6d004e1172"
ROOT = source.REPO
EMPTY_FOREGROUND = np.empty(0, dtype=np.int64)
FLOORS = {"primary": 50, "replication": 25, "masks": 100}


class Blocked(ValueError):
    """Fixed aggregate failure reasons only. No source header or path is included."""


def require(test, reason):
    if not test:
        raise Blocked(reason)


@dataclass
class Header:
    grid: masks.Mask
    dtype: np.dtype
    blocks: int
    offset: int


def exact(stream, count):
    block = stream.read(count)
    require(len(block) == count, "truncated")
    return block


def descriptors(stream, offset, order):
    """Validate framing and discard unknown payloads in bounded chunks, without invoking extension codecs."""
    require(order in ("<", ">") and np.isfinite(offset) and 368 <= offset <= 4*1024**2
            and offset % 16 == 0, "offset")
    remaining = int(offset)-352
    blocks = 0
    while remaining:
        require(blocks < 128 and remaining >= 16, "blockCount")
        size, code = struct.unpack(order+"ii", exact(stream, 8))
        require(16 <= size <= remaining and size % 16 == 0 and code >= 0, "framing")
        body = size-8
        while body:
            count = min(body, 65536)
            exact(stream, count)
            body -= count
        blocks += 1
        remaining -= size
    require(blocks > 0, "blockCount")
    return blocks


def header(stream):
    raw = exact(stream, 352)
    require(raw[344:348] == b"n+1\0", "format")
    order = "<" if raw[:4] == struct.pack("<i", 348) else ">"
    require(raw[:4] == struct.pack(order+"i", 348), "format")
    h = nib.Nifti1Header(raw[:348], endianness=order, check=False)
    offset = float(h["vox_offset"])
    units = int(h["xyzt_units"]) & 7
    if not units:
        require(not any(raw[348:]) and offset == 352., "inventoryConflict")
        return None
    require(units == 2 and raw[348] and not any(raw[349:]), "extensionFlag")
    shape = tuple(map(int, h["dim"][1:4]))
    require(h["dim"][0] == 3 and min(shape) > 0 and set(map(int, h["dim"][4:])) <= {0, 1},
            "dimension")
    dtype = h.get_data_dtype()
    require(dtype.kind in "iuf" and int(h["bitpix"]) == 8*dtype.itemsize and
            float(h["scl_slope"]) in (0., 1.) and float(h["scl_inter"]) == 0., "encoding")
    blocks = descriptors(stream, offset, order)
    require(int(offset)+np.prod(shape, dtype=np.int64)*dtype.itemsize <= masks.MAX_BYTES, "size")
    require(stream.tell() == int(offset), "framing")
    try:
        code, affine = masks.geometry(h, shape)
    except masks.Ineligible as exc:
        raise Blocked(str(exc)) from None
    return Header(masks.Mask(shape, code, affine, EMPTY_FOREGROUND, 1), dtype, blocks, int(offset))


def payload(stream, meta):
    """Decode literal 0/1 labels only. Read to the declared end even when a mask is ineligible."""
    dtype, grid = meta.dtype, meta.grid
    n = int(np.prod(grid.shape))
    step = len(masks.ZERO_BLOCK)//dtype.itemsize
    valid = True
    count = 0
    chunks = []
    for start in range(0, n, step):
        length = min(step, n-start)
        raw = exact(stream, length*dtype.itemsize)
        if raw == masks.ZERO_BLOCK:
            continue
        values = np.frombuffer(raw, dtype=dtype)
        if not np.all((values == 0) | (values == 1)):
            valid = False
            continue
        occupied = np.flatnonzero(values)
        count += len(occupied)
        if count <= masks.MAX_POSITIVE and len(occupied):
            chunks.append(occupied+start)
    require(not stream.read(1), "excessPayload")
    if not valid:
        return None, "nonbinary"
    if count == 0 or count == n:
        return None, "emptyOrFilled"
    if count > masks.MAX_POSITIVE:
        return None, "foregroundLimit"
    points = np.concatenate(chunks)
    # Independent mixed-radix coordinates compared to the library used by the original checker.
    i, j, k = np.unravel_index(points, grid.shape, order="F")
    a, b, _ = grid.shape
    require(np.array_equal(points % a, i) and np.array_equal(points//a % b, j) and
            np.array_equal(points//(a*b), k), "coordinates")
    return masks.Mask(grid.shape, grid.code, grid.affine, points, 1), None


def inspect(raw, *, decode=False):
    try:
        with gzip.GzipFile(fileobj=BytesIO(raw)) as stream:
            meta = header(stream)
            if decode:
                require(meta is not None, "missingUnits")
                return payload(stream, meta)
            return meta
    except Blocked:
        raise
    except (OSError, ValueError, EOFError, zlib.error, KeyError, OverflowError, struct.error,
            nib.spatialimages.HeaderDataError) as exc:
        raise Blocked("invalidStream") from exc


def check_headers(visits, read):
    """Apply the geometry gate to all candidates before the first foreground is decoded."""
    eligible = set()
    total, blocks = 0, 0
    for names in visits.values():
        reference = None
        for key in names:
            total += 1
            item = inspect(read(key))
            if item is None:
                continue
            require(reference is None or masks.same_grid(reference, item.grid), "visitGrid")
            reference = item.grid
            blocks += item.blocks
            eligible.add(key)
    require(total == 198 and len(eligible) == 151, "inventoryConflict")
    return eligible, dict(objects=total, candidates=len(eligible), excludedNoUnits=total-len(eligible),
                          framedBlocks=blocks)


def score_visits(visits, eligible, read):
    scores = {}
    failed = Counter()
    with masks.CrossCheck() as checker:
        for visit, names in visits.items():
            rows = []
            for key in names:
                if key not in eligible:
                    continue
                mask, reason = inspect(read(key), decode=True)
                if mask is None:
                    failed[reason] += 1
                    continue
                before = checker.unsupported
                try:
                    row = checker.evaluate(mask)
                except ValueError:
                    raise Blocked("numericalDisagreement") from None
                if checker.unsupported > before:
                    failed["unsupportedCrop"] += 1
                    continue
                rows.append(row)
            if len(rows) == len(names):
                scores[visit] = rows
        checks = checker.report()
    require(checks["checkedCrops"]+sum(failed.values()) == len(eligible), "attrition")
    return scores, checks, dict(sorted(failed.items()))


def groups(visits, scores):
    partitions = metrics.split(visits)
    counts = {}
    for key, ids in partitions.items():
        complete = {p for p in ids if all(v in scores for v in visits if v[0] == p)}
        included = [v for v in visits if v[0] in complete]
        counts[key] = dict(expectedIdentifiers=len(ids), identifiers=len(complete), visits=len(included),
                           masks=sum(len(visits[v]) for v in included))
    passing = (all(counts[k]["identifiers"] >= FLOORS[k] for k in partitions) and
               sum(v["masks"] for v in counts.values()) >= FLOORS["masks"])
    if not passing:
        return {"status": "withheld", "groups": counts}
    results = {k: metrics.summarize(k, ids, visits, scores) for k, ids in partitions.items()}
    for key, row in counts.items():
        require(all(results[key][name] == value for name, value in row.items()), "attrition")
    return {"status": "measured", "bootstrapDrawsPerGroup": 10000, "groups": results}


def provenance(root):
    require(initial.digest(ROOT/"docs/ANEURYSM-EXTENSIONS-PLAN.md") == PLAN_SHA, "plan")
    record = ROOT/"docs/ANEURYSM-INDEX-RESULTS.json"
    require(initial.digest(record) == INITIAL_SHA, "originalReport")
    original = json.loads(record.read_text())
    current = initial.provenance()
    require(current["codeSha256"] == original["codeSha256"] and
            original["manifestSha256"] == source.PINS and original["planSha256"] == initial.PLAN_SHA,
            "priorMethods")
    source.release_info(root)
    spec, visits, _, _ = source.inventory(root)
    records = []
    require(initial.verified_branch(root, [*source.INFO, *source.GROUPS, *spec], spec, records)
            and len(records) == original["verifiedInputs"]
            and sha256(source.canonical(records)).hexdigest() == original["inputsSha256"], "priorInputs")
    return {
        "schema": "cerebro-aneurysm-extensions-v1", "plan": PLAN, "planSha256": PLAN_SHA,
        "originalReportSha256": INITIAL_SHA, "dataset": original["dataset"], "release": original["release"],
        "license": original["license"], "credit": original["credit"], "inputsSha256": original["inputsSha256"],
        "versions": current["versions"], "codeSha256": {**current["codeSha256"], Path(__file__).name: initial.digest(Path(__file__))},
        "methodAssignment": "unknown", "coverageFloors": FLOORS
    }, spec, visits


def run(root):
    root = source.storage(root)
    report, spec, visits = provenance(root)
    read = lambda key: source.read(root, key, spec)
    try:
        eligible, report["headers"] = check_headers(visits, read)
        scores, report["checks"], report["candidateExclusions"] = score_visits(visits, eligible, read)
        report.update(groups(visits, scores))
    except Blocked as exc:
        report.update(status="blocked", reason=str(exc))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    try:
        result = run(parser.parse_args().root)
    except (OSError, KeyError, ValueError) as exc:
        raise SystemExit(f"Release or method verification failed ({type(exc).__name__}).") from None
    print(json.dumps(result, indent=2, allow_nan=False))
