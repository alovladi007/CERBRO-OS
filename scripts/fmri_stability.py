"""Matched native-grid temporal stability and finite-support timing calibration.

Use only inside a reviewed workspace. No image, time course, voxel map or index
list is returned. No fitted nuisance regressors or spatial resampling are used.
"""
import numpy as np

from fmri_motion_qc import require
import fmri_slice_timing as timing

MAX_FRAMES = 256
MAX_SOURCE_VALUES = 2_500_000
MAX_VOXELS = 32_768
CHUNK = 384
BANDS = ("underOneSixth", "oneSixthToThird", "thirdThroughHalf")


def _error(checks, key, left, right, threshold):
    value = float(np.max(np.abs(left-right)))
    require(np.isfinite(value) and value < threshold, "Stability check failed for "+key)
    checks[key] = max(value, checks.get(key, 0.))


def _matrix(indices, keep, lags, weights):
    """Reject incomplete support before indexing to rule out negative-index wrapping."""
    h = np.zeros((len(indices), len(keep)))
    for lag, weight in zip(lags, weights, strict=True):
        if weight == 0:
            continue
        sources = indices+int(lag)
        require(sources.min() >= 0 and sources.max() < len(keep) and keep[sources].all(),
                "Unsupported temporal source")
        h[np.arange(len(indices)), sources] = weight
    require(np.max(np.abs(h.sum(axis=1)-1.)) < 1e-12, "Timing does not preserve a constant")
    return h


def _independent(indices, keep, shift):
    """Solve polynomial exactness instead of reusing the interpolation coefficients."""
    if shift == 0:
        nodes, weights = np.array([0]), np.ones(1)
    else:
        nodes = np.arange(-1, 3) if shift > 0 else np.arange(-2, 2)
        polynomial = np.stack([nodes**j for j in range(4)])
        weights = np.linalg.solve(polynomial, np.array([shift**j for j in range(4)]))
    locations = indices[:, None]+nodes
    require(np.all(locations >= 0) and np.all(locations < len(keep)) and np.all(keep[locations]),
            "Unsupported temporal source")
    h = np.zeros((len(indices), len(keep)))
    np.put_along_axis(h, locations, weights, axis=1)
    return h


def _trend(indices):
    # Both fits depend on the original sample clock, including after censoring.
    scale = 2.*(indices-indices[0])/(indices[-1]-indices[0])-1.
    model = np.column_stack([np.ones(len(indices)), scale, scale**2])
    require(np.linalg.cond(model) < 1e6, "Unstable quadratic detrending")
    q, _ = np.linalg.qr(model, mode="reduced")
    # Independent fit uses a different basis and normalization.
    clock = (indices-indices.mean())/indices.std()
    verify = np.polynomial.legendre.legvander(clock, 2)
    return q, verify


def _direct(design, data):
    coefficients, _, rank, _ = np.linalg.lstsq(design, data, rcond=None)
    require(rank == 3, "Dependent time columns")
    return data-design@coefficients


def _model(matrix, alternative, basis, checks):
    q, verify = basis
    df = matrix.shape[0]-q.shape[1]
    a = matrix-q@(q.T@matrix)
    b = a@a.T
    energy = np.trace(b)
    gain = energy/df
    moments = energy**2/np.sum(b*b)
    power = np.linalg.svd(_direct(verify, alternative), compute_uv=False)**2
    _error(checks, "gain", gain, power.sum()/df, 1e-8)
    _error(checks, "momentRatio", moments, power.sum()**2/(power@power), 1e-8)
    require(gain > 0 and 1-1e-8 <= moments <= df+1e-8, "Degenerate calibration")
    return gain, moments


def _fluctuation(values, basis, checks):
    q, verify = basis
    residual = values-q@(q.T@values)
    _error(checks, "residual", residual, _direct(verify, values), 1e-7)
    mean = values.mean(axis=0)
    variance = np.sum(residual**2, axis=0)/(len(values)-3)
    # Reject numerical round-off around exact polynomial fits as zero variance.
    scale = np.max(np.abs(values), axis=0)
    require(np.isfinite(mean).all() and np.isfinite(variance).all() and np.min(mean) > 0
            and np.all(np.sqrt(variance) > 64*np.finfo(float).eps*scale),
            "Nonpositive signal or degenerate fluctuation")
    return variance, mean/np.sqrt(variance)


def _summary(voxel_slice, values, gain, moments, selected, m):
    taken = selected[voxel_slice]
    ids = np.unique(voxel_slice[taken])
    counts = dict(slices=len(ids), voxels=int(taken.sum()), targets=m, residualDf=m-3)
    if len(ids) == 0:
        return dict(counts, status="empty")
    v, w, native, timed = values[:, taken]
    require(np.isfinite(values[:, taken]).all(), "Invalid voxel statistic")
    observed = 100*(w.sum()/v.sum()-1)
    modeled = 100*(gain[voxel_slice[taken]]@v/v.sum()-1)
    return dict(counts, status="measured", varianceChangePct=float(observed),
                modeledChangePct=float(modeled), observedMinusModeledPp=float(observed-modeled),
                pooledStd=[float(np.sqrt(x.mean())) for x in (v, w)],
                medianSignalToFluctuation=[float(np.median(x)) for x in (native, timed)],
                medianPairedRatioChangePct=float(100*np.median(timed/native-1.)),
                gainRange=[float(gain[ids].min()), float(gain[ids].max())],
                momentRatioRange=[float(moments[ids].min()), float(moments[ids].max())])


def _window(raw, native, timed, slices, schedule, keep, indices, checks, bands=False):
    m = len(indices)
    basis = _trend(indices)
    shift = (schedule["referenceSeconds"]-schedule["acquisitionSeconds"])/schedule["trSeconds"]
    values = np.empty((4, len(slices)))
    gains, moments = np.zeros_like(shift), np.zeros_like(shift)
    for z in np.unique(slices):
        columns = np.flatnonzero(slices == z)
        kernel = _matrix(indices, keep, timing.LAGS, schedule["weights"][:, z])
        alternate = _independent(indices, keep, shift[z])
        gains[z], moments[z] = _model(kernel, alternate, basis, checks)
        for start in range(0, len(columns), CHUNK):
            part = columns[start:start+CHUNK]
            before, after = native[:, part], timed[:, part]
            require(np.array_equal(before, raw[np.ix_(indices, part)]), "Native intensity disagreement")
            _error(checks, "timedIntensity", after, alternate@raw[:, part], 1e-7)
            values[0, part], values[2, part] = _fluctuation(before, basis, checks)
            values[1, part], values[3, part] = _fluctuation(after, basis, checks)
    record = _summary(slices, values, gains, moments, np.ones(len(shift), bool), m)
    if bands:
        level = np.searchsorted([1/6, 1/3], abs(shift), side="right")
        record["absoluteShiftBands"] = {
            name: _summary(slices, values, gains, moments, level == k, m) for k, name in enumerate(BANDS)}
    return record


def _measure(image, mask, schedule, indices):
    raw = np.zeros((image.shape[-1], int(mask.sum())))
    # Populate only used source rows. Unused rows must have zero coefficients.
    used = np.unique(indices[:, None]+schedule["lags"])
    for k in used:
        raw[k] = np.asarray(image.dataobj[..., int(k)], dtype=float)[mask]
    native = np.empty((len(indices), raw.shape[1]))
    timed = np.empty_like(native)
    frames = timing.corrected_frames(image, schedule, indices)
    for i, (k, corrected, original) in zip(range(len(indices)), frames, strict=True):
        require(k == indices[i], "Source frame order changed")
        native[i] = original[mask]
        timed[i] = corrected[mask]
    return raw, native, timed


def _dvars(data, indices):
    before = np.flatnonzero(np.diff(indices) == 1)
    require(len(before) > 0, "No adjacent targets for DVARS")
    return float(np.mean([np.sqrt(np.mean((data[k+1]-data[k])**2)) for k in before]))


def analyze(image, mask, metadata, *, reference_seconds, keep, expected_dvars=None):
    """Analyze both interpolated and matched native data in memory, for one fixed reviewed mask."""
    mask = np.asarray(mask)
    keep = np.asarray(keep)
    require(len(image.shape) == 4 and image.shape[-1] <= MAX_FRAMES and mask.dtype == bool
            and mask.shape == image.shape[:3] and 0 < mask.sum() <= MAX_VOXELS
            and mask.sum()*image.shape[-1] <= MAX_SOURCE_VALUES, "Unsupported stability mask or size")
    require(keep.dtype == bool and keep.shape == (image.shape[-1],), "Invalid source censor mask")
    schedule = timing.timing(image, metadata, reference_seconds)
    require(schedule["maxShiftSeconds"] <= schedule["trSeconds"]*.5, "Shift above half a repetition")
    indices, attrition = timing.supported(keep, schedule["lags"], 0, 0, 6)
    require(len(indices) >= 60, "Need at least two windows of 30 targets")
    slices = np.nonzero(mask)[schedule["axis"]]
    raw, native, timed = _measure(image, mask, schedule, indices)
    checks = {}
    dv = [_dvars(x, indices) for x in (native, timed)]
    if expected_dvars is not None:
        expected = np.asarray(expected_dvars, dtype=float)
        require(expected.shape == (2,), "Expected paired DVARS reference")
        _error(checks, "dvars", np.asarray(dv), expected, 1e-7)
    config = (slices, schedule, keep)
    primary = _window(raw, native, timed, *config, indices, checks, bands=True)
    split = len(indices)//2
    halves = [_window(raw, native[w], timed[w], *config, indices[w], checks)
              for w in (slice(0, split), slice(split, None))]
    del timed

    # Explicit identity interpolation applied to the original image on the exact same support.
    weights = np.zeros_like(schedule["weights"])
    weights[2] = 1.
    identity = dict(schedule, weights=weights, lags=np.array([0]),
                    acquisitionSeconds=np.full(weights.shape[1], float(reference_seconds)))
    match = np.empty_like(native)
    frames = timing.corrected_frames(image, identity, indices)
    for i, (k, corrected, _) in zip(range(len(indices)), frames, strict=True):
        require(k == indices[i], "Identity frame order changed")
        match[i] = corrected[mask]
    require(np.array_equal(native, match), "Identity did not reproduce native samples")
    control = _window(raw, native, match, slices, identity, keep, indices, checks)
    require(abs(control["varianceChangePct"]) < 1e-8
            and abs(control["medianPairedRatioChangePct"]) < 1e-8
            and max(abs(x-1.) for x in control["gainRange"]) < 1e-10
            and max(abs(x-control["residualDf"]) for x in control["momentRatioRange"]) < 1e-8,
            "Identity control failed")

    return dict(attrition=attrition, adjacentPairs=int(np.sum(np.diff(indices) == 1)),
                dvars=dv, primary=primary, halves=halves, identity=control,
                checkedTargetVoxels=int(native.size), nativeExact=True, identityExact=True,
                maximumAbsoluteError=checks)
