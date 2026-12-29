"""Offline, in-memory QC and motion-censored ROI analysis of already aligned research images."""
from math import prod

import nibabel as nib
import numpy as np

METHOD = "cerbro-motion-censored-roi-v1"


def require(valid, reason):
    if not valid:
        raise ValueError(reason)


def geometry(image, dimensions, *, max_values=60_000_000):
    require(isinstance(image, (nib.Nifti1Image, nib.Nifti2Image)) and
            len(image.shape) == dimensions and all(v > 0 for v in image.shape) and
            prod(image.shape) <= max_values and image.get_data_dtype().kind in "fiu",
            "Expected bounded real NIfTI data")
    units = image.header.get_xyzt_units()
    require(units[0] == "mm", "Require coordinates in millimeters")
    affine = image.affine
    require(affine is not None and np.isfinite(affine).all() and
            np.array_equal(affine[3], [0, 0, 0, 1]) and np.linalg.matrix_rank(affine) == 4,
            "Invalid image affine")
    forms = [m for m, code in [image.get_qform(coded=True), image.get_sform(coded=True)] if code]
    require(forms and all(np.allclose(m, affine, atol=1e-4, rtol=0) for m in forms),
            "Missing or conflicting coded transforms")
    require(np.allclose(np.linalg.norm(affine[:3, :3], axis=0), image.header.get_zooms()[:3],
                        rtol=1e-5, atol=1e-5), "Voxel sizes disagree with the image transform")
    if dimensions == 4:
        tr = float(image.header.get_zooms()[3])
        require(units[1] == "sec" and np.isfinite(tr) and tr > 0, "Require positive TR in seconds")
        return tr


def _load_qc(bold, mask):
    """Masked frame means and unstandardized DVARS. The first frame has no preceding difference."""
    tr = geometry(bold, 4)
    mask = np.asarray(mask)
    require(mask.shape == bold.shape[:3] and mask.dtype == bool and mask.any() and
            2 <= bold.shape[-1] <= 3000, "Expected a matching nonempty mask and 2–3000 frames")
    data = bold.get_fdata(dtype=np.float64, caching="unchanged")
    require(np.isfinite(data).all(), "Nonfinite image")
    means, dvars = [], []
    previous = None
    for frame in np.moveaxis(data, -1, 0):
        voxels = frame[mask]
        means.append(voxels.mean())
        if previous is not None:
            dvars.append(np.sqrt(np.mean((voxels - previous)**2)))
        previous = voxels
    require(np.isfinite(means).all() and np.isfinite(dvars).all(), "Nonfinite temporal QC")
    return data, dict(trSeconds=tr, voxelCount=int(mask.sum()), means=np.array(means), dvars=np.array(dvars))


def temporal_qc(bold, mask):
    """Masked means and first differences. Includes no zero-padded DVARS for frame zero."""
    return _load_qc(bold, mask)[1]


def displacement(motion, radius_mm):
    """Consecutive L1 displacement from XYZ translations (mm), then unwrapped rotations (rad)."""
    x = np.asarray(motion)
    require(x.ndim == 2 and x.shape[1] == 6 and 2 <= len(x) <= 3000 and x.dtype.kind in "fiu"
            and np.isfinite(x).all() and type(radius_mm) in (float, int)
            and np.isfinite(radius_mm) and radius_mm > 0, "Invalid motion or radius")
    delta = np.abs(np.diff(x.astype(float), axis=0))
    result = delta[:, :3].sum(1) + float(radius_mm)*delta[:, 3:].sum(1)
    require(np.isfinite(result).all(), "Nonfinite displacement")
    return result


def analyze(t1, bold, atlas, motion, *, radius_mm, fd_limit_mm, dvars_limit=None,
            extra_confounds=None, discard=0):
    """Fit nuisance terms on retained rows at original frame times. Return private local features."""
    geometry(bold, 4)
    for image in (t1, atlas):
        geometry(image, 3)
        require(image.shape == bold.shape[:3] and np.allclose(image.affine, bold.affine, rtol=0, atol=1e-5),
                "Mismatch between registered grids")
    n = bold.shape[-1]
    motion = np.asarray(motion)
    fd = displacement(motion, radius_mm)
    require(len(motion) == n and type(discard) is int and 0 <= discard <= n-30,
            "Frame mismatch or insufficient frames")
    for limit in [fd_limit_mm] + ([] if dvars_limit is None else [dvars_limit]):
        require(type(limit) in (int, float) and np.isfinite(limit) and limit > 0, "Invalid censor limit")
    nuisance = motion.astype(float)
    if extra_confounds is not None:
        extra = np.asarray(extra_confounds)
        require(extra.ndim == 2 and extra.shape[0] == n and 1 <= extra.shape[1] <= 26
                and extra.dtype.kind in "fiu" and np.isfinite(extra).all(), "Invalid extra confounds")
        nuisance = np.column_stack([nuisance, extra])
    labels = atlas.get_fdata(caching="unchanged")
    require(np.isfinite(labels).all() and labels.min() >= 0 and labels.max() <= 256 and
            np.array_equal(labels, labels.round()), "Expected integral atlas labels from 0 to 256")
    labels = labels.astype(np.int32)
    ids = np.unique(labels[labels > 0])
    require(len(ids) >= 2, "Need at least two regions")
    t = t1.get_fdata(caching="unchanged")
    require(np.isfinite(t).all(), "Nonfinite T1")
    data, qc = _load_qc(bold, labels > 0)
    ts = np.stack([data[labels == i].mean(axis=0) for i in ids], axis=1)
    return _summarize(ids, [np.median(t[labels == i]) for i in ids], ts, qc, nuisance, fd,
                      radius_mm, fd_limit_mm, dvars_limit, discard)


def _summarize(ids, t1_medians, series, qc, nuisance, fd, radius_mm, fd_limit_mm, dvars_limit, discard):
    """Shared validated inputs from either the aligned-volume or streaming realignment operator."""
    n = len(series)
    bad = fd > fd_limit_mm
    if dvars_limit is not None:
        bad |= qc["dvars"] > dvars_limit
    keep = np.arange(n) >= discard
    keep[1:] &= ~bad
    require(keep.sum() >= 30, "Too few frames after censoring")
    # Trend is based on original time. Closing gaps would change its projection.
    design = np.column_stack([np.ones(n), np.linspace(-1., 1., n), nuisance])[keep]
    require(len(design)-design.shape[1] >= 20 and np.linalg.matrix_rank(design) == design.shape[1],
            "Insufficient degrees of freedom or dependent confounds")
    basis = np.linalg.qr(design, mode="reduced")[0]
    ts = series[keep]
    residual = ts - basis @ (basis.T @ ts)
    require(np.all(residual.std(0) > 1e-10*np.maximum(1, ts.std(0))), "Degenerate regional residual")
    corr = np.corrcoef(residual.T)
    require(np.isfinite(corr).all(), "Nonfinite correlation")
    values = np.r_[t1_medians, corr[np.triu_indices(len(ids), 1)]]
    return dict(method=METHOD, labels=ids, features=values, keep=keep, fdMm=fd, qc=qc,
                policy=dict(radiusMm=radius_mm, fdLimitMm=fd_limit_mm, dvarsLimit=dvars_limit, discard=discard),
                retained=int(keep.sum()), residualDf=len(design)-design.shape[1])
