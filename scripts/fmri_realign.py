"""Offline, two-pass MRI/fMRI realignment and regional features for approved research inputs."""
from math import prod

import numpy as np
from scipy.ndimage import affine_transform, gaussian_filter, map_coordinates, spline_filter
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

from fmri_motion_qc import _summarize, displacement, geometry, require

METHOD = "cerbro-landmark-rigid-bold-v1"
MAX_VALUES = 1_200_000_000
MAX_FRAME = 2_500_000


def _positive(value):
    return type(value) in (float, int) and np.isfinite(value) and value > 0


def _points(transform, xyz):
    return xyz @ transform[:3, :3].T + transform[:3, 3]


def _inside(xyz, shape):
    return np.all((xyz >= -1e-7) & (xyz <= np.array(shape) - 1 + 1e-7), axis=1)


def register_landmarks(t1, bold, fit, check, max_error_mm):
    """Fit T1 RAS+ mm to reference BOLD RAS+ mm. Never use check landmarks for the fit."""
    require(_positive(max_error_mm), "Invalid landmark tolerance")
    groups = []
    for pairs, minimum in ((fit, 4), (check, 3)):
        a = np.asarray(pairs)
        require(a.ndim == 3 and a.shape[1:] == (2, 3) and minimum <= len(a) <= 128
                and a.dtype.kind in "fiu" and np.isfinite(a).all(), "Expected paired RAS landmarks")
        groups.append(a.astype(float))
    for i, image in enumerate((t1, bold)):
        all_points = np.concatenate(groups)[:, i]
        require(_inside(_points(np.linalg.inv(image.affine), all_points), image.shape[:3]).all(),
                "Landmark outside image")
        require(len(np.unique(all_points, axis=0)) == len(all_points), "Repeated landmark")
        for group, rank in zip(groups, (3, 2)):
            x = group[:, i]
            s = np.linalg.svd(x - x.mean(0), compute_uv=False)
            require(s[rank-1] > .01*s[0], "Insufficient landmark spread")
    x, y = groups[0].transpose(1, 0, 2)
    u, s, vt = np.linalg.svd((x-x.mean(0)).T @ (y-y.mean(0)))
    rotation = vt.T @ u.T
    require(s[-1] > 1e-6*s[0] and np.linalg.det(rotation) > 0,
            "Reflected or ambiguous registration")
    transform = np.eye(4)
    transform[:3, :3] = rotation
    transform[:3, 3] = y.mean(0) - rotation @ x.mean(0)
    report = {}
    for name, pairs in zip(("fit", "check"), groups):
        errors = np.linalg.norm(_points(transform, pairs[:, 0]) - pairs[:, 1], axis=1)
        require(errors.max() <= max_error_mm, "Landmark error exceeds reviewed limit")
        report[name] = dict(count=len(errors), rmsMm=float(np.sqrt(np.mean(errors**2))),
                            maxMm=float(errors.max()))
    return transform, report


def resample_anatomy(t1, atlas, bold, transform):
    """Pull anatomy and integer labels to the BOLD grid with the same physical mapping."""
    for image in (t1, atlas):
        geometry(image, 3, max_values=32_000_000)
    require(t1.shape == atlas.shape and np.allclose(t1.affine, atlas.affine, atol=1e-5, rtol=0),
            "Atlas must be registered to the T1 grid")
    labels = atlas.get_fdata(caching="unchanged")
    require(np.isfinite(labels).all() and labels.min() >= 0 and labels.max() <= 256 and
            np.array_equal(labels, labels.round()), "Invalid atlas labels")
    labels = labels.astype(np.int16)
    hist = np.bincount(labels.ravel(), minlength=257)
    ids = np.flatnonzero(hist[1:]) + 1
    require(len(ids) >= 2, "Insufficient regions")
    values = t1.get_fdata(caching="unchanged")
    require(np.isfinite(values).all(), "Invalid T1 intensities")
    pull = np.linalg.solve(transform @ t1.affine, bold.affine)
    # A fitted identity transform can carry roundoff that sends boundary voxels out of field.
    pull = np.where(abs(pull - np.rint(pull)) < 1e-10, np.rint(pull), pull)
    target = bold.shape[:3]
    out = affine_transform(values, pull, output_shape=target, order=1, cval=np.nan)
    mapped = affine_transform(labels, pull, output_shape=target, order=0, cval=0)
    # Compare physical region volume before and after sampling on the new grid.
    volume_ratio = abs(np.linalg.det(bold.affine[:3, :3])/np.linalg.det(t1.affine[:3, :3]))
    counts = np.bincount(mapped.ravel(), minlength=257)[ids]
    return out, mapped, ids, counts * volume_ratio / hist[ids]


def _unit(x):
    centered = x - x.mean()
    norm = np.linalg.norm(centered)
    require(np.isfinite(norm) and norm > 1e-9, "Insufficient spatial contrast")
    return centered/norm


def _pull(affine, center, params):
    # Reference voxel to moving voxel. Rotations use fixed RAS axes and the image center.
    world = np.eye(4)
    world[:3, :3] = Rotation.from_euler("xyz", params[3:]).as_matrix()
    world[:3, 3] = center + params[:3] - world[:3, :3] @ center
    return np.linalg.solve(affine, world @ affine)


def _frame(bold, index):
    data = np.asarray(bold.dataobj[..., index], dtype=float)
    require(data.shape == bold.shape[:3] and np.isfinite(data).all(), "Invalid BOLD frame")
    return data


def _geometry(bold):
    tr = geometry(bold, 4, max_values=MAX_VALUES)
    require(prod(bold.shape[:3]) <= MAX_FRAME and min(bold.shape[:3]) >= 5 and
            2 <= bold.shape[-1] <= 3000, "Unsupported BOLD dimensions")
    return tr


def estimate_motion(bold, mask, reference, max_translation_mm, max_rotation_rad, min_correlation):
    """Register each volume directly to one fixed reference, preserving all frame indices."""
    _geometry(bold)
    require(type(reference) is int and 0 <= reference < bold.shape[-1] and
            _positive(max_translation_mm) and max_translation_mm <= 30 and
            _positive(max_rotation_rad) and max_rotation_rad <= .5 and
            _positive(min_correlation) and min_correlation < 1, "Invalid motion policy")
    require(mask.dtype == bool and mask.shape == bold.shape[:3], "Invalid fit mask")
    xyz = np.argwhere(mask)
    inner = xyz[np.all((xyz >= 1) & (xyz < np.array(mask.shape)-1), axis=1)]
    require(len(inner) >= 128, "Insufficient registration support")
    # Stable and bounded over the full mask, without per-frame sample selection.
    samples = inner[np.linspace(0, len(inner)-1, min(2048, len(inner)), dtype=int)]
    require(np.linalg.matrix_rank(samples - samples.mean(0)) == 3, "Planar registration support")
    ref = _frame(bold, reference)
    targets = [_unit(vol[tuple(samples.T)]) for vol in (gaussian_filter(ref, 1.), ref)]
    center = _points(bold.affine, (np.asarray(mask.shape)-1)/2)
    bounds = np.repeat([max_translation_mm, max_rotation_rad], 3)
    n = bold.shape[-1]
    motion = np.zeros((n, 6))
    correlations = np.ones((n, 2))
    common = np.ones(len(xyz), dtype=bool)
    for k in range(n):
        if k == reference:
            continue
        frame = _frame(bold, k)
        params = np.zeros(6)
        for volume, target in zip((gaussian_filter(frame, 1.), frame), targets):
            coefficients = spline_filter(volume, order=3, mode="mirror")

            def residual(p):
                points = _points(_pull(bold.affine, center, p), samples)
                values = map_coordinates(coefficients, points.T, order=3, mode="mirror", prefilter=False)
                return _unit(values) - target

            fit = least_squares(residual, params, bounds=(-bounds, bounds), max_nfev=45,
                                x_scale=bounds, ftol=1e-7, gtol=1e-8, xtol=1e-7)
            params = fit.x
        # A small cost alone does not establish that all six axes are identifiable.
        require(fit.success and np.all(abs(params) < .9999*bounds) and
                np.linalg.cond(fit.jac * bounds) < 1e5, "Motion fit failed or reached limit")
        pull = _pull(bold.affine, center, params)
        require(_inside(_points(pull, samples), mask.shape).all(), "Fit samples outside acquired image")
        motion[k] = params
        correlations[k] = [_unit(frame[tuple(samples.T)]) @ targets[-1], 1. - fit.cost]
        require(correlations[k, 1] >= min_correlation and
                correlations[k, 1] + 1e-7 >= correlations[k, 0], "Poor motion fit")
        common &= _inside(_points(pull, xyz), mask.shape)
    return dict(motion=motion, centerMm=center, correlations=correlations, xyz=xyz[common],
                fitVoxels=len(samples), reference=reference)


def _regional(bold, labels, ids, registration, tr):
    """Second pass. Use identical in-field reference voxels across the whole run."""
    xyz = registration["xyz"]
    roi = labels[tuple(xyz.T)]
    counts = np.bincount(roi, minlength=257)[ids]
    n = bold.shape[-1]
    series = np.empty((n, len(ids)))
    means = np.empty(n)
    dvars = np.empty(n-1)
    previous = None
    for k, params in enumerate(registration["motion"]):
        ref_to_frame = _pull(bold.affine, registration["centerMm"], params)
        sample = _points(ref_to_frame, xyz).clip(0, np.asarray(labels.shape)-1)
        voxels = map_coordinates(_frame(bold, k), sample.T, order=3, mode="mirror")
        series[k] = np.bincount(roi, weights=voxels, minlength=257)[ids]/counts
        means[k] = voxels.mean()
        if k:
            dvars[k-1] = np.sqrt(np.mean((voxels-previous)**2))
        previous = voxels
    require(all(np.isfinite(a).all() for a in (means, series, dvars)), "Invalid regional data")
    return series, dict(voxelCount=len(xyz), trSeconds=tr, means=means, dvars=dvars)


def analyze(t1, bold, atlas, *, fit, check, max_error_mm, reference, max_translation_mm,
            max_rotation_rad, min_correlation, min_coverage, min_voxels, radius_mm, fd_limit_mm,
            discard, dvars_limit=None):
    """Return a private run report. No image, participant ID or path is written by this API."""
    tr = _geometry(bold)
    geometry(t1, 3, max_values=32_000_000)
    require(type(discard) is int and 0 <= discard <= bold.shape[-1]-30 and
            type(reference) is int and discard <= reference < bold.shape[-1] and
            _positive(min_coverage) and min_coverage <= 1 and type(min_voxels) is int and
            min_voxels >= 1 and _positive(radius_mm) and _positive(fd_limit_mm) and
            (dvars_limit is None or _positive(dvars_limit)), "Invalid analysis policy")
    transform, alignment = register_landmarks(t1, bold, fit, check, max_error_mm)
    t, labels, ids, ratio = resample_anatomy(t1, atlas, bold, transform)
    counts = np.bincount(labels.ravel(), minlength=257)[ids]
    require(np.all(counts >= min_voxels) and np.all(ratio >= min_coverage) and
            np.all(ratio <= 1/min_coverage), "Region lost or distorted during alignment")
    registration = estimate_motion(bold, labels > 0, reference, max_translation_mm,
                                   max_rotation_rad, min_correlation)
    xyz = registration["xyz"]
    roi = labels[tuple(xyz.T)]
    valid = np.bincount(roi, minlength=257)[ids]
    require(np.all(valid >= min_voxels) and np.all(valid/counts >= min_coverage),
            "Insufficient common region coverage")
    values = t[tuple(xyz.T)]
    require(np.isfinite(values).all(), "Nonfinite regional T1")
    medians = [np.median(values[roi == label]) for label in ids]
    series, qc = _regional(bold, labels, ids, registration, tr)
    motion = registration["motion"]
    fd = displacement(motion, radius_mm)
    result = _summarize(ids, medians, series, qc, motion, fd, radius_mm, fd_limit_mm, dvars_limit, discard)
    require(result["keep"][reference], "Reference frame censored")
    result["policy"].update(maxErrorMm=max_error_mm, minCoverage=min_coverage, minVoxels=min_voxels,
                            maxTranslationMm=max_translation_mm, maxRotationRad=max_rotation_rad,
                            minCorrelation=min_correlation)
    del registration["xyz"]
    result.update(method=METHOD, alignment=alignment, t1ToBoldMm=transform,
                  regionVolumeRatios=ratio, mappedVoxels=counts, commonVoxels=valid,
                  registration=registration, shape=bold.shape)
    return result
