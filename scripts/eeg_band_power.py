"""Fixed 160 Hz EEG band-power comparator on preprocessed two-second windows.

The caller sets single-thread numerical limits before importing NumPy/SciPy.
No file access, split construction, threshold selection or target labels here.
"""
import numpy as np
from scipy.optimize import root
from scipy.special import expit


_BLOCK = 16
_PENALTY = 10.
_TOL = 1e-7
_FREQ = np.fft.rfftfreq(320, d=1/160)
_BANDS = tuple((_FREQ >= a) & (_FREQ < b) for a, b in ((8, 12), (12, 20), (20, 30)))
_WINDOW = np.hanning(320)


def _require(ok, reason):
    if not ok:
        raise ValueError(reason)


def _basis():
    # Explicit DFT rows in half-hertz steps, using bounded phases.
    k = np.arange(16, 60)[:, None]
    j = np.arange(320)
    angle = ((k*j+160) % 320-160)*(np.pi/160)
    window = .5-.5*np.cos(2*np.pi*j/319)
    return np.cos(angle)*window, -np.sin(angle)*window


_COS, _SIN = _basis()


def _direct(block):
    # Do not reuse the FFT, frequency masks, or its tapered samples.
    rows = block.reshape(-1, 320).astype(np.float64)
    rows -= rows.sum(axis=1, keepdims=True)/320
    power = (rows @ _COS.T)**2 + (rows @ _SIN.T)**2
    # Bins 16:24, 24:40 and 40:60 in the original 320-point transform.
    bands = np.add.reduceat(power, (0, 8, 24), axis=1)
    return np.log(np.maximum(bands, 1e-12)).reshape(len(block), 30)


def _features(block):
    x = block.astype(np.float64)
    _require(np.isfinite(x).all(), "Nonfinite EEG window")
    x -= x.mean(axis=-1, keepdims=True)
    spectrum = np.fft.rfft(x*_WINDOW, axis=-1)
    power = np.abs(spectrum)**2
    bands = np.stack([power[..., mask].sum(axis=-1) for mask in _BANDS], axis=-1)
    features = np.log(np.maximum(bands, 1e-12)).reshape(len(block), 30)
    reference = _direct(block)
    _require(reference.shape == features.shape, "Fourier feature dimensions differ")
    error = float(np.max(np.abs(features-reference)))
    _require(error <= _TOL, "Fourier feature disagreement")
    return features, error


def _batches(windows):
    for start in range(0, len(windows), _BLOCK):
        block = windows[start:start+_BLOCK]
        features, error = _features(block)
        yield slice(start, start+len(block)), features, error


def _standardize(x, mean, scale):
    # Do not divide inactive columns, even if the target values vary.
    return np.divide(x-mean, scale, out=np.zeros_like(x), where=scale >= 1e-12)


def _newton(x, y):
    design = np.column_stack((np.ones(len(y)), x))
    penalty = np.full(design.shape[1], _PENALTY)
    penalty[0] = 0.
    beta = np.zeros_like(penalty)
    beta[0] = np.log(y.sum()/(len(y)-y.sum()))

    def loss(b):
        losses = np.logaddexp(0., (1.-2.*y)*(design @ b))
        return losses.sum() + .5*np.dot(penalty, b*b)

    for iteration in range(101):
        prob = expit(design @ beta)
        gradient = design.T @ (prob-y) + penalty*beta
        norm = float(np.max(np.abs(gradient)))
        if norm <= 1e-8:
            return beta, iteration, norm
        if iteration == 100:
            break
        curvature = prob*(1.-prob)
        hessian = design.T @ (curvature[:, None]*design) + np.diag(penalty)
        step = np.linalg.solve(hessian, gradient)
        descent = gradient @ step
        _require(np.isfinite(descent) and descent > 0., "Invalid Newton direction")
        initial = loss(beta)
        # Armijo decrease with a rounding allowance near stationarity.
        slack = 8*np.finfo(np.float64).eps*max(1., initial)
        for backtrack in range(40):
            rate = .5**backtrack
            trial = beta-rate*step
            if loss(trial) <= initial-1e-4*rate*descent+slack:
                beta = trial
                break
        else:
            raise ValueError("Logistic line search failed")
    raise ValueError("Logistic fit did not converge")


def _score(x, b):
    # Independent implementation uses slopes first and intercept last.
    return np.einsum("ij,j->i", x, b[:-1], optimize=False)+b[-1]


def _reference(x, y):
    signed = 2*y-1
    matrix = np.column_stack((x, np.ones(len(y))))

    def equations(b):
        # Gradient of log(1+exp(-signed*score)). Work in log space
        # instead of subtracting a label from a rounded probability.
        residual = -signed*np.exp(-np.logaddexp(0., signed*_score(x, b)))
        slopes = np.einsum("ij,i->j", x, residual, optimize=False)+10.*b[:-1]
        return np.append(slopes, residual.sum())

    def derivative(b):
        scores = _score(x, b)
        weights = np.exp(-np.logaddexp(0., scores)-np.logaddexp(0., -scores))
        jac = np.einsum("ij,ik->jk", weights[:, None]*matrix, matrix, optimize=False)
        jac[:-1, :-1] += 10.*np.eye(x.shape[1])
        return jac

    # Levenberg-Marquardt from zero, independently of the Newton trajectory.
    # A successful least-squares termination alone does not certify a root.
    solution = root(equations, np.zeros(x.shape[1]+1), method="lm", jac=derivative,
                    options={"xtol": 1e-12, "ftol": 1e-12, "gtol": 1e-12, "maxiter": 400})
    _require(solution.success and np.isfinite(solution.x).all(), "Independent logistic fit failed")
    return solution.x, float(np.max(np.abs(equations(solution.x))))


def _probabilities(x, beta, other):
    # Rowwise scores do not depend on the size of a target batch.
    p = expit(beta[0]+np.sum(x*beta[1:], axis=1))
    q = np.exp(-np.logaddexp(0., -_score(x, other)))
    error = float(np.max(np.abs(p-q)))
    _require(error <= _TOL, "Logistic prediction disagreement")
    return p, error


def predict(train, labels, target):
    """Return P(label=1) for target windows in input order and aggregate checks.

    Both inputs are float32 arrays shaped (trials, 10, 320). Each development
    row has the same weight. All 30 log powers are in channel-major order.
    """
    for a in (train, target):
        _require(isinstance(a, np.ndarray) and not np.ma.isMaskedArray(a)
                 and a.ndim == 3 and a.shape[1:] == (10, 320) and len(a) > 0
                 and a.dtype == np.float32, "Expected float32 EEG windows")
    _require(isinstance(labels, np.ndarray) and not np.ma.isMaskedArray(labels)
             and labels.shape == (len(train),) and labels.dtype.kind in "biuf"
             and ((labels == 0) | (labels == 1)).all() and (labels == 0).any() and (labels == 1).any(),
             "Expected both binary development labels")

    with np.errstate(over="raise", invalid="raise", divide="raise", under="ignore"):
        y = np.asarray(labels, dtype=np.float64)
        x = np.empty((len(train), 30))
        feature_max = 0.
        for rows, features, error in _batches(train):
            x[rows] = features
            feature_max = max(feature_max, error)
        # Shift before computing population moments to avoid spurious
        # variance in exactly constant columns across many trials.
        centered = x-x[0]
        mean = x[0]+centered.mean(axis=0)
        scale = centered.std(axis=0, ddof=0)
        x = _standardize(x, mean, scale)
        beta, iterations, gradient = _newton(x, y)
        other, residual = _reference(x, y)
        _require(0. <= gradient <= 1e-8 and 0. <= residual <= _TOL,
                 "Logistic gradient check failed")
        _, probability_max = _probabilities(x, beta, other)
        out = np.empty(len(target), dtype=np.float64)
        for rows, features, error in _batches(target):
            feature_max = max(feature_max, error)
            out[rows], delta = _probabilities(_standardize(features, mean, scale), beta, other)
            probability_max = max(probability_max, delta)
        return out, dict(featureMax=feature_max, gradientMax=max(gradient, residual),
                         probabilityMax=probability_max, iterations=iterations,
                         constantFeatures=int(np.count_nonzero(scale < 1e-12)))
