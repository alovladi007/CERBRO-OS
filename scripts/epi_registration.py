"""Independently audit a frozen T1-to-mean-EPI rigid transform on a private workstation."""
import argparse
from contextlib import ExitStack, contextmanager, nullcontext
from dataclasses import dataclass
import datetime as dt
import fcntl
import gzip
from hashlib import file_digest, sha256
from itertools import product
import json
from math import isfinite, prod
import os
from pathlib import Path
import platform
import re
import stat
import sys
import tempfile
import warnings

if __name__ == "__main__":
    os.umask(0o077)
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import nibabel as nib
import numpy as np
import scipy
from scipy.ndimage import map_coordinates

METHOD = "cerebro-epi-registration-audit-v1"
HERE = Path(__file__).resolve()
CHUNK = 32768
MAX_SAMPLES = 16384
MIN_SAMPLES = 512
BINS = 16
LIMITS = {"t1": 256**3, "t1Mask": 256**3, "meanEpi": 2_500_000, "epiMask": 2_500_000}
REQUIRED = ("processingCleared", "landmarksIndependent", "masksIndependent",
            "pairAndMeanVerified", "transformFrozen")


def require(valid, reason):
    if not valid:
        raise ValueError(reason)


def exact(obj, keys):
    require(type(obj) is dict and set(obj) == set(keys), "Unexpected fields")


def real(value):
    return type(value) in (int, float) and isfinite(value)


def points(transform, xyz):
    return xyz @ transform[:3, :3].T + transform[:3, 3]


def snap(values):
    rounded = np.rint(values)
    return np.where(abs(values-rounded) <= 1e-7, rounded, values)


def nearest(values):
    # Resolve exact half-index ties upward despite matrix-inverse roundoff.
    return np.floor(snap(values+.5)).astype(int)


@dataclass(frozen=True)
class Volume:
    values: np.ndarray
    affine: np.ndarray
    code: int


def geometry(header):
    """Check the stored header without allowing a loader to silently repair it."""
    codes = [int(header[key+"_code"]) for key in ("sform", "qform")]
    require(len(set(codes) - {0}) == 1 and all(c in (0, 1, 2) for c in codes),
            "Expected one consistent scanner or aligned anatomical space")
    zoom = np.asarray(header["pixdim"][1:4], float)
    require(header.get_xyzt_units()[0] == "mm" and np.all((zoom >= .05) & (zoom <= 20)),
            "Invalid voxel dimensions or units")
    forms = [m for m, code in (header.get_sform(coded=True), header.get_qform(coded=True)) if code]
    for affine in forms:
        require(np.isfinite(affine).all() and np.max(abs(affine[:3, 3])) <= 100000 and
                np.allclose((affine[:3, :3] / zoom).T @ (affine[:3, :3] / zoom),
                            np.eye(3), rtol=0, atol=2e-5), "Singular, sheared or mis-scaled grid")
    corners = np.array(list(product(*[(0, n - 1) for n in header.get_data_shape()])))
    require(np.max(np.linalg.norm(points(forms[0], corners) - points(forms[-1], corners),
                                  axis=1)) <= .05, "Conflicting coded transforms")
    return forms[0], max(codes)


def read_volume(stream, compressed, role):
    """Decode a contiguous, extension-free 3D NIfTI in bounded blocks, including gzip EOF."""
    stream.seek(0)
    with (gzip.GzipFile(fileobj=stream, mode="rb") if compressed else nullcontext(stream)) as f:
        first = f.read(4)
        sizes = {int.from_bytes(first, order) for order in ("little", "big")}
        require(348 in sizes or 540 in sizes, "Invalid header size")
        cls = nib.Nifti1Header if 348 in sizes else nib.Nifti2Header
        h = cls(first + f.read(cls.sizeof_hdr - 4), check=False)
        require(h["magic"] == cls.single_magic and h["vox_offset"] == cls.single_vox_offset and
                f.read(4) == bytes(4), "Unsupported magic, offset or extension")
        shape = tuple(int(n) for n in h.get_data_shape())
        mask = role.endswith("Mask")
        require(int(h["dim"][0]) == 3 and len(shape) == 3 and min(shape) >= 4 and
                max(shape) <= 512 and prod(shape) <= LIMITS[role], "Unsupported 3D dimensions")
        dtype = h.get_data_dtype()
        require(dtype.kind in "fiu" and dtype.itemsize <= 4 and h["bitpix"] == dtype.itemsize*8 and
                (h["intent_code"] == 0 or mask and h["intent_code"] == 1002),
                "Expected scalar MRI or binary mask")
        affine, code = geometry(h)
        slope, offset = float(h["scl_slope"]), float(h["scl_inter"])
        if (slope == 0 or np.isnan(slope)) and (offset == 0 or np.isnan(offset)):
            slope, offset = 1., 0.
        require(isfinite(slope) and isfinite(offset) and slope != 0 and
                (not mask or (slope, offset) == (1, 0)), "Invalid scale or scaled mask")
        flat = np.empty(prod(shape), dtype=bool if mask else np.float32)
        for start in range(0, len(flat), CHUNK):
            target = flat[start:start+CHUNK]
            block = f.read(len(target)*dtype.itemsize)
            require(len(block) == len(target)*dtype.itemsize, "Short image")
            raw = np.frombuffer(block, dtype=dtype)
            if mask:
                require(np.all((raw == 0) | (raw == 1)), "Expected an unscaled 0/1 mask")
                target[:] = raw
            else:
                with np.errstate(over="ignore", invalid="ignore"):
                    target[:] = raw.astype(float)*slope + offset
                require(np.isfinite(target).all(), "Nonfinite intensities")
        require(f.read(1) == b"", "Trailing payload")
        if mask:
            require(flat.any() and not flat.all(), "Mask needs both foreground and background")
        return Volume(flat.reshape(shape, order="F"), affine, code)


def native_pair(image, mask):
    require(image.code == mask.code and image.values.shape == mask.values.shape and
            np.allclose(image.affine, mask.affine, rtol=0, atol=1e-5),
            "Mask must be on its image's native grid")


def policy_and_transform(plan):
    limits = plan["policy"]
    fractions = ("minFieldFraction", "minForegroundFraction", "minDice", "minCommonFraction")
    exact(limits, (*fractions, "maxLandmarkMm", "minSpreadMm", "minCommonSamples",
                   "shiftMm", "turnDegrees", "minNmiMargin"))
    require(all(real(v) and v > 0 for v in limits.values()) and
            all(limits[k] <= 1 for k in fractions) and
            type(limits["minCommonSamples"]) is int and
            MIN_SAMPLES <= limits["minCommonSamples"] <= MAX_SAMPLES and
            limits["shiftMm"] <= 30 and limits["turnDegrees"] <= 30 and
            limits["minNmiMargin"] < 1, "Invalid audit policy")
    rows = plan["t1ToMeanEpiRasMm"]
    require(type(rows) is list and len(rows) == 4 and
            all(type(row) is list and len(row) == 4 and all(real(x) for x in row) for row in rows),
            "Expected a 4 by 4 transform")
    transform = np.array(rows, float)
    rotation = transform[:3, :3]
    require(np.array_equal(transform[3], [0, 0, 0, 1]) and abs(transform[:3, 3]).max() <= 100000 and
            np.max(abs(rotation)) <= 1.000001 and np.linalg.det(rotation) > 0 and
            np.allclose(rotation.T @ rotation, np.eye(3), atol=1e-6, rtol=0),
            "Expected a proper rigid RAS transform")
    return limits, transform


def landmarks(rows, t1, epi, transform, limits, issues):
    """Verify, never fit, and reject landmark reuse even across the two sets."""
    exact(rows, ("fit", "check"))
    seen = [set(), set()]
    report = {}
    for name in ("fit", "check"):
        group = rows[name]
        if name == "fit" and group == []:
            continue
        require(type(group) is list and 4 <= len(group) <= 128 and
                all(type(pair) is list and len(pair) == 2 and
                    all(type(p) is list and len(p) == 3 and all(real(x) and abs(x) <= 120000
                        for x in p) for p in pair) for pair in group), "Invalid landmark pairs")
        x, y = np.array(group, float).transpose(1, 0, 2)
        spreads = []
        for i, (world, mask) in enumerate(((x, t1), (y, epi))):
            xyz = points(np.linalg.inv(mask.affine), world)
            require(np.all((xyz >= -1e-6) & (xyz <= np.array(mask.values.shape)-1+1e-6)),
                    "Landmark outside native field")
            indices = nearest(xyz)
            require(mask.values[tuple(indices.T)].all(), "Landmark outside native foreground")
            unique = set(map(tuple, indices))
            require(len(unique) == len(group) and not seen[i].intersection(unique),
                    "Reused landmark voxel")
            seen[i].update(unique)
            singular = np.linalg.svd(world-world.mean(0), compute_uv=False)
            require(singular[-1] > 1e-6*singular[0], "Landmarks do not span three dimensions")
            spreads.append(float(singular[-1] / np.sqrt(len(world))))
        err = np.linalg.norm(points(transform, x)-y, axis=1)
        report[name] = dict(count=len(x), rmsMm=float(np.sqrt(np.mean(err**2))),
                            maxMm=float(err.max()), minSpreadMm=min(spreads))
        if err.max() > limits["maxLandmarkMm"]:
            issues.append(name+"-landmark-error")
        if min(spreads) < limits["minSpreadMm"]:
            issues.append(name+"-landmark-spread")
    return report


def overlap(native, other, mapping, name, limits, issues):
    """Pull the opposite mask by nearest center. Do not clip invalid points to an edge."""
    src = native.values
    dst = other.values
    flat = src.ravel(order="F")
    foreground = mapped = intersection = retained = 0
    for start in range(0, flat.size, CHUNK):
        part = flat[start:start+CHUNK]
        xyz = np.column_stack(np.unravel_index(np.arange(start, start+len(part)), src.shape, order="F"))
        indexes = nearest(points(mapping, xyz))
        inside = np.all((indexes >= 0) & (indexes < dst.shape), axis=1)
        sampled = dst[tuple(indexes[inside].T)]
        here = part[inside]
        foreground += int(part.sum())
        mapped += int(sampled.sum())
        intersection += int((here & sampled).sum())
        retained += int(here.sum())
    dice = 2*intersection/(foreground+mapped)
    if dice < limits["minDice"]:
        issues.append(name+"-dice")
    if retained/foreground < limits["minFieldFraction"]:
        issues.append(name+"-field")
    if intersection/foreground < limits["minForegroundFraction"]:
        issues.append(name+"-foreground")
    return dict(nativeForeground=foreground, pulledForeground=mapped, intersection=intersection,
                inField=retained, nativeMl=float(foreground*abs(np.linalg.det(native.affine[:3, :3]))/1000),
                dice=dice, fieldFraction=retained/foreground, foregroundFraction=intersection/foreground)


def samples(mask):
    """Centers of equal-count foreground strata plus the full-mask centroid."""
    flat = mask.values.ravel(order="F")
    total = int(flat.sum())
    count = min(total, MAX_SAMPLES)
    ranks = ((2*np.arange(count)+1)*total)//(2*count)
    selected = np.empty(count, dtype=int)
    offset = 0
    sums = np.zeros(3)
    for start in range(0, flat.size, CHUNK):
        index = np.flatnonzero(flat[start:start+CHUNK])+start
        sums += [axis.sum() for axis in np.unravel_index(index, mask.values.shape, order="F")]
        lo, hi = np.searchsorted(ranks, [offset, offset+len(index)])
        selected[lo:hi] = index[ranks[lo:hi]-offset]
        offset += len(index)
    xyz = np.column_stack(np.unravel_index(selected, mask.values.shape, order="F"))
    return xyz, points(mask.affine, sums/total)


def probes(center, limits):
    yield "nominal", np.eye(4)
    for kind in ("shift", "turn"):
        for axis in range(3):
            for sign in (-1, 1):
                delta = np.eye(4)
                if kind == "shift":
                    delta[axis, 3] = sign*limits["shiftMm"]
                else:
                    a = np.deg2rad(sign*limits["turnDegrees"])
                    j, k = (axis+1) % 3, (axis+2) % 3
                    delta[j, j] = delta[k, k] = np.cos(a)
                    delta[j, k], delta[k, j] = -np.sin(a), np.sin(a)
                    delta[:3, 3] = center-delta[:3, :3] @ center
                yield kind + "RAS"[axis] + ("+" if sign > 0 else "-"), delta


def quantize(values):
    lo, hi = np.percentile(values, [2, 98])
    if hi <= lo:
        return None
    return np.clip(BINS*(values-lo)/(hi-lo), 0, BINS-1).astype(int)


def entropy(labels):
    counts = np.bincount(labels)
    p = counts[counts > 0]/len(labels)
    return -np.sum(p*np.log(p))


def contrast(images, transform, limits, issues):
    t1, epi = images["t1"], images["meanEpi"]
    xyz, center = samples(images["epiMask"])
    common = np.ones(len(xyz), bool)
    positions = list(probes(center, limits))
    signals = np.empty((len(positions), len(xyz)), float)
    for row, (_, delta) in enumerate(positions):
        pull = np.linalg.solve(delta @ transform @ t1.affine, epi.affine)
        coords = snap(points(pull, xyz).T)
        # Linear mask support requires every contributing corner to be foreground.
        support = map_coordinates(images["t1Mask"].values, coords, order=1, output=float,
                                  mode="constant", cval=0., prefilter=False)
        common &= support >= 1-1e-10
        map_coordinates(t1.values, coords, order=1, output=signals[row],
                        mode="constant", cval=np.nan, prefilter=False)
    n = int(common.sum())
    result = dict(sampled=len(xyz), common=n, fraction=n/len(xyz), bins=BINS)
    if n < limits["minCommonSamples"] or result["fraction"] < limits["minCommonFraction"]:
        issues.append("common-support")

    def unavailable(reason):
        issues.append("contrast-unavailable")
        return dict(result, unavailable=reason)

    if n < MIN_SAMPLES:
        return unavailable("too-few-common-samples")
    require(np.isfinite(signals[:, common]).all(), "Invalid interpolation")
    # A single set of T1 bin edges for all 13 positions and the same EPI samples throughout.
    structural = quantize(signals[:, common])
    functional = quantize(epi.values[tuple(xyz[common].T)].astype(float))
    if (functional is None or structural is None or len(np.unique(functional)) < 4 or
            any(len(np.unique(row)) < 4 for row in structural)):
        return unavailable("insufficient-intensity-variation")
    scores = {}
    for (key, _), row in zip(positions, structural):
        scores[key] = float((entropy(row)+entropy(functional))/entropy(BINS*row+functional))
    margin = scores["nominal"]-max(v for k, v in scores.items() if k != "nominal")
    if margin < limits["minNmiMargin"]:
        issues.append("contrast-margin")
    return dict(result, nmi=scores, margin=margin)


def audit(images, plan):
    limits, transform = policy_and_transform(plan)
    t1, epi = images["t1Mask"], images["epiMask"]
    native_pair(images["t1"], t1)
    native_pair(images["meanEpi"], epi)
    if t1.values.shape == epi.values.shape:
        require(not np.array_equal(images["t1"].values, images["meanEpi"].values),
                "Duplicate image intensities")
    issues = []
    marks = landmarks(plan["landmarks"], t1, epi, transform, limits, issues)
    forward = np.linalg.solve(epi.affine, transform @ t1.affine)
    coverage = dict(t1=overlap(t1, epi, forward, "t1", limits, issues),
                    meanEpi=overlap(epi, t1, np.linalg.inv(forward), "meanEpi", limits, issues))
    intensity = contrast(images, transform, limits, issues)
    return dict(schema=METHOD, policy=limits, landmarks=marks, coverage=coverage, contrast=intensity,
                issues=issues, status="review-required" if issues else "within-reviewed-limits")


def unique(pairs):
    require(len(dict(pairs)) == len(pairs), "Repeated JSON key")
    return dict(pairs)


def review_plan(raw):
    plan = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    exact(plan, ("schema", "review", "inputs", "t1ToMeanEpiRasMm", "landmarks", "policy"))
    require(plan["schema"] == METHOD, "Unsupported audit")
    exact(plan["inputs"], (*LIMITS, "sourceReview"))
    for item in plan["inputs"].values():
        exact(item, ("sha256", "name"))
    review = plan["review"]
    exact(review, (*REQUIRED, "purpose", "reviewer", "reviewedOn", "expiresOn"))
    require(review["purpose"] == "local-research" and
            re.fullmatch(r"[A-Za-z0-9._-]{2,80}", review["reviewer"]) and
            all(review[k] is True for k in REQUIRED) and
            dt.date.fromisoformat(review["reviewedOn"]) <= dt.date.today() <=
            dt.date.fromisoformat(review["expiresOn"]), "Independent current review required")
    policy_and_transform(plan)
    return plan


def basename(name, suffixes):
    require(type(name) is str and name == Path(name).name and name.endswith(suffixes),
            "Expected a local file basename")
    return name


@contextmanager
def pinned(root, name, expected, limit, suffixes):
    path = root/basename(name, suffixes)
    require(type(expected) is str and re.fullmatch("[0-9a-f]{64}", expected), "Missing digest")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        original = os.fstat(fd)
        require(stat.S_ISREG(original.st_mode) and 0 < original.st_size <= limit and
                original.st_nlink == 1 and original.st_uid == os.getuid() and
                not original.st_mode & 0o077, "Expected a private regular file")

        def verify():
            stream.seek(0)
            require(file_digest(stream, "sha256").hexdigest() == expected and
                    os.path.samestat(original, path.lstat()) and
                    os.fstat(fd).st_ctime_ns == original.st_ctime_ns, "Input changed or wrong digest")
            stream.seek(0)

        verify()
        yield stream
        verify()


def run(manifest, reviewed_sha256, output_name):
    root = manifest.parent
    require(root.is_absolute() and root.resolve(strict=True) == root and
            root.stat().st_uid == os.getuid() and not root.stat().st_mode & 0o077 and
            not root.is_relative_to(HERE.parent.parent) and
            not any((p/".git").exists() for p in (root, *root.parents)), "Private directory required")
    target = root/basename(output_name, (".json",))
    lock = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        require(not target.exists() and not target.is_symlink(), "Output already exists")
        code = sha256(HERE.read_bytes()).hexdigest()
        with ExitStack() as stack:
            stream = stack.enter_context(pinned(root, manifest.name, reviewed_sha256, 1<<20, (".json",)))
            plan = review_plan(stream.read())
            inputs = plan["inputs"]
            pins = {key: item["sha256"] for key, item in inputs.items()}
            require(len(set(pins.values()) | {reviewed_sha256}) == len(inputs)+1, "Repeated input")
            streams = {}
            for role, item in inputs.items():
                size, suffixes = ((4<<20, (".pdf", ".txt", ".json")) if role == "sourceReview"
                                  else (68<<20, (".nii", ".nii.gz")))
                streams[role] = stack.enter_context(pinned(root, item["name"], pins[role], size, suffixes))
            images = {role: read_volume(streams[role], inputs[role]["name"].endswith(".gz"), role)
                      for role in LIMITS}
            result = audit(images, plan)
        require(sha256(HERE.read_bytes()).hexdigest() == code, "Audit code changed")
        result.update(protocolSha256=reviewed_sha256, inputSha256=pins, codeSha256=code,
                      runtime=dict(python=platform.python_version(), nibabel=nib.__version__,
                                   numpy=np.__version__, scipy=scipy.__version__))
        with tempfile.NamedTemporaryFile(dir=root) as tmp:
            tmp.write(json.dumps(result, sort_keys=True, allow_nan=False, separators=(",", ":")).encode())
            tmp.flush()
            os.fsync(tmp.fileno())
            os.link(tmp.name, target)
        os.fsync(lock)
        return result["status"]
    finally:
        os.close(lock)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path, help="Absolute path to the private JSON protocol")
    parser.add_argument("sha256", help="Independently recorded protocol digest")
    parser.add_argument("output_name", help="New private JSON basename in the same directory")
    args = parser.parse_args()
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            status = run(args.manifest, args.sha256, args.output_name)
    except Exception:
        sys.exit("Registration audit refused. Check staged inputs and protocol privately.")
    print("Private registration audit written.", status)
    sys.exit(3 if status == "review-required" else 0)
