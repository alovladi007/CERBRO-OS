"""Offline, hash-bound slice timing and nuisance sensitivity for a reviewed native BOLD run."""
import argparse
import datetime as dt
import gzip
import json
from math import floor, isfinite, prod
import os
from pathlib import Path
import platform
import re
import sys
import tempfile

if __name__ == "__main__":
    os.umask(0o077)
    sys.dont_write_bytecode = True
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import nibabel as nib
import numpy as np
import scipy
from scipy.ndimage import affine_transform, map_coordinates

import fmri_realign as rigid
from fmri_motion_qc import displacement, geometry, require
from fmri_run import _encode, _staged, _unique, digest

SCHEMA = "cerbro-slice-timing-v1"
PRIOR_CODE = ("fmri_run.py", "fmri_realign.py", "fmri_motion_qc.py")
MAX_FRAME = 524_288
MAX_ATLAS = 32_000_000
CHUNK = 32768
LAGS = np.arange(-2, 3)


def number(value):
    return type(value) in (int, float) and isfinite(value)


def timing(image, metadata, reference_seconds):
    """Resolve slice times to increasing *stored voxel index*, independently of world orientation."""
    tr = geometry(image, 4, max_values=rigid.MAX_VALUES)
    require(prod(image.shape[:3]) <= MAX_FRAME and min(image.shape[:3]) >= 5 and
            30 <= image.shape[3] <= 3000, "Unsupported native BOLD dimensions")
    declared = metadata.get("RepetitionTime")
    require(number(declared) and declared > 0 and np.isclose(tr, declared, rtol=1e-6, atol=0)
            and "VolumeTiming" not in metadata, "Expected constant TR matching the image")
    direction = metadata.get("SliceEncodingDirection")
    require(direction in ("i", "i-", "j", "j-", "k", "k-"), "Explicit slice direction required")
    axis = "ijk".index(direction[0])
    n = image.shape[axis]
    require(image.header.get_dim_info()[2] in (None, axis), "NIfTI slice axis conflict")
    delay = metadata.get("DelayTime", 0)
    require(number(delay) and 0 <= delay < declared and
            number(reference_seconds) and 0 <= reference_seconds < declared, "Invalid timing policy")
    raw = metadata.get("SliceTiming")
    require(type(raw) is list and len(raw) == n and n <= 512 and
            all(number(x) and 0 <= x < declared-delay for x in raw), "Invalid slice timing")
    times = np.array(raw[::-1] if direction.endswith("-") else raw, dtype=float)
    if int(image.header["slice_code"]):
        native = image.header.get_slice_times()
        require(None not in native and np.allclose(native, times, atol=1e-6, rtol=1e-6),
                "NIfTI acquisition times conflict")
    slots, multiplicity = np.unique(times, return_counts=True)
    if "MultibandAccelerationFactor" in metadata:
        factor = metadata["MultibandAccelerationFactor"]
        require(number(factor) and factor >= 1 and np.all(multiplicity == factor),
                "Multiband count differs from the timing table")
    # Evaluate at target frame + delta using the four neighbors bracketing that instant.
    # An exact timing match is an identity and does not need any neighboring frames.
    delta = (reference_seconds-times)/declared
    weights = np.zeros((len(LAGS), n))
    for s, shift in enumerate(delta):
        if shift == 0:
            weights[2, s] = 1.
            continue
        support = LAGS[1:] if shift > 0 else LAGS[:-1]
        for lag in support:
            others = support[support != lag]
            weights[lag+2, s] = np.prod((shift-others)/(lag-others))
    require(np.allclose(weights.sum(axis=0), 1, rtol=0, atol=1e-12) and
            np.allclose(LAGS @ weights, delta, rtol=0, atol=1e-12), "Invalid interpolation weights")
    # Fixed probes of the temporal kernel alone, before spatial sampling or nuisance regression.
    # Compare its complex gain to the ideal fractional delay, including phase and amplitude error.
    response = []
    for frequency in (.05, .1, .2, .3, .4, .49):
        omega = 2j * np.pi * frequency
        observed = np.exp(omega*LAGS) @ weights
        error = abs(observed-np.exp(omega*delta))
        response.append(dict(cyclesPerTr=frequency, hz=frequency/declared,
                             gainRange=[float(abs(observed).min()), float(abs(observed).max())],
                             maxComplexDeviation=float(error.max())))
    return dict(axis=axis, direction=direction, trSeconds=declared, referenceSeconds=reference_seconds,
                acquisitionSeconds=times, acquisitionGroups=len(slots), weights=weights, frequencyResponse=response,
                lags=LAGS[np.any(weights != 0, axis=1)], maxShiftSeconds=float(max(abs(reference_seconds-times))))


def supported(keep, lags, before, after, motion_terms):
    """Exclude edge, motion and interpolation neighbors without closing gaps or padding."""
    require(keep.ndim == 1 and keep.dtype == bool and
            all(type(k) is int and 0 <= k <= 10 for k in (before, after)) and
            type(motion_terms) is int and motion_terms in (6, 24), "Invalid support policy")
    valid = keep.copy()
    n = len(keep)
    for index in np.flatnonzero(~keep):
        valid[max(0, index-before):index+after+1] = False
    offsets = set(lags)
    if motion_terms == 24:
        offsets.add(-1)  # derivative uses a real preceding motion estimate
    target = np.arange(n)
    inside = (target+min(offsets) >= 0) & (target+max(offsets) < n)
    retained = valid & inside
    for lag in offsets:
        retained[inside] &= valid[target[inside]+lag]
    return np.flatnonzero(retained), dict(
        inputFrames=n, sourceRejected=int((~keep).sum()), extraGuard=int((keep & ~valid).sum()),
        edge=int((valid & ~inside).sum()), unsupported=int((valid & inside & ~retained).sum()),
        retained=int(retained.sum()))


def project(series, controls, motion, indices, tr, *, motion_terms, highpass_seconds, min_df, max_condition):
    """Project one joint nuisance basis from both series, evaluated on original run time."""
    n = len(motion)
    require(type(min_df) is int and min_df >= 20 and number(max_condition) and 1 < max_condition <= 1e8,
            "Invalid projection limits")
    require(motion_terms in (6, 24) and motion.shape == (n, 6) and series.shape == controls.shape
            and len(series) == len(indices) and len(indices) >= 30 and np.all(np.diff(indices) > 0)
            and indices[0] >= (motion_terms == 24) and indices[-1] < n, "Invalid retained rows")
    t = indices.astype(float)
    parts = [t, motion[indices]]
    if motion_terms == 24:
        derivative = motion[indices] - motion[indices-1]
        parts.extend([derivative, motion[indices]**2, derivative**2])
    cosines = 0
    if highpass_seconds is not None:
        require(number(highpass_seconds) and highpass_seconds >= 4*tr, "Invalid high-pass period")
        cosines = floor(2*n*tr/highpass_seconds)
        require(1 <= cosines <= 96, "Unsupported number of drift terms")
        parts.append(np.cos(np.pi*(t[:, None]+.5)*np.arange(1, cosines+1)/n))
    columns = np.column_stack(parts)
    columns -= columns.mean(axis=0)
    norms = np.linalg.norm(columns, axis=0)
    require(np.isfinite(norms).all() and np.all(norms > 0), "Constant or invalid nuisance term")
    x = np.column_stack([np.full(len(t), 1/np.sqrt(len(t))), columns/norms])
    df = len(t)-x.shape[1]
    require(df >= min_df, "Too few residual degrees of freedom")
    condition = float(np.linalg.cond(x))
    require(condition <= max_condition and np.linalg.matrix_rank(x) == x.shape[1],
            "Dependent or ill-conditioned nuisance terms")
    q = np.linalg.qr(x, mode="reduced")[0]
    correlations, orthogonality = [], []
    for data in (series, controls):
        residual = data - q @ (q.T @ data)
        require(np.all(residual.std(axis=0) > 1e-10*np.maximum(1, data.std(axis=0))),
                "Degenerate regional residual")
        corr = np.corrcoef(residual.T)
        score = np.linalg.norm(q.T @ residual, axis=0)/np.linalg.norm(residual, axis=0)
        require(np.isfinite(corr).all() and np.max(score) < 1e-6, "Unstable nuisance projection")
        correlations.append(corr[np.triu_indices(len(corr), 1)])
        orthogonality.append(float(np.max(score)))
    return dict(corrected=correlations[0], unshifted=correlations[1], residualDf=df, columns=x.shape[1],
                cosines=cosines, condition=condition, maxRelativeProjection=max(orthogonality),
                maxCorrelationChange=float(np.max(abs(correlations[0]-correlations[1]))))


def verified_motion(image, prior):
    """Rebuild FD and the original inclusion rule before applying any new timing operation."""
    n = image.shape[3]
    reg, policy = prior["registration"], prior["policy"]
    require(prior["method"] == rigid.METHOD and tuple(prior["shape"]) == image.shape and
            prior["qc"]["trSeconds"] == float(image.header.get_zooms()[3]), "Incompatible motion report")
    center = np.asarray(reg["centerMm"], dtype=float)
    expected = nib.affines.apply_affine(image.affine, (np.asarray(image.shape[:3])-1)/2)
    reference = reg["reference"]
    motion = np.asarray(reg["motion"])
    require(motion.shape == (n, 6) and motion.dtype.kind in "fiu" and np.isfinite(motion).all() and
            center.shape == (3,) and np.allclose(center, expected, rtol=0, atol=1e-6) and
            type(reference) is int and 0 <= reference < n and np.all(motion[reference] == 0) and
            np.max(abs(motion[:, :3])) < policy["maxTranslationMm"] <= 30 and
            np.max(abs(motion[:, 3:])) < policy["maxRotationRad"] <= .5, "Invalid motion parameters")
    fd = displacement(motion, policy["radiusMm"])
    dv, means = (np.asarray(prior["qc"][k]) for k in ("dvars", "means"))
    require(np.asarray(prior["fdMm"]).shape == (n-1,) and np.allclose(fd, prior["fdMm"], atol=1e-10, rtol=0)
            and dv.shape == (n-1,) and np.isfinite(dv).all() and np.all(dv >= 0)
            and means.shape == (n,) and np.isfinite(means).all(), "Invalid motion QC")
    require(type(policy["discard"]) is int and 0 <= policy["discard"] <= reference and
            number(policy["fdLimitMm"]) and policy["fdLimitMm"] > 0, "Invalid source censor policy")
    keep = np.arange(n) >= policy["discard"]
    keep[1:] &= fd <= policy["fdLimitMm"]
    if policy["dvarsLimit"] is not None:
        require(number(policy["dvarsLimit"]) and policy["dvarsLimit"] > 0, "Invalid source DVARS policy")
        keep[1:] &= dv <= policy["dvarsLimit"]
    require(np.asarray(prior["keep"]).dtype == bool and np.array_equal(keep, prior["keep"]) and
            keep[reference] and keep.sum() == prior["retained"], "Source censor mask changed")
    return motion.astype(float), keep, center


def coordinates(image, atlas, prior, motion, center):
    """Reconstruct the original common support, loading anatomical labels in small slabs."""
    geometry(atlas, 3, max_values=MAX_ATLAS)
    require(prod(atlas.shape[:2]) <= MAX_FRAME, "Oversized atlas plane")
    raw = np.empty(atlas.shape, dtype=np.int16, order="F")
    hist = np.zeros(257, dtype=np.int64)
    for i in range(atlas.shape[2]):
        a = np.asarray(atlas.dataobj[..., i])
        require(np.isfinite(a).all() and a.min() >= 0 and a.max() <= 256 and
                np.array_equal(a, np.rint(a)), "Invalid atlas labels")
        raw[..., i] = a
        hist += np.bincount(raw[..., i].ravel(), minlength=257)
    labels = np.flatnonzero(hist[1:])+1
    trans = np.asarray(prior["t1ToBoldMm"], dtype=float)
    require(len(labels) >= 2 and np.array_equal(labels, prior["labels"]) and
            trans.shape == (4, 4) and np.isfinite(trans).all() and np.array_equal(trans[3], [0, 0, 0, 1]) and
            np.allclose(trans[:3, :3].T @ trans[:3, :3], np.eye(3), atol=1e-8, rtol=0) and
            np.linalg.det(trans[:3, :3]) > 0, "Invalid atlas transform or labels")
    pull = np.linalg.solve(trans @ atlas.affine, image.affine)
    pull = np.where(abs(pull-np.rint(pull)) < 1e-10, np.rint(pull), pull)
    mapped = affine_transform(raw, pull, output_shape=image.shape[:3], order=0, cval=0)
    del raw
    counts = np.bincount(mapped.ravel(), minlength=257)[labels]
    require(np.array_equal(counts, prior["mappedVoxels"]), "Mapped atlas changed")
    xyz = np.argwhere(mapped > 0)
    common = np.ones(len(xyz), dtype=bool)
    for params in motion:
        transform = rigid._pull(image.affine, center, params)
        for i in range(0, len(xyz), CHUNK):
            block = slice(i, i+CHUNK)
            common[block] &= rigid._inside(rigid._points(transform, xyz[block]), mapped.shape)
    xyz = xyz[common]
    roi = mapped[tuple(xyz.T)]
    counts = np.bincount(roi, minlength=257)[labels]
    require(np.all(counts > 0) and np.array_equal(counts, prior["commonVoxels"]) and
            len(xyz) == prior["qc"]["voxelCount"], "Common support changed")
    return labels, xyz, roi, counts


def corrected_frames(image, schedule, indices):
    """Keep at most five native volumes. No periodic extension or censored source reads."""
    shape = [1, 1, 1]
    shape[schedule["axis"]] = -1
    factors = [(int(lag), schedule["weights"][lag+2].reshape(shape)) for lag in schedule["lags"]]
    cache = {}
    for index in indices:
        needed = {index+lag for lag, _ in factors}
        require(min(needed) >= 0 and max(needed) < image.shape[3], "Incomplete interpolation window")
        for key in set(cache)-needed:
            del cache[key]
        frame = np.zeros(image.shape[:3], dtype=float)
        for lag, weight in factors:
            k = int(index+lag)
            if k not in cache:
                cache[k] = rigid._frame(image, k)
            frame += cache[k]*weight
        require(np.isfinite(frame).all(), "Nonfinite interpolated frame")
        yield index, frame, cache[index]


def regional(image, schedule, indices, prior, motion, center, labels, xyz, roi, counts):
    series = np.empty((len(indices), len(labels)))
    controls = np.empty_like(series)
    prev = prev_raw = None
    differences = []
    max_error = 0.
    for row, (index, corrected, raw) in enumerate(corrected_frames(image, schedule, indices)):
        transform = rigid._pull(image.affine, center, motion[index])
        sample = rigid._points(transform, xyz).clip(0, np.asarray(image.shape[:3])-1)
        values, baseline = [map_coordinates(volume, sample.T, order=3, mode="mirror")
                            for volume in (corrected, raw)]
        for ts, voxels in ((series, values), (controls, baseline)):
            ts[row] = np.bincount(roi, weights=voxels, minlength=257)[labels]/counts
        expected = prior["qc"]["means"][index]
        max_error = max(max_error, abs(float(baseline.mean())-expected))
        require(np.isclose(baseline.mean(), expected, rtol=1e-8, atol=1e-8), "Native frame audit failed")
        if row and index == indices[row-1]+1:
            raw_dv = np.sqrt(np.mean((baseline-prev_raw)**2))
            require(np.isclose(raw_dv, prior["qc"]["dvars"][index-1], rtol=1e-8, atol=1e-8),
                    "Native DVARS audit failed")
            differences.append((raw_dv, np.sqrt(np.mean((values-prev)**2))))
        prev, prev_raw = values, baseline
    require(np.isfinite(series).all() and np.isfinite(controls).all(), "Invalid regional means")
    qc = dict(pairedDifferences=len(differences), maxNativeMeanError=max_error,
              meanDvarsRawAndCorrected=np.mean(differences, axis=0) if differences else None,
              regionalRmsShift=np.sqrt(np.mean((series-controls)**2, axis=0)))
    return series, controls, qc


def analyze(image, atlas, metadata, prior, *, reference_seconds, before, after, motion_terms,
            highpass_seconds, min_retained, min_df, max_condition):
    schedule = timing(image, metadata, reference_seconds)
    motion, keep, center = verified_motion(image, prior)
    indices, attrition = supported(keep, schedule["lags"], before, after, motion_terms)
    require(type(min_retained) is int and len(indices) >= min_retained >= 30, "Insufficient supported frames")
    labels, xyz, roi, counts = coordinates(image, atlas, prior, motion, center)
    ts, controls, qc = regional(image, schedule, indices, prior, motion, center, labels, xyz, roi, counts)
    model = project(ts, controls, motion, indices, schedule["trSeconds"], motion_terms=motion_terms,
                    highpass_seconds=highpass_seconds, min_df=min_df, max_condition=max_condition)
    return dict(schema=SCHEMA, shape=image.shape, labels=labels, commonVoxels=counts,
                referenceFrame=prior["registration"]["reference"], targetIndices=indices,
                timing=schedule, attrition=attrition, qc=qc, connectivity=model)


def _json(path, limit):
    require(0 < path.stat().st_size <= limit, "Invalid JSON size")
    def reject(_):
        raise ValueError("Invalid JSON number")
    return json.loads(path.read_bytes(), object_pairs_hook=_unique, parse_constant=reject)


def _native(path):
    """Bound untrusted extension offsets before NiBabel reads optional extension bytes."""
    opener = gzip.open if path.name.endswith(".gz") else open
    with opener(path, "rb") as f:
        prefix = f.read(4)
        sizes = {int.from_bytes(prefix, order) for order in ("little", "big")}
        require(348 in sizes or 540 in sizes, "Expected a single NIfTI image")
        header_class = nib.Nifti1Header if 348 in sizes else nib.Nifti2Header
        f.seek(0)
        header = header_class(f.read(header_class.sizeof_hdr), check=False)
        offset = float(header["vox_offset"])
        require(header["magic"] == header_class.single_magic and f.read(4) == bytes(4) and
                header_class.single_vox_offset <= offset <= 2**20 and offset % 16 == 0,
                "Unsafe NIfTI extension or image offset")
    return nib.load(path, mmap=False, keep_file_open=True)


def run(manifest, protocol_sha256, output_name):
    """Verify a private approved input set and publish one immutable JSON result."""
    root = manifest.parent.resolve(strict=True)
    require(not manifest.parent.is_symlink() and root.stat().st_uid == os.geteuid()
            and root.stat().st_mode & 0o077 == 0 and
            not any((p/".git").exists() for p in (root, *root.parents)), "Private directory required")
    manifest = _staged(root, manifest.name, (".json",))
    require(type(output_name) is str and output_name == Path(output_name).name and output_name.endswith(".json"),
            "Private JSON basename required")
    target = root/output_name
    require(not target.exists() and not target.is_symlink(), "Output already exists")
    require(manifest.stat().st_size <= 65536 and digest(manifest) == protocol_sha256, "Protocol digest mismatch")
    spec = _json(manifest, 65536)
    require(set(spec) == {"inputs", "analysis", "review", "schema"} and spec["schema"] == SCHEMA,
            "Invalid timing protocol")
    review = spec["review"]
    require(set(review) == {"reviewer", "reviewedOn", "expiresOn", "purpose", "sourceReviewSha256",
                            "processingCleared", "timingVerified", "nativeUncorrected"} and
            all(review[k] is True for k in ("processingCleared", "timingVerified", "nativeUncorrected")) and
            review["purpose"] == "local-research" and re.fullmatch("[a-f0-9]{64}", review["sourceReviewSha256"]) and
            re.fullmatch(r"[a-zA-Z0-9_.-]{2,80}", review["reviewer"]) and
            dt.date.fromisoformat(review["reviewedOn"]) <= dt.date.today() <= dt.date.fromisoformat(review["expiresOn"]),
            "Review invalid")
    images = ("bold", "atlas")
    expected = {*images, "motion", "sidecar"}
    inputs = spec["inputs"]
    require(set(inputs) == expected and all(set(row) == {"name", "sha256"} for row in inputs.values()),
            "Unexpected inputs")
    paths = {k: _staged(root, row["name"], (".nii", ".nii.gz") if k in images else (".json",))
             for k, row in inputs.items()}
    pins = {k: row["sha256"] for k, row in inputs.items()}
    require(len(set(pins.values())) == len(expected) and all(re.fullmatch("[a-f0-9]{64}", p) for p in pins.values()),
            "Invalid input digest")
    script_dir = Path(__file__).resolve().parent
    methods = {name: digest(script_dir/name) for name in (*PRIOR_CODE, Path(__file__).name)}

    def verify():
        require(_staged(root, manifest.name, (".json",)) == manifest and digest(manifest) == protocol_sha256,
                "Protocol changed")
        for k, path in paths.items():
            require(_staged(root, path.name, (path.suffix,)) == path and
                    0 < path.stat().st_size <= (10*2**30 if k in images else 4*2**20) and
                    digest(path) == pins[k], "Study input size or digest mismatch")
        require(all(digest(script_dir/name) == pin for name, pin in methods.items()), "Method changed")

    verify()
    prior = _json(paths["motion"], 4*2**20)
    require(prior["codeSha256"] == {name: methods[name] for name in PRIOR_CODE} and
            all(prior["inputSha256"][k] == pins[k] for k in images) and
            re.fullmatch("[a-f0-9]{64}", prior["protocolSha256"]), "Unrelated motion report")
    metadata = _json(paths["sidecar"], 2**20)
    require(metadata.get("SliceTimingCorrected", False) is False, "Timing was already corrected")
    policy = spec["analysis"]
    require(set(policy) == {"reference_seconds", "before", "after", "motion_terms", "highpass_seconds",
                            "min_retained", "min_df", "max_condition"}, "Unexpected analysis policy")
    result = analyze(_native(paths["bold"]), _native(paths["atlas"]), metadata, prior, **policy)
    result.update(protocolSha256=protocol_sha256, sourceReviewSha256=review["sourceReviewSha256"],
                  inputSha256=pins, motionProtocolSha256=prior["protocolSha256"], codeSha256=methods,
                  policy=policy, runtime=dict(python=platform.python_version(), numpy=np.__version__,
                                               scipy=scipy.__version__, nibabel=nib.__version__))
    payload = json.dumps(result, default=_encode, sort_keys=True, allow_nan=False, separators=(",", ":"))
    with tempfile.NamedTemporaryFile(dir=root) as tmp:
        tmp.write(payload.encode())
        tmp.flush()
        os.fsync(tmp.fileno())
        verify()
        os.link(tmp.name, target)
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)
    return target


if __name__ == "__main__":
    import resource
    soft, hard = resource.getrlimit(resource.RLIMIT_AS)
    limit = 390_000_000
    resource.setrlimit(resource.RLIMIT_AS, (min(limit, soft) if soft != resource.RLIM_INFINITY else limit, hard))
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("manifest", type=Path)
    cli.add_argument("protocol_sha256", help="Independently reviewed timing protocol SHA-256")
    cli.add_argument("output_name", help="New JSON basename within the same private directory")
    try:
        run(**vars(cli.parse_args()))
    except Exception:
        sys.exit("Timing analysis refused. Inspect permissions, inputs and QC privately.")
    print("Private timing report written.")
