"""One offline execution of the prespecified digital motion challenge on a fixed scanner phantom."""
from collections import Counter
from hashlib import sha256
import gzip
from io import BytesIO
from itertools import product
import json
import math
import os
from pathlib import Path
import platform
import resource
import sys
from typing import NamedTuple

THREADS = ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
if __name__ == "__main__":
    for key in THREADS:
        os.environ[key] = "1"

import nibabel as nib
import numpy as np
import scipy
from scipy.ndimage import map_coordinates
from scipy.spatial.transform import Rotation

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent))
import epi_water_source as source
import epi_water_phantom as original
import fmri_motion_qc as qc
import fmri_realign as rigid

PLAN = "01a52ae261d0e7045722b7d53ac639d67f245cba"
ORIGINAL = "docs/EPI-WATER-PHANTOM-RESULTS.json"
PINS = {
    "docs/EPI-MOTION-RECOVERY-PLAN.md": "976e5d3394a667eb97ec6f389c3420c191a3f48b6ffc623a23a511b3bd10384b",
    "docs/EPI-WATER-PHANTOM-PLAN.md": "88ae685db17300d02c66be347c51b1366c1452bc510826706d45d1c8be830881",
    ORIGINAL: "6dc9f9fb459b28da75d4f8bdc7e55540d47fdcc1e855288bdb36ff09f9e55193",
    "scripts/epi_water_source.py": "bed17e3a71e1b66c08a1621137bba96d173f21c5940884d962c8bc6a5ca6343f",
    "scripts/epi_water_phantom.py": "9dc0849fdb8634f969548f9c647df7ac12b1d634b65d98834329d2a985d3fd22",
    "scripts/fmri_motion_qc.py": "7461a8d972d2b9eed55f2a6652dc70f1c85c3367e6e8046b71b1315b9a47e63f",
    "scripts/fmri_realign.py": "558d96342a6b46d086dfebc38c6e5d670710f41c7bfc0ce02fa6a53945fa9b71",
    "scripts/fmri_slice_timing.py": "7ab93e352678a8df38131c526b5e06955947ad225fbe2d58e40fae7e5e76d6b4",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
}
REFUSALS = {
    "Insufficient spatial contrast": "insufficient-contrast",
    "Motion fit failed or reached limit": "fit-or-limit",
    "Fit samples outside acquired image": "fit-field-loss",
    "Poor motion fit": "poor-correlation",
}
MAX_BYTES = 200_000_000
CUTOFF, RADIUS, TIE = .5, 50., 1e-7


class Blocked(ValueError):
    """Only these fixed messages may be emitted on failed verification."""


def require(ok, message):
    if not ok:
        raise Blocked(message)


def memory():
    require(sys.platform.startswith("linux") and resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*1024 < MAX_BYTES,
            "Linux resident memory gate failed")


def provenance():
    for path, expected in PINS.items():
        file = ROOT/path
        require(not file.is_symlink() and sha256(file.read_bytes()).hexdigest() == expected,
                "Published method or protocol changed")
    previous = json.loads((ROOT/ORIGINAL).read_bytes())
    require(previous["protocolCommit"] == original.PLAN and previous["sourceCommit"] == source.RELEASE and
            previous["gitAnnexMd5"] == source.ANNEX_MD5 and original.REFERENCE == 4 and
            previous["files"] == {k: dict(bytes=v[0], sha256=v[1]) for k, v in source.PINS.items()},
            "Previous source commitment mismatch")
    for module in (original, source, qc, rigid, original.slices, sys.modules["physionet_fetch"]):
        name = module.__name__+".py"
        require(Path(module.__file__).resolve() == HERE.with_name(name) and "scripts/"+name in PINS,
                "Unexpected operator module")
    return previous, {**PINS, "scripts/"+HERE.name: sha256(HERE.read_bytes()).hexdigest()}


def versions():
    values = dict(python=platform.python_version(), numpy=np.__version__, scipy=scipy.__version__,
                  nibabel=nib.__version__)
    require(platform.python_implementation() == "CPython" and values == dict(
        python="3.12.16", numpy="2.2.6", scipy="1.15.3", nibabel="5.3.2") and
        all(os.environ.get(k) == "1" for k in THREADS[:4]) and
        all(os.environ.get(k, "1") == "1" for k in THREADS[4:]), "Numerical environment differs")
    return values


def verified_source(root):
    folder = source.storage(root)
    for key in source.PINS:
        item = (folder/Path(key).name).lstat()
        require(item.st_uid == os.getuid() and not item.st_mode & 0o077, "Require owner-only source files")
    # All five objects checked by the original offline reader. No acquisition path.
    return source.metadata(folder), source.read(folder, source.IMAGE)


def read_frame(raw, metadata, prior_geometry):
    """Use a lazy NIfTI proxy. Verify the entire gzip stream but decode only frame 4."""
    with gzip.GzipFile(fileobj=BytesIO(raw), mode="rb") as stream:
        size = 0
        while chunk := stream.read(256*1024):
            size += len(chunk)
            require(size <= 32*1024**2, "Expanded image exceeds the bound")
        stream.seek(0)
        image = nib.Nifti1Image.from_file_map({"image": nib.FileHolder(fileobj=stream)}, mmap=False)
        require(original.shape_check(image, metadata) == prior_geometry and image.shape == (64, 64, 24, 150)
                and size == image.dataobj.offset+2*math.prod(image.shape), "Image geometry or length changed")
        frame = np.asarray(image.dataobj[..., original.REFERENCE], dtype=np.float64)
        require(np.isfinite(frame).all(), "Nonfinite reference")
        return frame, image.affine.copy(), image.header.copy()


def commitments(fit, measurement):
    require(fit.shape == measurement.shape and fit.dtype == measurement.dtype == bool and
            measurement.any() and np.all(fit[measurement]), "Invalid evaluation masks")
    return {name: sha256(mask.astype(np.uint8).tobytes(order="C")).hexdigest()
            for name, mask in (("fit", fit), ("measurement", measurement))}


class Command(NamedTuple):
    index: int
    level: str
    value: float

    @property
    def kind(self):
        return "sham" if self.index < 0 else "translation" if self.index < 3 else "rotation"

    def parameters(self):
        params = np.zeros(6)
        if self.index >= 0:
            params[self.index] = self.value
        return params


SHAM = Command(-1, "zero", 0.)
COMMANDS = tuple(Command(i, level, sign*magnitude)
                 for i in range(6)
                 for level, magnitude in zip(("low", "high"), (.25, 1.) if i < 3 else (.005, .020), strict=True)
                 for sign in (-1, 1))


def compare(checks, label, a, b, limit=1e-7):
    require(np.shape(a) == np.shape(b), "Check dimensions changed")
    error = float(np.max(np.abs(np.asarray(a)-b)))
    require(math.isfinite(error) and error < limit, "Independent check failed for "+label)
    checks[label] = max(checks.get(label, 0.), error)


def axes(angles):
    """Right-handed extrinsic XYZ rotations for column vectors."""
    x, y, z = map(math.cos, angles)
    a, b, c = map(math.sin, angles)
    rx = np.array([[1., 0, 0], [0, x, -a], [0, a, x]])
    ry = np.array([[y, 0, b], [0, 1., 0], [-b, 0, y]])
    rz = np.array([[z, -c, 0], [c, z, 0], [0, 0, 1.]])
    return rz @ ry @ rx


def center_mm(shape, affine):
    return affine[:3, :3] @ ((np.asarray(shape)-1)/2) + affine[:3, 3]


def snapped(points):
    rounded = np.rint(points)
    return np.where(abs(points-rounded) <= 1e-8, rounded, points)


def corners(frame, points):
    """Direct eight-corner interpolation, including a fully finite field boundary."""
    top = np.array(frame.shape)-1
    inside = np.all((points >= 0) & (points <= top), axis=1)
    result = np.zeros(len(points))
    keep = points[inside]
    lo = np.floor(keep).astype(np.intp)
    frac = keep-lo
    values = np.zeros(len(keep))
    for corner in product((0, 1), repeat=3):
        where = np.minimum(lo+corner, top)
        weight = np.where(corner, frac, 1-frac).prod(axis=1)
        values += weight*frame[tuple(where.T)]
    result[inside] = values
    return result


def challenge(frame, affine, command, checks):
    """Sample the inverse of the commanded world map, in bounded batches."""
    require(frame.ndim == 3 and frame.dtype == np.float64 and np.isfinite(frame).all() and
            affine.shape == (4, 4) and np.isfinite(affine).all(), "Invalid reference or geometry")
    center = center_mm(frame.shape, affine)
    params = command.parameters()
    rotation = axes(params[3:])
    transform = np.eye(4)
    transform[:3, :3] = rotation
    transform[:3, 3] = center+params[:3]-rotation @ center
    inverse = np.linalg.solve(affine, np.linalg.solve(transform, affine))
    # This alternative acts directly on physical coordinates using a single-axis
    # rotation vector. Every generated command contains at most one nonzero angle.
    alternative = Rotation.from_rotvec(params[3:])
    result = np.empty(frame.shape)
    for start in range(0, frame.size, 8192):
        stop = min(start+8192, frame.size)
        voxels = np.column_stack(np.unravel_index(np.arange(start, stop), frame.shape))
        indices = voxels @ inverse[:3, :3].T + inverse[:3, 3]
        world = nib.affines.apply_affine(affine, voxels)
        backwards = alternative.apply(world-center-params[:3], inverse=True)+center
        direct = np.linalg.solve(affine[:3, :3], (backwards-affine[:3, 3]).T).T
        compare(checks, "inverseIndex", indices, direct)
        values = map_coordinates(frame, snapped(indices).T, order=1, mode="constant", cval=0., prefilter=False)
        compare(checks, "trilinearIntensity", values, corners(frame, snapped(direct)), 1e-6)
        result.ravel()[start:stop] = values
    if command == SHAM:
        require(frame.tobytes(order="C") == result.tobytes(order="C"), "Sham changed the reference")
    return result


def rms(offsets, target, estimate, checks, label):
    """Direct point errors and a separate moment calculation, in centered world mm."""
    r, d = target
    u, e = estimate
    residual = (offsets @ r.T + d) - (offsets @ u.T + e)
    error = math.sqrt(float(np.mean(np.sum(residual**2, axis=1))))
    centroid = offsets.mean(axis=0)
    centered = offsets-centroid
    covariance = centered.T @ centered / len(offsets)
    diff = r-u
    bias = diff @ centroid+d-e
    squared = float(np.trace(diff @ covariance @ diff.T) + bias @ bias)
    require(math.isfinite(squared) and squared >= 0, "Invalid RMS check")
    compare(checks, label, error, math.sqrt(squared))
    return error


def baseline(command, offsets, center, affine, shape, checks):
    params = command.parameters()
    r, d = axes(params[3:]), params[:3]
    moved = offsets @ r.T + d
    recovered = Rotation.from_rotvec(params[3:]).apply(moved-d, inverse=True)
    compare(checks, "roundTripMm", recovered, offsets)
    indices = np.linalg.solve(affine[:3, :3], (moved+center-affine[:3, 3]).T).T
    indices = snapped(indices)
    require(np.all((indices >= 0) & (indices <= np.array(shape)-1)), "Known map outside field")
    value = rms(offsets, (r, d), (np.eye(3), np.zeros(3)), checks, "baselineMomentMm")
    analytic = abs(command.value)
    if command.kind == "rotation":
        perpendicular = np.delete(offsets, command.index-3, axis=1)
        radius = math.sqrt(float(np.mean(np.sum(perpendicular**2, axis=1))))
        analytic = 2*abs(math.sin(command.value/2))*radius
    compare(checks, "baselineAnalyticMm", value, analytic)
    return value, (r, d)


def displacement(params, checks):
    fd = float(qc.displacement(np.stack((np.zeros(6), params)), RADIUS)[0])
    direct = math.fsum(abs(v)*(1 if i < 3 else RADIUS) for i, v in enumerate(params))
    compare(checks, "fdMm", fd, direct, 1e-10)
    return fd


def classify(improvement):
    require(math.isfinite(improvement), "Nonfinite improvement")
    if abs(improvement) <= TIE:
        return "tied"
    return "improved" if improvement > 0 else "worse"


def design(command):
    return dict(kind=command.kind, axis="XYZ"[command.index % 3] if command != SHAM else None,
                level=command.level, command=command.value,
                unit="rad" if command.kind == "rotation" else "mm" if command != SHAM else None)


def fit_pair(frame, moving, affine, header, fit):
    """The estimator sees a single pair and one fit mask. Unknown failures stop the study."""
    pair = nib.Nifti1Image(np.stack((frame, moving), axis=-1), affine, header.copy())
    pair.set_data_dtype(np.float64)
    require(np.array_equal(pair.affine, affine) and pair.header.get_zooms() == header.get_zooms()
            and pair.dataobj.dtype == np.float64, "Pair geometry or precision changed")
    try:
        return rigid.estimate_motion(pair, fit, 0, 6., .10, .90), None
    except ValueError as exc:
        if str(exc) in REFUSALS:
            return None, REFUSALS[str(exc)]
        raise Blocked("Unexpected fit failure") from None


def score(frame, affine, header, fit, points, command, checks):
    center = center_mm(frame.shape, affine)
    offsets = nib.affines.apply_affine(affine, points)-center
    initial, target = baseline(command, offsets, center, affine, frame.shape, checks)
    truth_fd = displacement(command.parameters(), checks)
    require(truth_fd == {"low": .25, "high": 1., "zero": 0.}[command.level], "Command FD mismatch")
    row = dict(**design(command), truthFdMm=truth_fd, baselineRmsMm=initial,
               status="refused", reason=None, fit=None)
    moving = challenge(frame, affine, command, checks)
    info, refusal = fit_pair(frame, moving, affine, header, fit)
    if refusal:
        return dict(row, reason=refusal)
    motion, correlations = info["motion"], info["correlations"]
    require(motion.shape == (2, 6) and correlations.shape == (2, 2) and
            np.isfinite(motion).all() and np.isfinite(correlations).all() and
            np.all(motion[0] == 0) and np.all(correlations[0] == 1) and
            np.all(np.abs(correlations) <= 1+1e-12) and info["reference"] == 0 and
            info["fitVoxels"] == min(2048, int(fit[1:-1, 1:-1, 1:-1].sum())),
            "Invalid fit output")
    p = motion[1]
    start, end = map(float, correlations[1])
    require(np.all(abs(p) < .9999*np.repeat([6., .1], 3)) and end >= .9 and end+1e-7 >= start,
            "Inconsistent fit acceptance")
    estimate = axes(p[3:]), p[:3]
    compare(checks, "centerMm", center, info["centerMm"])
    pull = rigid._pull(affine, info["centerMm"], p)
    mapped = rigid._points(pull, points)
    compare(checks, "fittedMapMm", nib.affines.apply_affine(affine, mapped),
            offsets @ estimate[0].T + estimate[1] + center)
    if not rigid._inside(mapped, frame.shape).all():
        return dict(row, reason="measurement-field-loss")
    common = np.zeros_like(fit)
    common[tuple(info["xyz"].T)] = True
    require(common[tuple(points.T)].all(), "Measurement mask lost fit coverage")
    error = rms(offsets, target, estimate, checks, "fittedMomentMm")
    fd = displacement(p, checks)
    fitted = dict(rmsMm=error, improvementMm=initial-error, fdMm=fd,
                  initialCorrelation=start, finalCorrelation=end)
    if command != SHAM:
        off_axis = math.fsum(abs(value)*(1 if i < 3 else RADIUS)
                             for i, value in enumerate(p) if i != command.index)
        fitted.update(signedEstimate=float(p[command.index]), offAxisFdMm=off_axis, aboveLimit=fd > CUTOFF,
                      fdDecision="correct" if (fd > CUTOFF) == (truth_fd > CUTOFF) else "incorrect")
    return dict(row, status=classify(initial-error), fit=fitted)


def counts(rows, categories):
    hist = Counter(rows)
    require(hist.keys() <= set(categories), "Unexpected category")
    return {key: hist[key] for key in categories}


def summarize(cases):
    require(len(cases) == 24, "Incomplete command set")
    for row, command in zip(cases, COMMANDS, strict=True):
        require(design(command).items() <= row.items(), "Unexpected command or order")
        if row["status"] == "refused":
            require(row["fit"] is None and row["reason"] in (*REFUSALS.values(), "measurement-field-loss"),
                    "Invalid refusal")
        else:
            require(row["reason"] is None and row["fit"] is not None and
                    row["status"] == classify(row["fit"]["improvementMm"]), "Invalid fitted case")

    def statuses(rows):
        return counts((r["status"] for r in rows), ("improved", "tied", "worse", "refused"))

    overall = statuses(cases)
    cells, fd = {}, {}
    for level in ("low", "high"):
        subset = [r for r in cases if r["level"] == level]
        decisions = (r["fit"]["fdDecision"] if r["fit"] else "unavailable" for r in subset)
        fd[level] = counts(decisions, ("correct", "incorrect", "unavailable"))
        cells[level] = {kind: statuses(r for r in subset if r["kind"] == kind)
                        for kind in ("translation", "rotation")}
    reasons = Counter(r["reason"] for r in cases if r["status"] == "refused")
    pairs = []
    for negative, positive in zip(cases[::2], cases[1::2], strict=True):
        diff = None
        if negative["fit"] and positive["fit"]:
            diff = abs(negative["fit"]["signedEstimate"] + positive["fit"]["signedEstimate"])
        pairs.append(dict(kind=negative["kind"], axis=negative["axis"], level=negative["level"],
                          absoluteSum=diff, unit=negative["unit"]))
    return dict(primary=dict(improved=overall["improved"], total=24, fraction=overall["improved"]/24),
                counts=overall, byLevelAndKind=cells, refusalReasons=dict(reasons), fdByLevel=fd,
                signPairs=pairs)


def evaluate(frame, affine, header, fit, measurement):
    masks = commitments(fit, measurement)
    points = np.argwhere(measurement)
    checks = {}
    sham = score(frame, affine, header, fit, points, SHAM, checks)
    result = sham["fit"]
    require(result is not None and result["rmsMm"] <= 1e-6 and result["fdMm"] <= 1e-6 and
            abs(result["finalCorrelation"]-1) <= 1e-8, "Sham control failed")
    cases = [score(frame, affine, header, fit, points, command, checks) for command in COMMANDS]
    require(masks == commitments(fit, measurement), "Mask changed during study")
    return dict(maskSha256=masks, maxErrors=checks, sham=dict(imageBitwiseEqual=True, **result),
                cases=cases, **summarize(cases))



def run(root):
    memory()
    runtime = versions()
    previous, methods = provenance()
    metadata, raw = verified_source(root)
    frame, affine, header = read_frame(raw, metadata, previous["geometry"])
    del raw
    fit, sectors, mask = original.masks(frame)
    measurement = sectors > 0
    require(mask == previous["mask"] and int(measurement.sum()) == previous["nativeQc"]["voxels"] and
            int(fit.sum()) == mask["fitMaskVoxels"] and
            np.bincount(sectors.ravel())[1:].tolist() == mask["sectorVoxels"],
            "Reference mask differs from the published aggregate")
    results = evaluate(frame, affine, header, fit, measurement)
    # Check the five objects, source policy, study plan and implementation again.
    verified_source(root)
    require((previous, methods) == provenance() and runtime == versions(), "Inputs or methods changed")
    memory()
    return dict(
        schema="cerbro-epi-motion-recovery-v1", protocolCommit=PLAN,
        planSha256=methods["docs/EPI-MOTION-RECOVERY-PLAN.md"], methodSha256=methods,
        versions=runtime, dataset=previous["dataset"], release=previous["release"],
        sourceCommit=previous["sourceCommit"], originalProtocolCommit=previous["protocolCommit"],
        files=previous["files"], gitAnnexMd5=previous["gitAnnexMd5"], license=previous["license"],
        credit="Hsu AL, Chou KH, Chao YP, Fan HY, Wu CW and Chen JH, PLOS ONE 2016. "
               "OpenfMRI and NSF OCI-1131441 (R. Poldrack, PI).",
        doi="10.1371/journal.pone.0148393",
        scope="Digital motion added to one scanner water-phantom frame. All commands share this frame. "
              "No physical motion reference, device validation or clinical interpretation.",
        acquisitions=1, additionalAcquisitions=0, participants=0, referenceIndex=original.REFERENCE,
        mask=dict(mask, measurementVoxels=int(measurement.sum())),
        policy=dict(fitSamples=2048, maxTranslationMm=6., maxRotationRad=.10, minCorrelation=.9,
                    fdRadiusMm=RADIUS, fdStrictlyAboveMm=CUTOFF, tieThroughMm=TIE),
        **results)


def main(args):
    try:
        require(len(args) == 1, "Expected a single private cache folder")
        aggregate = json.dumps(run(Path(args[0])), sort_keys=True, allow_nan=False, indent=2)
        memory()
    except Blocked as exc:
        sys.exit("Motion recovery blocked. "+str(exc))
    except Exception:
        sys.exit("Motion recovery blocked. Check offline inputs and runtime.")
    print(aggregate)


if __name__ == "__main__":
    main(sys.argv[1:])
