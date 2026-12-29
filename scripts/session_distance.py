"""Concurrent held-person prediction of relative repeat-scan distances.

One offline pass of the frozen comparison. A release requires two fresh
passes with identical aggregate bytes. Never write participant-level output.
"""
from collections import Counter
import gc
from hashlib import sha256
from itertools import combinations
import json
import math
import os
from pathlib import Path
import platform
import re
import resource
import sys
from typing import NamedTuple

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
PLAN = ROOT/"docs/SESSION-DISTANCE-PLAN.md"
PROTOCOL = "4a5aece194f83b8f11b38603baefba9e8f8afb67"
PLAN_SHA = "e20cdbe6e94f2d33f1484de26c5240f1896eacf740a2ef3810b91502862ae13a"
SCHEMA = "cerebro-session-distance-v1"
MODULES = ("state_replay", "connectome_contrasts", "contrast_statistics", "connectome_study",
           "connectome_sessions", "connectome_fetch", "physionet_fetch", "graz_fetch")
THREADS = ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
NAME = "eeg-fmri_connectomes_desikan.zip"
FILE = dict(bytes=33_881_215, md5="def75312aec82a0520b255889235d413",
            sha256="b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346")
SITE = "64Ch3T"
MEMBERS = {site: f"eeg-fmri_connectomes_desikan_scrubbed_{site}.mat"
           for site in ("64Ch1_5T", SITE, "64Ch7T", "256Ch3T")}
PEOPLE, EDGES = 23, 2278
BANDS = ("delta", "theta", "alpha", "beta", "gamma")
BOOT, BOOT_SEED, SHUFFLES, SHUFFLE_SEED = 10000, 3905121, 19999, 3905122
BATCH, DIRECT = 64, 32
MINIMUM, TIE = 1e-14, 1e-12
METHODS = ("position", "positionPlusEeg", "equal")
METRICS = (*METHODS, "gain", "absoluteDifference", "eegOverEqual", "positionOverEqual")
BASELINE = dict(fmri=.04249738, eeg=.00050851)

if __name__ == "__main__":
    os.umask(0o077)
    for key in THREADS:
        os.environ[key] = "1"

import numpy as np
import scipy


class Stop(ValueError):
    """Fixed failure reasons only. Do not interpolate any values or paths."""


def require(ok, message="Numerical verification failed"):
    if not ok:
        raise Stop(message)


def compare(actual, reference):
    x, y = np.asarray(actual), np.asarray(reference)
    require(x.shape == y.shape and np.isfinite(x).all() and np.isfinite(y).all() and
            np.all(np.abs(x-y) <= 1e-10 + 1e-10*np.abs(y)))


def budget():
    usage = resource.getrusage(resource.RUSAGE_SELF)
    require(usage.ru_maxrss < 180*1024 and usage.ru_utime+usage.ru_stime <= 180, "Budget exceeded")


def runtime():
    require(sys.platform == "linux" and platform.python_implementation() == "CPython" and
            sys.flags.isolated and sys.dont_write_bytecode and all(os.environ[k] == "1" for k in THREADS) and
            (sys.version_info[:3], np.__version__, scipy.__version__) == ((3, 12, 16), "2.3.5", "1.17.0"),
            "Incorrect runtime")
    return dict(python="3.12.16", implementation="CPython", numpy=np.__version__,
                scipy=scipy.__version__, numericalThreads=1)


def pins():
    # The published plan is itself pinned and is the only source of the
    # dependency digest table. Check the exact path set before any reads.
    require(PLAN.resolve() == PLAN and sha256(PLAN.read_bytes()).hexdigest() == PLAN_SHA, "Plan changed")
    rows = re.findall(r"^\| `([\w./-]+)` \| `([a-f0-9]{64})` \|$", PLAN.read_text(encoding="utf8"), re.M)
    expected = {"scripts/"+m+".py" for m in MODULES} | {"docs/FMRI-REPEATABILITY.md", "scripts/connectome.lock.json"}
    require(len(rows) == len(expected) and {name for name, _ in rows} == expected, "Invalid manifest")
    for name, digest in rows:
        path = ROOT/name
        require(path.resolve() == path and path.stat().st_size < 300000 and
                sha256(path.read_bytes()).hexdigest() == digest, "Changed dependency")
    return {Path(name).name: digest for name, digest in rows} | {HERE.name: sha256(HERE.read_bytes()).hexdigest()}


def readers():
    pins()
    sys.path.insert(0, str(HERE.parent))
    import state_replay as old
    import connectome_contrasts as separate
    require(all(Path(sys.modules[m].__file__).resolve() == HERE.with_name(m+".py") for m in MODULES) and
            separate.manifest()[NAME] == old.manifest()[NAME] == FILE and
            old.SITE == separate.REPEAT == SITE and tuple(old.BANDS) == tuple(separate.BANDS) == BANDS and
            old.ATLASES["desikan"] == 68 and set(old.SITES) == set(MEMBERS), "Reader mismatch")
    return old, separate


def check_roster(names):
    require(sorted(names) == sorted(MEMBERS.values()), "Unexpected source members")


def check_layout(sessions, keys, sizes):
    require(len(sessions) == len(keys) == len(sizes) == 26 and Counter(sizes) == {2: 3, 3: 23},
            "Unexpected session counts")
    seen = set()
    for (person, labels), separate, n in zip(sessions, keys, sizes, strict=True):
        require(isinstance(person, str) and person.strip() and person.strip() not in seen and
                len(labels) == n and all(isinstance(x, str) and x.strip() for x in labels) and
                len({x.strip() for x in labels}) == n and separate == (SITE, person, tuple(x.strip() for x in labels)),
                "Invalid identity or session order")
        seen.add(person.strip())


def check_vectors(data, sizes, alternate):
    require(set(data) == {"eeg", "fmri"} and len(data["eeg"]) == len(data["fmri"]) == len(sizes) == 26 and
            alternate.shape == (75, 2, EDGES) and alternate.dtype == np.float64, "Invalid source layout")
    for key, count in (("eeg", 5), ("fmri", 1)):
        seen = set()
        index = 0
        for block, size in zip(data[key], sizes, strict=True):
            require(block.shape == (size, count*EDGES) and block.dtype == np.float64 and
                    np.isfinite(block).all() and np.all(np.ptp(block.reshape(size, count, EDGES), axis=2) > 0),
                    "Invalid measurement")
            for v in block:
                digest = sha256((v+0.).tobytes()).digest()  # canonicalize signed zero
                require(digest not in seen, "Duplicate measurement")
                seen.add(digest)
                current = v[2*EDGES:3*EDGES] if key == "eeg" else v
                require(np.array_equal(current, alternate[index, int(key == "fmri")]), "Reader disagreement")
                index += 1
        require(index == len(seen) == 75, "Wrong measurement count")


def read(root, old, separate):
    require(root.is_absolute() and root.resolve(strict=True) == root and old.private(root) == root,
            "Use a canonical private directory")
    with separate.archive(root/NAME, FILE) as archive:
        check_roster(archive.namelist())
        with archive.open(MEMBERS[SITE]) as stream:
            records = separate.loadmat(stream, simplify_cells=True, variable_names=["subj"])["subj"]
        alternate = np.empty((75, 2, EDGES))
        keys, sizes = separate.read_center(records, SITE, "desikan", alternate, set())
        del records
    gc.collect()
    budget()
    sessions, data, digest = old.load_group(root, "desikan")
    require(digest == FILE["sha256"], "Archive mismatch")
    check_layout(sessions, keys, sizes)
    check_vectors(data, sizes, alternate)
    budget()
    return data


def distances(block, bands=1, correlation=False):
    """Return distances in (1,2), (1,3), (2,3) order, or the one available pair."""
    require(block.ndim == 2 and len(block) in (2, 3) and bands in (1, 5) and
            block.shape[1] % bands == 0 and block.shape[1]//bands >= 2 and np.isfinite(block).all())
    x = np.asarray(block, dtype=np.float64).reshape(len(block), bands, -1)
    if correlation:
        centered = x-x.mean(axis=2, keepdims=True)
        norms = np.linalg.norm(centered, axis=2)
        require((norms > 0).all(), "Zero centered norm")
    results = []
    for i, j in combinations(range(len(x)), 2):
        if correlation:
            a, b = centered[i], centered[j]
            corr = np.sum(a*b, axis=1)/(norms[i]*norms[j])
            require(np.all(np.abs(corr) <= 1+TIE), "Invalid correlation")
            value = 1-np.clip(corr, -1, 1)
            unit_delta = a/norms[i, :, None]-b/norms[j, :, None]
            compare(value, np.sum(unit_delta**2, axis=1)/2)
            results.append(value.mean())
        else:
            a, b = x[i].ravel(), x[j].ravel()
            value = np.mean((a-b)**2)
            compare(value, (a@a+b@b-2*(a@b))/len(a))
            results.append(value)
    out = np.asarray(results, dtype=np.float64)
    require(np.isfinite(out).all() and (out >= 0).all(), "Invalid distance")
    return out


def relative(values):
    d = np.asarray(values, dtype=np.float64)
    require(d.ndim == 2 and d.shape[1] == 3 and np.isfinite(d).all() and (d >= 0).all())
    scale = d.mean(axis=1, keepdims=True)
    require((scale > MINIMUM).all(), "Zero distance scale")
    result = d/scale
    compare(result.mean(axis=1), np.ones(len(d)))
    scaled = d*np.arange(2, len(d)+2)[:, None]
    compare(result, 3*scaled/scaled.sum(axis=1, keepdims=True))
    return result


def prepare(data):
    raw, means = {}, {}
    for key in ("eeg", "fmri"):
        raw[key] = [distances(x, 5 if key == "eeg" else 1) for x in data[key]]
        require(Counter(map(len, raw[key])) == {1: 3, 3: PEOPLE})
        means[key] = float(np.mean([d.mean() for d in raw[key]]))
        require(abs(means[key]-BASELINE[key]) <= 5.1e-9, "Prior repeatability changed")
    index = [i for i, pair in enumerate(raw["eeg"]) if len(pair) == 3]
    require(index == [i for i, pair in enumerate(raw["fmri"]) if len(pair) == 3])
    primary, pattern = [], []
    for key in ("eeg", "fmri"):
        primary.append(relative([raw[key][i] for i in index]))
        pattern.append(relative([distances(data[key][i], 5 if key == "eeg" else 1, True) for i in index]))
    return primary, pattern, means


class Fit(NamedTuple):
    predictions: np.ndarray
    slopes: np.ndarray
    losses: np.ndarray
    scores: np.ndarray


def fit(x, y, weights):
    """Batch leave-person-out fits, explicitly excluding all copies of each target.

    The training matrices have n-1 columns. They never index the held triplet.
    Empty positions for absent people are not folds and carry zero scoring weight.
    """
    weights = np.asarray(weights)
    require(weights.ndim == 2 and weights.dtype.kind in "iu" and np.all(weights >= 0) and
            np.all(np.count_nonzero(weights, axis=1) >= 3), "Invalid participant weights")
    draws, n = weights.shape
    x, y = (np.broadcast_to(np.asarray(data, dtype=np.float64), (draws, n, 3)) for data in (x, y))
    require(np.isfinite(x).all() and np.isfinite(y).all())
    draw, held = np.nonzero(weights)
    others = np.where(~np.eye(n, dtype=bool))[1].reshape(n, n-1)[held]
    train_w = weights[draw[:, None], others].astype(np.float64)
    mass = train_w.sum(axis=1)
    train_x, train_y = x[draw[:, None], others], y[draw[:, None], others]
    mx = np.einsum("ij,ijk->ik", train_w, train_x)/mass[:, None]
    my = np.einsum("ij,ijk->ik", train_w, train_y)/mass[:, None]
    train_x -= mx[:, None, :]
    train_y -= my[:, None, :]
    denominator = np.einsum("ij,ijk,ijk->i", train_w, train_x, train_x)
    require(np.all(denominator/(3*mass) > MINIMUM), "Degenerate EEG training fold")
    slope = np.einsum("ij,ijk,ijk->i", train_w, train_x, train_y)/denominator
    slopes = np.zeros((draws, n))
    slopes[draw, held] = slope
    predictions = np.zeros((draws, n, 3, 3))
    predictions[draw, held, 0] = my
    predictions[draw, held, 1] = my+slope[:, None]*(x[draw, held]-mx)
    predictions[draw, held, 2] = 1.
    # Open the held target only for scoring.
    losses = np.zeros((draws, n, 3))
    losses[draw, held] = ((predictions[draw, held]-y[draw, held, None, :])**2).mean(axis=2)
    mse = np.einsum("ij,ijk->ik", weights.astype(float), losses)/weights.sum(axis=1)[:, None]
    pos, added, equal = mse.T
    require(np.all(pos > MINIMUM) and np.all(equal > MINIMUM), "Zero comparator error")
    scores = np.column_stack((pos, added, equal, 1-added/pos, pos-added, 1-added/equal, 1-pos/equal))
    result = Fit(predictions, slopes, losses, scores)
    require(all(np.isfinite(item).all() for item in result), "Nonfinite fit")
    return result


def direct(x, y, weights):
    """Independent loop using expanded copies and centered dot products."""
    n = len(weights)
    sample = np.repeat(np.arange(n), weights)
    prediction, slopes, losses = np.zeros((n, 3, 3)), np.zeros(n), np.zeros((n, 3))
    for i in np.unique(sample):
        keep = sample[sample != i]
        a, b = x[keep], y[keep]
        predictor, target = a.mean(0), b.mean(0)
        dx, dy = (a-predictor).ravel(), (b-target).ravel()
        require(dx@dx/len(dx) > MINIMUM)
        slopes[i] = dx@dy/(dx@dx)
        prediction[i] = target, target+slopes[i]*(x[i]-predictor), np.ones(3)
        for j in range(3):
            residual = prediction[i, j]-y[i]
            losses[i, j] = residual@residual/3
    p, e, u = losses[sample].mean(0)
    require(p > MINIMUM and u > MINIMUM)
    return Fit(prediction, slopes, losses, np.array([p, e, u, (p-e)/p, p-e, (u-e)/u, (u-p)/u]))


def verify_fit(result, x, y, weights, index=0):
    reference = direct(x, y, weights)
    for actual, expected in zip(result, reference, strict=True):
        compare(actual[index], expected)
    return reference


def verify_exclusion(x, y, fit_result):
    """Alter only the held fMRI target in each of n separate copies."""
    n = len(y)
    variants = np.broadcast_to(y, (n, n, 3)).copy()
    index = np.arange(n)
    for i in index:
        substitute = [.5, 1., 1.5] if not np.array_equal(y[i], [.5, 1., 1.5]) else [1., .5, 1.5]
        variants[i, i] = substitute
    refit = fit(x, variants, np.ones((n, n), dtype=int))
    for name in ("predictions", "slopes"):
        compare(getattr(refit, name)[index, index], getattr(fit_result, name)[0])


def credit(predicted, actual):
    """Uniform independent choices within each maximizing set."""
    best = lambda arr: arr.max(axis=-1, keepdims=True)-arr <= TIE
    p, a = best(predicted), best(actual)
    mass = (p & a).sum(axis=-1)/(p.sum(axis=-1)*a.sum(axis=-1))
    require(np.isfinite(mass).all() and ((mass >= 0) & (mass <= 1)).all())
    return mass, int((p.sum(axis=-1) > 1).sum()), int((a.sum(axis=-1) > 1).sum())


def direct_credit(predicted, actual):
    """Uniform tie breaking by counting the Cartesian product of tied choices."""
    scores, ties, observed = [], 0, 0
    for prediction, target in zip(predicted, actual, strict=True):
        choices = [i for i in range(3) if max(prediction)-prediction[i] <= TIE]
        outcomes = [i for i in range(3) if max(target)-target[i] <= TIE]
        ties += len(choices) > 1
        observed += len(outcomes) > 1
        scores.append(sum(i == j for i in choices for j in outcomes)/(len(choices)*len(outcomes)))
    return scores, ties, observed


def signed(values, keys):
    counts = (int(np.sum(values < -TIE)), int(np.sum(np.abs(values) <= TIE)), int(np.sum(values > TIE)))
    require(sum(counts) == len(values))
    return dict(zip(keys, counts, strict=True))


def point(x, y):
    n = len(x)
    weights = np.ones((1, n), dtype=int)
    fitted = fit(x, y, weights)
    reference = verify_fit(fitted, x, y, weights[0])
    verify_exclusion(x, y, fitted)
    # This cycles pair positions for everyone together. The scoring
    # rule must not depend on the names of the three release positions.
    order = [2, 0, 1]
    rotated = fit(x[:, order], y[:, order], weights)
    compare(rotated.predictions, fitted.predictions[:, :, :, order])
    compare(rotated.scores, fitted.scores)
    compare(rotated.losses, fitted.losses)
    compare(rotated.slopes, fitted.slopes)
    ranks = {}
    for i, method in enumerate(METHODS):
        values, ties, observed = credit(fitted.predictions[0, :, i], y)
        checks, predicted, actual = direct_credit(reference.predictions[:, i], y)
        compare(values, checks)
        require((predicted, actual) == (ties, observed))
        rotated_values, _, _ = credit(rotated.predictions[0, :, i], y[:, order])
        compare(values, rotated_values)
        ranks[method] = dict(credits=math.fsum(values), predictedTies=ties)
    compare(values, np.full(n, 1/3))
    slopes, loss = fitted.slopes[0], fitted.losses[0]
    return dict(metrics=dict(zip(METRICS, fitted.scores[0].tolist(), strict=True)),
                errorsAfterAddingEeg=signed(loss[:, 1]-loss[:, 0], ("lower", "tied", "higher")),
                slopes=dict(mean=float(slopes.mean()), **signed(slopes, ("negative", "tied", "positive"))),
                largestPair=dict(actualTies=observed, outOf=n, **ranks))


def bootstrap_draws(n, draws=BOOT):
    rng = np.random.Generator(np.random.PCG64(BOOT_SEED))
    multiplicities = np.empty((draws, n), dtype=np.int64)
    rejected = 0
    for index in range(draws):
        while True:
            row = np.bincount(rng.integers(0, n, n), minlength=n)
            if np.count_nonzero(row) >= 3:
                break
            rejected += 1
            require(rejected < 100, "Bootstrap rejection limit")
        multiplicities[index] = row
    require(np.all(multiplicities.sum(axis=1) == n))
    return multiplicities, rejected


def bootstrap(x, y, draws):
    values = np.empty((len(draws), 5))
    for start in range(0, len(draws), BATCH):
        weights = draws[start:start+BATCH]
        result = fit(x, y, weights)
        for local in range(min(len(weights), max(0, DIRECT-start))):
            verify_fit(result, x, y, weights[local], local)
        values[start:start+len(weights)] = result.scores[:, :5]
    require(np.isfinite(values).all())
    endpoints = np.quantile(values, [.025, .975], axis=0, method="linear")
    return dict(zip(METRICS[:5], endpoints.T.tolist(), strict=True))


def shuffle(x, y, observed, draws=SHUFFLES):
    n = len(x)
    rng = np.random.Generator(np.random.PCG64(SHUFFLE_SEED))
    gains = np.empty(draws)
    for start in range(0, draws, BATCH):
        batch = min(BATCH, draws-start)
        assignment = np.stack([rng.permutation(n) for _ in range(batch)])
        require(np.all(np.sort(assignment, axis=1) == np.arange(n)))
        permuted = x[assignment]
        weights = np.ones((batch, n), dtype=int)
        fit_result = fit(permuted, y, weights)
        for local in range(min(batch, max(0, DIRECT-start))):
            reassigned = np.stack([x[donor] for donor in assignment[local]])
            verify_fit(fit_result, reassigned, y, weights[local], local)
        gains[start:start+batch] = fit_result.scores[:, METRICS.index("gain")]
    require(np.isfinite(gains).all())
    count = int((gains >= observed-TIE).sum())
    return dict(draws=draws, seed=SHUFFLE_SEED, mean=float(gains.mean()),
                quantiles=np.quantile(gains, [.025, .5, .975], method="linear").tolist(),
                atLeast=count, upperTail=(count+1)/(draws+1))


def screen(primary, reference):
    checks = dict(positiveLowerBound=primary["conditional95"]["gain"][0] > 0,
                  beatsEqual=primary["metrics"]["eegOverEqual"] > 0,
                  permutation=reference["upperTail"] <= .05)
    return dict(**checks, passed=all(checks.values()))


def analyze(primary, pattern):
    require(all(row.shape == (PEOPLE, 3) for row in (*primary, *pattern)))
    draws, rejected = bootstrap_draws(PEOPLE, BOOT)
    first, second = point(*primary), point(*pattern)
    first["conditional95"] = bootstrap(*primary, draws)
    second["conditional95"] = bootstrap(*pattern, draws)
    budget()
    reference = shuffle(*primary, first["metrics"]["gain"], SHUFFLES)
    return dict(primary=first, patternSensitivity=second,
                bootstrap=dict(draws=BOOT, seed=BOOT_SEED, rejected=rejected, unit="person",
                               percentiles=[2.5, 97.5], interpolation="linear"),
                permutation=reference, screen=screen(first, reference))


def controls():
    """Generated triples only. Shared position and orthogonal deviations give zero added slope."""
    k = np.arange(-2., 3.)[:, None]
    profile = np.array([1.2, 1.05, .75])
    x = profile+k*np.array([.05, -.05, 0.])
    y = profile+k*np.array([.025, .025, -.05])
    shared = point(x, y)
    compare(shared["metrics"]["gain"], 0.)
    require(shared["metrics"]["positionOverEqual"] > 0 and shared["slopes"]["tied"] == 5)
    for sign in (-1., 1.):
        exact = point(x, 1+sign*(x-1))
        compare(exact["metrics"]["gain"], 1.)
        compare(exact["slopes"]["mean"], sign)
    mismatched = point(x[[1, 0, 2, 3, 4]], x)
    require(mismatched["metrics"]["gain"] < 1-TIE)
    repeated = np.array([[3, 1, 0, 1, 1]])
    verify_fit(fit(x, y, repeated), x, y, repeated[0])
    tied, p, a = credit(np.array([[1., 1., 1.], [0., 1.5, 1.5]]),
                        np.array([[1.5, 1.5, 0.], [1.5, 1.5, 0.]]))
    compare(tied, [1/3, 1/4])
    require((p, a) == (2, 2))
    for invalid in (lambda: relative([[0., 0., 0.]]),
                    lambda: fit(np.ones_like(x), y, np.ones((1, 5), int)),
                    lambda: check_roster(list(MEMBERS.values())[1:]),
                    lambda: check_roster(list(MEMBERS.values())+["extra"]),
                    lambda: check_layout([], [], [])):
        try:
            invalid()
        except Stop:
            continue
        raise Stop("Negative control failed")
    return dict(sharedPositions=True, positiveAndNegativeCoupling=True, mismatchDetected=True,
                excludeAllCopies=True, tiedMaxima=True, rejectedInvalidInputs=5)


def run(root):
    engine = runtime()
    locked = pins()
    old, separate = readers()
    generated = controls()
    budget()
    data = read(root, old, separate)
    primary, pattern, means = prepare(data)
    del data
    gc.collect()
    budget()
    outcomes = analyze(primary, pattern)
    with separate.archive(root/NAME, FILE) as archive:
        check_roster(archive.namelist())
    require(root.resolve(strict=True) == root and old.private(root) == root)
    require(pins() == locked and runtime() == engine, "Verification inputs changed")
    budget()
    return dict(schema=SCHEMA, protocol=PROTOCOL, planSha256=PLAN_SHA, methodSha256=locked,
                files={NAME: FILE}, doi="10.5281/zenodo.3905103", publicationDoi="10.1016/j.neuroimage.2021.117864",
                license="CC BY 4.0", attribution="Wirsich et al., Zenodo v1, CC BY 4.0. New analysis of "
                "relative distances among paired resting EEG and fMRI connectivity estimates.",
                runtime=engine, acquisition=SITE, atlas="desikan",
                coverage=dict(people=26, sessions=75, priorPairs=72, twoSessionPeopleExcluded=3, triplets=PEOPLE,
                              pairedSessions=69, dependentPairs=69, peoplePerTrainingFold=22,
                              regions=68, edges=EDGES, eegBands=list(BANDS)),
                method=dict(primary="Relative mean squared distances", sensitivity="Relative correlation distances",
                            comparisons="Position only, position plus EEG and equal distance",
                            gain="One minus mean position plus EEG MSE divided by mean position-only MSE",
                            tieTolerance=TIE, minimumDenominator=MINIMUM, normalization="Within person and modality",
                            ranking="Independent uniform tie breaking among maximal pairs",
                            permutation="Reassign whole EEG triples across people with positions fixed",
                            permutationPercentiles=[2.5, 50., 97.5]),
                checks=dict(generated=generated, pairedReaderAgreement=True, priorWithinMse=means,
                            heldTargetsAltered=PEOPLE, commonOrderInvariance=True,
                            explicitBootstrapDrawsPerAnalysis=DIRECT, explicitPermutations=DIRECT),
                **outcomes,
                limits="Exploratory reuse at one acquisition group. Simultaneous EEG includes all three sessions. "
                "Array position cannot establish chronology. Motion, preprocessing, duration or shared quality "
                "can affect both modalities. No new cohort, prospective forecast, quality decision or clinical use.")


def encode(report):
    raw = (json.dumps(report, ensure_ascii=False, allow_nan=False, sort_keys=True, indent=2)+"\n").encode("utf8")
    require(len(raw) <= 16*1024, "Aggregate size limit")
    return raw


def main():
    require(len(sys.argv) == 2, "Supply a single private directory")
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    limit = min([180]+[v for v in resource.getrlimit(resource.RLIMIT_CPU) if v != resource.RLIM_INFINITY])
    resource.setrlimit(resource.RLIMIT_CPU, (limit, limit))
    blocked = []

    def offline(event, args):
        if event in ("socket.connect", "socket.bind", "socket.getaddrinfo", "socket.sendto",
                     "os.system", "os.exec", "os.fork", "subprocess.Popen", "os.posix_spawn"):
            blocked.append(True)
            raise Stop("Unexpected external operation")

    sys.addaudithook(offline)
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        payload = encode(run(Path(sys.argv[1])))
    require(not blocked, "Unexpected external operation")
    budget()
    sys.stdout.buffer.write(payload)


if __name__ == "__main__":
    try:
        main()
    except Stop as error:
        sys.exit("No release. "+str(error))
    except Exception:
        sys.exit("No release. Check the frozen source, environment and numerical checks.")
