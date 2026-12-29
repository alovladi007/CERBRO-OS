"""Frozen, offline scanner water phantom checks. No participant, image or time-series output."""
import argparse
import gzip
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import platform

if __name__ == "__main__":
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import nibabel as nib
import numpy as np
import scipy
from scipy.ndimage import binary_dilation, binary_erosion, label

import epi_water_source as source
import fmri_motion_qc as qc
import fmri_realign as rigid
import fmri_slice_timing as slices
from fmri_motion_qc import require

ROOT = Path(__file__).resolve().parents[1]
PLAN = "61f2ca8fb5b5cedab9b323087f7d554eabdec529"
PLAN_SHA = "88ae685db17300d02c66be347c51b1366c1452bc510826706d45d1c8be830881"
OPERATORS = {
    "fmri_motion_qc.py": "7461a8d972d2b9eed55f2a6652dc70f1c85c3367e6e8046b71b1315b9a47e63f",
    "fmri_realign.py": "558d96342a6b46d086dfebc38c6e5d670710f41c7bfc0ce02fa6a53945fa9b71",
    "fmri_slice_timing.py": "7ab93e352678a8df38131c526b5e06955947ad225fbe2d58e40fae7e5e76d6b4"
}
REFERENCE = 4
SECTORS = np.arange(1, 9)
PROBES = ((16, 24), (32, 32), (48, 40))
RADIUS_MM = 50.
FD_LIMIT = .5
TARGET_SECONDS = 1.5


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def bounded(image_bytes):
    """The pinned integer acquisition fits into 32 MiB after decompression."""
    maximum = 32 * 1024**2
    with gzip.GzipFile(fileobj=BytesIO(image_bytes)) as file:
        raw = file.read(maximum+1)
    require(len(raw) <= maximum, "Decompressed object exceeds phantom budget")
    return nib.Nifti1Image.from_bytes(raw)


def shape_check(image, metadata):
    tr = qc.geometry(image, 4)
    shape = image.shape
    require(shape[:3] == (64, 64, 24) and shape[3] in (150, 153) and
            np.allclose(image.header.get_zooms()[:3], 5., atol=1e-5, rtol=0) and
            tr == metadata["RepetitionTime"] == 3. and metadata["MagneticFieldStrength"] == 3 and
            image.get_data_dtype().kind == "i" and image.get_data_dtype().itemsize == 2 and
            getattr(image.dataobj, "slope", 1) == 1 and getattr(image.dataobj, "inter", 0) == 0,
            "Source differs from the expected acquisition")
    return dict(shape=list(shape), voxelMm=list(map(float, image.header.get_zooms()[:3])), trSeconds=tr,
                fieldTesla=3, sliceAxisInHeader=image.header.get_dim_info()[2],
                sliceCode=int(image.header["slice_code"]))


def masks(frame):
    require(frame.ndim == 3 and np.isfinite(frame).all(), "Invalid reference frame")
    threshold = .25*np.percentile(frame, 99)
    require(threshold > 0, "No positive reference contrast")
    components, total = label(frame >= threshold)
    require(total > 0, "No high-signal component")
    body = components == 1+int(np.argmax(np.bincount(components.ravel())[1:]))
    inside = np.zeros(frame.shape, bool)
    inside[2:-2, 2:-2, 2:-2] = True
    fit = binary_dilation(body) & inside
    measurement = binary_erosion(body) & inside
    xyz = np.argwhere(measurement)
    require(len(xyz) >= 8*64 and np.all(fit[measurement]), "Insufficient measurement mask")
    regions = np.zeros(frame.shape, dtype=np.int16)
    regions[tuple(xyz.T)] = 1+(xyz >= xyz.mean(axis=0)) @ np.array([1, 2, 4])
    counts = np.bincount(regions.ravel(), minlength=9)[1:]
    require(counts.min() >= 64, "Insufficient geometric sector coverage")
    return fit, regions, dict(threshold=float(threshold), componentVoxels=int(body.sum()),
                              fitMaskVoxels=int(fit.sum()), sectorVoxels=counts.tolist())


def difference(a, b):
    return float(np.max(np.abs(np.asarray(a)-np.asarray(b))))


def check_error(error, threshold=1e-7):
    if not np.isfinite(error) or error >= threshold:
        raise RuntimeError("Independent numerical check exceeded the preregistered limit")


def native_qc(image, mask):
    original = qc.temporal_qc(image, mask)
    # Independent integer accumulation. No coordinate transform or interpolation.
    xyz = tuple(np.argwhere(mask).T)
    means, dv = [], []
    previous = None
    for k in range(image.shape[-1]):
        values = np.asarray(image.dataobj[..., k])[xyz].astype(np.int64)
        means.append(int(values.sum())/len(values))
        if previous is not None:
            squared = (values-previous)**2
            dv.append((int(squared.sum())/len(values))**.5)
        previous = values
    errors = [difference(means, original["means"]), difference(dv, original["dvars"])]
    check_error(max(errors))
    return original, dict(voxels=original["voxelCount"], differences=len(dv),
                          meanIntensity=float(np.mean(means)), meanDvars=float(np.mean(dv)),
                          maxMeanError=errors[0], maxDvarsError=errors[1])


def schedules(image, metadata):
    # Preserve the operator's required explicit field. The metadata itself stays unchanged.
    require("SliceEncodingDirection" not in metadata, "Expected the published missing direction")
    try:
        slices.timing(image, metadata, TARGET_SECONDS)
    except ValueError as exc:
        if str(exc) != "Explicit slice direction required":
            raise
    else:
        raise RuntimeError("Strict missing-direction check did not reject the original metadata")
    n = len(metadata["SliceTiming"])
    require(n == 24 and [i for i, size in enumerate(image.shape[:3]) if size == n] == [2]
            and image.header.get_dim_info()[2] in (None, 2), "No unambiguous slice axis")
    primary = slices.timing(image, dict(metadata, SliceEncodingDirection="k"), TARGET_SECONDS)
    choices = {"k": primary}
    note = dict(missingExplicitDirectionRejected=True, resolved="k", slices=n,
                targetSeconds=TARGET_SECONDS, reversedOrder="sensitivity only")
    try:
        choices["k-"] = slices.timing(image, dict(metadata, SliceEncodingDirection="k-"), TARGET_SECONDS)
    except ValueError as exc:
        if str(exc) != "NIfTI acquisition times conflict":
            raise
        note["reversedOrder"] = "rejected by header timing"
    return choices, note


def probe_reference(image, indices, times, probes):
    """Solve the monomial constraints directly. Never use the implementation's weights."""
    require(len(times) == image.shape[2], "Incomplete probe schedule")
    samples = np.stack([np.asarray(image.dataobj[..., t])[tuple(np.asarray(probes).T)]
                        for t in range(image.shape[-1])]).astype(float)
    expected = np.empty((len(indices), len(probes), len(times)))
    for z, acquired in enumerate(times):
        shift = (TARGET_SECONDS-acquired)/3.
        if shift == 0:
            expected[:, :, z] = samples[indices, :, z]
            continue
        offsets = np.arange(-1, 3) if shift > 0 else np.arange(-2, 2)
        nodes = np.vander(offsets, N=4, increasing=True).T
        weights = np.linalg.solve(nodes, shift**np.arange(4))
        frames = indices[:, None]+offsets
        require(frames.min() >= 0 and frames.max() < len(samples), "Probe outside acquisition")
        expected[:, :, z] = np.einsum("ijk,j->ik", samples[frames, :, z], weights)
    return expected


def targets(keep, schedule):
    indices, attrition = slices.supported(keep, schedule["lags"], 0, 0, 6)
    literal = [k for k in range(len(keep)) if keep[k] and all(
        0 <= k+lag < len(keep) and keep[k+lag] for lag in schedule["lags"])]
    if not np.array_equal(indices, literal):
        raise RuntimeError("Censored source support changed")
    return indices, attrition


def qc_pair(dvars, shifts):
    return dict(pairedDifferences=len(dvars),
                meanDvarsUnshiftedAndTimed=np.mean(dvars, axis=0).tolist() if len(dvars) else None,
                sectorRmsShift=list(map(float, shifts)))


def native_timing(image, regions, native, schedule, times, probes=PROBES):
    indices, attrition = targets(np.arange(image.shape[3]) >= REFERENCE, schedule)
    expected = probe_reference(image, indices, times, probes)
    mask = regions > 0
    roi = regions[mask]
    counts = np.bincount(roi, minlength=9)[1:]
    errors, dvars, shifts = [], [], []
    prior = None
    for i, (index, timed, original) in enumerate(slices.corrected_frames(image, schedule, indices)):
        errors.append(difference(timed[tuple(np.asarray(probes).T)], expected[i]))
        raw, values = original[mask], timed[mask]
        shifts.append(np.bincount(roi, weights=values-raw, minlength=9)[1:]/counts)
        if i and index == indices[i-1]+1:
            dvars.append([float(native["dvars"][index-1]), np.sqrt(np.mean((values-prior)**2))])
        prior = values
    require(len(errors) == len(indices) > 0 and len(dvars), "Missing native timing support")
    check_error(max(errors))
    return dict(attrition=attrition, probes=int(expected.size), maxProbeError=max(errors),
                **qc_pair(dvars, np.sqrt(np.mean(np.square(shifts), axis=0))))


def motion_policy(motion):
    fd = qc.displacement(motion, RADIUS_MM)
    direct = [sum(abs(float(x)-float(y))*(1 if i < 3 else RADIUS_MM)
                  for i, (x, y) in enumerate(zip(a, b, strict=True)))
              for a, b in zip(motion[:-1], motion[1:], strict=True)]
    error = difference(fd, direct)
    check_error(error)
    keep = np.arange(len(motion)) >= REFERENCE
    keep[1:] &= fd <= FD_LIMIT
    return keep, dict(radiusMm=RADIUS_MM, fdLimitMm=FD_LIMIT, differences=len(fd),
                      medianFdMm=float(np.median(fd)), p95FdMm=float(np.quantile(fd, .95)),
                      maxFdMm=float(np.max(fd)), maxFdError=error, initialDiscard=REFERENCE,
                      additionalRejected=int((~keep[REFERENCE:]).sum()), retained=int(keep.sum()),
                      referenceKept=bool(keep[REFERENCE]))


def independent_corr(data, motion, indices):
    """Unnormalized design, SVD least squares and explicitly normalized dot products."""
    design = np.column_stack([np.ones(len(indices)), indices, motion[indices]])
    coefficients, _, rank, _ = np.linalg.lstsq(design, data, rcond=None)
    require(rank == 8, "Independent nuisance solve lost rank")
    residual = data-design @ coefficients
    norm = np.sqrt(np.sum(residual**2, axis=0))
    require(np.all(norm > 0), "Zero independent residual")
    columns = residual/norm
    return (columns.T @ columns)[np.triu_indices(len(norm), 1)]


def project_pair(timed, unshifted, motion, indices):
    fit = slices.project(timed, unshifted, motion, indices, 3., motion_terms=6, highpass_seconds=None,
                         min_df=20, max_condition=1_000_000)
    comparisons = (("corrected", timed), ("unshifted", unshifted))
    error = max(difference(fit[key], independent_corr(data, motion, indices)) for key, data in comparisons)
    check_error(error, 1e-8)
    changes = abs(fit["corrected"]-fit["unshifted"])
    return dict(edges=len(changes), residualDf=fit["residualDf"], condition=fit["condition"],
                maxIndependentCorrelationError=error, meanAbsoluteChange=float(changes.mean()),
                maxAbsoluteChange=float(changes.max()))


def unavailable(exc):
    return dict(status="unavailable", reason=str(exc))


def aligned(image, regions, fit, choices):
    report = dict(status="unavailable", referenceIndex=REFERENCE, maxTranslationMm=6.,
                  maxRotationRad=.10, minCorrelation=.90)
    try:
        registration = rigid.estimate_motion(image, fit, REFERENCE, 6., .10, .90)
        motion = registration["motion"]
        keep, censor = motion_policy(motion)
        report.update(censor=censor, fitVoxels=registration["fitVoxels"],
                      minFittedCorrelation=float(registration["correlations"][:, 1].min()),
                      maxAbsTranslationMm=float(np.max(abs(motion[:, :3]))),
                      maxAbsRotationRad=float(np.max(abs(motion[:, 3:]))))
        xyz = registration["xyz"]
        xyz = xyz[regions[tuple(xyz.T)] > 0]
        roi = regions[tuple(xyz.T)]
        counts = np.bincount(roi, minlength=9)[1:]
        all_counts = np.bincount(regions.ravel(), minlength=9)[1:]
        report["commonVoxels"] = counts.tolist()
        require(np.all(counts >= 64) and np.all(counts >= .95*all_counts), "Insufficient common support")
        require(keep[REFERENCE], "Reference rejected by displacement")
        registration["xyz"] = xyz
        series, baseline = rigid._regional(image, regions, SECTORS, registration, 3.)
    except ValueError as exc:
        report.update(unavailable(exc))
        return report
    report.update(status="fitted", orders={})
    prior_indices = previous = None
    for order, schedule in choices.items():
        indices, attrition = targets(keep, schedule)
        row = report["orders"][order] = dict(attrition=attrition)
        try:
            require(len(indices) >= 30, "Insufficient supported frames")
            # 'regional' uses only the native mean and DVARS fields of the first pass.
            timed, raw, paired = slices.regional(image, schedule, indices, {"qc": baseline}, motion,
                                                 registration["centerMm"], SECTORS, xyz, roi, counts)
            row["maxUnshiftedError"] = difference(raw, series[indices])
            check_error(row["maxUnshiftedError"])
            if previous is not None:
                if not np.array_equal(indices, prior_indices):
                    raise RuntimeError("Timing orders changed target indices")
                report["maxControlDifferenceBetweenOrders"] = difference(raw, previous)
                check_error(report["maxControlDifferenceBetweenOrders"])
            prior_indices, previous = indices, raw
            row.update(pairedDifferences=paired["pairedDifferences"],
                       meanDvarsUnshiftedAndTimed=paired["meanDvarsRawAndCorrected"].tolist()
                       if paired["pairedDifferences"] else None,
                       sectorRmsShift=paired["regionalRmsShift"].tolist())
            row.update(correlations=project_pair(timed, raw, motion, indices), status="checked")
        except ValueError as exc:
            row.update(unavailable(exc))
    return report


def run(root):
    require(digest(ROOT/"docs/EPI-WATER-PHANTOM-PLAN.md") == PLAN_SHA, "Frozen plan changed")
    for path, expected in OPERATORS.items():
        require(digest(ROOT/"scripts"/path) == expected, "Original preprocessing code changed")
    root = source.storage(root)
    metadata = source.metadata(root)
    image = bounded(source.read(root, source.IMAGE))
    report = dict(schema="cerbro-epi-water-phantom-v1", protocolCommit=PLAN, planSha256=PLAN_SHA,
                  dataset="ds000172", release="1.0.1", sourceCommit=source.RELEASE,
                  credit="Hsu et al. 2016, OpenfMRI, NSF OCI-1131441", license="PDDL 1.0",
                  gitAnnexMd5=source.ANNEX_MD5, files={
                      k: dict(bytes=v[0], sha256=v[1]) for k, v in source.PINS.items()},
                  codeSha256=OPERATORS | {p.name: digest(p) for p in (Path(__file__), Path(source.__file__))},
                  versions=dict(python=platform.python_version(), numpy=np.__version__,
                                scipy=scipy.__version__, nibabel=nib.__version__))
    try:
        report["geometry"] = shape_check(image, metadata)
        fit, regions, report["mask"] = masks(rigid._frame(image, REFERENCE))
        native, report["nativeQc"] = native_qc(image, regions > 0)
        choices, report["timing"] = schedules(image, metadata)
        report["nativeOrders"] = {}
        for order, schedule in choices.items():
            times = metadata["SliceTiming"]
            report["nativeOrders"][order] = native_timing(
                image, regions, native, schedule, times if order == "k" else times[::-1])
        report["realignment"] = aligned(image, regions, fit, choices)
        alignment = report["realignment"]
        checked = alignment["status"] == "fitted" and all(
            row["status"] == "checked" for row in alignment["orders"].values())
        report["status"] = "checked" if checked else "partial"
    except ValueError as exc:
        report.update(unavailable(exc))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    print(json.dumps(run(args.root), allow_nan=False, indent=2))
