"""Offline Dallas interval-matching audit. Only issue-time histories reach the fitted rates."""
import argparse
from hashlib import sha256
import json
from math import fsum
import os
from pathlib import Path
import resource
import sys
import time

if __name__ == "__main__":
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
PLAN = "13519405ff80e05cd3b70abe6edf6e62ed9c7f71"
PLAN_SHA = "9f3aa74b7cbf98e5b865cafdb4b5fc71b458242dc76c132690516bf4a1584050"
ORIGINAL = "e82970d0bd0c74d61c24e15516099133ed556fa44609c159e953d913a1e4aff5"
SENSITIVITY = "f7f38ee747f43f19625bdaf347e848f2eaf8bd46c7c4d276db4afb6dc9efc016"
SCHEMA = "cerebro.dallas-timing.v1"
FILES = ("scripts/dallas_timing.py", "tests/test_dallas_timing.py")
ENDPOINTS = ("C", "H")
MAXIMA = (12., 1000.)
ARMS = ("issued", "own", "mismatched")
CONTRASTS = ("ownMinusMismatched", "mismatchedMinusIssued", "ownMinusIssued")
NOMINAL = 4.5
DRAWS = 5000
SEED = 4856004
CHECK_REFITS = 10
LIMIT_KIB = 160*1024


class Blocked(ValueError):
    """Fixed aggregate stop reasons only."""


def require(ok, reason):
    if not ok:
        raise Blocked(reason)


def close(a, b, tolerance=1e-9):
    a, b = np.asarray(a), np.asarray(b)
    require(a.shape == b.shape and np.all(np.abs(a-b) <= tolerance), "numericalAgreement")


def method_lock():
    files = {name: sha256((ROOT/name).read_bytes()).hexdigest() for name in FILES}
    return sha256(json.dumps(files, sort_keys=True, separators=(",", ":")).encode()).hexdigest(), files


def pinned(path, digest):
    raw = (ROOT/path).read_bytes()
    require(sha256(raw).hexdigest() == digest, "pin")
    return raw


def engine(approved):
    require(method_lock()[0] == approved, "codeLock")
    pinned("docs/DALLAS-TIMING-PLAN.md", PLAN_SHA)
    first = json.loads(pinned("docs/DALLAS-FORECAST-RESULTS.json", ORIGINAL))
    second = json.loads(pinned("docs/DALLAS-COMPLETE-CASE-RESULTS.json", SENSITIVITY))
    require(second["baseline"]["sha256"] == ORIGINAL, "baseline")
    for name, expected in second["codeSha256"].items():
        pinned(name, expected)
    import dallas_complete_case as common
    require(Path(common.__file__).resolve() == ROOT/"scripts/dallas_complete_case.py", "engine")
    original = common.engine()
    require(original.HORIZON == NOMINAL and original.MAXIMA == MAXIMA and original.MODALITIES == ENDPOINTS
            and original.GAPS == ("CogW2toW3", "MRIW2toW3") and first["codeSha256"] == common.READERS
            and second["source"]["originalLinkedForecasts"] == "blocked" and second["common"] == 67
            and second["source"]["verifiedObjects"] == 9, "baseline")
    return common, original, first, second


def replay(common, cache):
    # common.run starts by reproducing the full first report byte for byte.
    raw = common.render(common.run(cache)).encode("utf-8")
    require(sha256(raw).hexdigest() == SENSITIVITY, "priorReplay")


def annual(train, test, y):
    """Rule 5 before applying any horizon. The last axis of train is the frozen history."""
    own, other = (2, 4) if y == 0 else (4, 2)
    start = train[..., [0, own, other]]
    center = start.mean(axis=1, keepdims=True)
    sd = np.where(np.ptp(start, axis=1, keepdims=True) == 0, 1., start.std(axis=1, keepdims=True))
    x = (start-center)/sd
    response = (train[..., own+1]-train[..., own])/train[..., 6+y]
    intercept = response.mean(axis=1, keepdims=True)
    xt = x.swapaxes(1, 2)
    coefficients = np.linalg.solve(xt@x+10*np.eye(3), xt@(response-intercept)[..., None])
    at_issue = test[:, [1, own+1, other+1]][None, :, :]
    return intercept+(((at_issue-center)/sd)@coefficients)[..., 0]


def augmented(train, test, y):
    """Independent per-fit solver using an explicit unpenalized intercept."""
    col = 2+2*y
    baseline = (0, col, 6-col)
    x1 = np.column_stack([train[:, j] for j in baseline])
    x2 = np.column_stack([test[:, j+1] for j in baseline])
    center, scale = np.mean(x1, axis=0), np.std(x1, axis=0)
    scale[x1.min(axis=0) == x1.max(axis=0)] = 1.
    original = np.column_stack([np.ones(len(train)), (x1-center)/scale])
    penalty = np.column_stack([np.zeros(3), np.sqrt(10.)*np.eye(3)])
    values = [(v[col+1]-v[col])/v[6+y] for v in train]
    fit = np.linalg.lstsq(np.vstack([original, penalty]), np.r_[values, np.zeros(3)], rcond=None)[0]
    return fit[0]+((x2-center)/scale)@fit[1:]


def issue(f, train, evaluation, checks):
    """Fix every evaluation rate before inspecting outcomes or later timing."""
    require(train.ndim == 3 and train.shape[2] == 8 and evaluation.ndim == 2 and evaluation.shape[1] == 8
            and 0 <= checks <= len(train) and np.isfinite(train).all() and np.isfinite(evaluation).all()
            and np.all(train[..., 6:] > 0) and np.all(evaluation[:, 6:] > 0), "history")
    issued = np.stack([annual(train, evaluation, y) for y in range(2)], axis=-1)
    require(np.isfinite(issued).all(), "rates")
    full = np.broadcast_to(evaluation, (len(train), *evaluation.shape))
    for y in range(2):
        rates = issued[..., y]
        old = f.forecast(train, full, y)
        close(old[..., 0], full[..., 3+2*y])
        close(np.clip(full[..., 3+2*y]+NOMINAL*rates, 0., MAXIMA[y]), old[..., 4])
        for i in range(checks):
            close(rates[i], augmented(train[i], evaluation, y))
            require(f.verify_point(train[i], evaluation, y, old[i]) < 1e-9, "nominalForecast")
    return issued


def prepare(f, files, prior):
    """Fresh pass after isolated prior replays. Future fields cannot enter issue()."""
    t, s = f.tables, f.source
    groups, roster = t.roster(files[s.ROSTER])
    universe = set(roster)
    require(len(roster) == 464 and tuple(map(len, groups)) == (278, 186)
            and groups == t.split(universe) and set(groups[0]).isdisjoint(groups[1]), "split")
    early = {i: {field: row[field] for field in t.ROSTER_FIELDS[1:5]} for i, row in roster.items()}
    del roster
    rows = {}

    def read(waves):
        for name in (s.AMENDED, s.IMAGING):
            projected, inventory = t.project(files[name], universe, name == s.AMENDED, waves)
            require(not rows.keys() & projected.keys() and all(set(v) == universe for v in projected.values())
                    and all(prior["inventory"][k] == v for k, v in inventory.items()), "linkage")
            rows.update(projected)

    read((1, 2))
    first, second = (f.read_wave(universe, rows, w) for w in (1, 2))
    development, train, flow_d = f.history(groups[0], early, first, second)
    evaluation, test, flow_e = f.history(groups[1], early, first, second)
    require(train.shape == (154, 8) and test.shape == (108, 8)
            and len(set(development)) == 154 and len(set(evaluation)) == 108
            and set(development).isdisjoint(evaluation)
            and prior["allocation"] == {"roster": 464, "development": flow_d, "evaluation": flow_e}, "eligibility")
    frozen = issue(f, train[None, ...], test, 1)
    read((3,))
    third = f.read_wave(evaluation, rows, 3)
    require(f.available(evaluation, 3, rows, third) == prior["coverage"]["evaluationEligibleW3"], "attendance")
    targets = np.array([[third[i][y][1] for y in range(2)] for i in evaluation], dtype=np.float64)
    valid = np.isfinite(targets)
    require(not np.isinf(targets).any() and valid.sum(axis=0).tolist() == [74, 69]
            and valid.all(axis=1).sum() == 67, "coverage")
    assignments, late = t.roster(files[s.ROSTER])
    require(groups == assignments, "split")
    gaps = np.full_like(targets, np.nan)
    for y, name in enumerate(ENDPOINTS):
        good = valid[:, y]
        for i in np.flatnonzero(good):
            gap = f.number(late[evaluation[i]][f.GAPS[y]])
            require(gap is not None and np.isfinite(gap) and gap > 0, "duration")
            gaps[i, y] = gap
        old = prior["outcomes"][name]
        require(old["issued"] == len(evaluation) and old["observedWithInterval"] == old["observed"] == good.sum()
                and old["missing"] == (~good).sum(), "coverage")
        close(np.median(gaps[good, y]), old["medianYears"], 1e-8)
    return train, test, frozen, targets, gaps


def weights(multiplicity):
    """Zero the entire self block of each resampled person, including repeated copies."""
    w = np.asarray(multiplicity)
    require(w.ndim == 2 and w.dtype.kind in "iu" and (w >= 0).all() and (w <= 108).all()
            and (w.sum(axis=1) <= 108).all(), "multiplicity")
    w = w.astype(np.int64, copy=False)
    pairs = w[:, :, None]*w[:, None, :]
    diagonal = np.arange(w.shape[1])
    pairs[:, diagonal, diagonal] = 0
    margins = w*(w.sum(axis=1, keepdims=True)-w)
    require(np.all(margins.sum(axis=1) > 0), "noDonors")
    require(not np.diagonal(pairs, axis1=1, axis2=2).any() and np.array_equal(pairs.sum(axis=1), margins)
            and np.array_equal(pairs.sum(axis=2), margins), "pairMargins")
    return pairs, margins


def evaluate(current, rates, target, gaps, maximum, pairs, margin):
    """Columns are N, A, M, A−M, M−N, A−N. Every arm uses the same pair weights."""
    def loss(times):
        candidate = current[None, :, None]+rates[..., None]*times
        require(np.isfinite(candidate).all(), "prediction")
        np.clip(candidate, 0., maximum, out=candidate)
        candidate -= target[None, :, None]
        np.abs(candidate, out=candidate)
        candidate -= np.abs(current-target)[None, :, None]
        return candidate

    nominal = loss(NOMINAL)[..., 0]
    matrix = loss(gaps[None, None, :])
    own = np.diagonal(matrix, axis1=1, axis2=2)
    total = margin.sum(axis=1)
    n = np.sum(margin*nominal, axis=1)/total
    a = np.sum(margin*own, axis=1)/total
    m = np.einsum("bij,bij->b", matrix, pairs)/total
    direct = np.sum(margin*(own-nominal), axis=1)/total
    close(direct, (a-m)+(m-n))
    result = np.stack([n, a, m, a-m, m-n, direct], axis=1)
    require(np.isfinite(result).all(), "contrast")
    return result


def explicit(current, rates, target, gaps, maximum, weights):
    """Independent ordered-pair calculation without a matrix or a row-margin shortcut."""
    terms = []
    for i, wi in enumerate(weights.tolist()):
        for j, wj in enumerate(weights.tolist()):
            if i == j or not wi*wj:
                continue
            def diff(horizon):
                x = float(current[i])
                prediction = max(0., min(maximum, x+float(rates[i])*float(horizon)))
                return abs(prediction-target[i])-abs(x-target[i])
            terms.append((wi*wj, diff(4.5), diff(gaps[i]), diff(gaps[j])))
    size = sum(row[0] for row in terms)
    require(size > 0, "noDonors")
    n, a, m = (fsum(row[0]*row[k] for row in terms)/size for k in (1, 2, 3))
    return np.array([n, a, m, a-m, m-n, a-n])


def score(test, frozen, targets, gaps, multiplicity, checks):
    require(targets.shape == gaps.shape == (len(test), 2) and not np.isinf(targets).any()
            and not np.isinf(gaps).any() and np.array_equal(np.isfinite(targets), np.isfinite(gaps))
            and np.all(gaps[np.isfinite(gaps)] > 0), "timingMask")
    require(frozen.shape == (len(multiplicity), len(test), 2) and multiplicity.shape[1] == len(test)
            and 0 <= checks <= len(frozen) and np.isfinite(frozen).all(), "dimensions")
    output = []
    for y, maximum in enumerate(MAXIMA):
        usable = np.isfinite(targets[:, y])
        current = test[usable, 3+2*y]
        truth = targets[usable, y]
        elapsed = gaps[usable, y]
        rates = frozen[:, usable, y]
        contributions = multiplicity[:, usable]
        pair, margin = weights(contributions)
        observed = evaluate(current, rates, truth, elapsed, maximum, pair, margin)
        stable = evaluate(current, np.zeros_like(rates), truth, elapsed, maximum, pair, margin)
        close(stable, np.zeros_like(stable))
        fixed = evaluate(current, rates, truth, np.full_like(elapsed, NOMINAL), maximum, pair, margin)
        close(fixed[:, 3:], np.zeros_like(fixed[:, 3:]))
        for k in range(checks):
            close(observed[k], explicit(current, rates[k], truth, elapsed, maximum, contributions[k]))
        output.append(observed)
    return np.stack(output, axis=1)


def intervals(f, train, evaluation, targets, gaps, draws=DRAWS, batch=12):
    require(draws >= CHECK_REFITS and batch > 0, "draws")
    rng = np.random.Generator(np.random.PCG64(SEED))
    results = np.empty((draws, 2, 3))
    for start in range(0, draws, batch):
        n = min(batch, draws-start)
        d = np.empty((n, len(train)), dtype=np.int64)
        w = np.empty((n, len(evaluation)), dtype=np.int64)
        for k in range(n):
            d[k] = rng.integers(len(train), size=len(train), dtype=np.int64)
            indices = rng.integers(len(evaluation), size=len(evaluation), dtype=np.int64)
            w[k] = np.bincount(indices, minlength=len(evaluation))
        checks = max(0, min(n, CHECK_REFITS-start))
        rates = issue(f, train[d], evaluation, checks)
        results[start:start+n] = score(evaluation, rates, targets, gaps, w, checks)[..., 3:]
    ci = np.quantile(results, [.025, .975], axis=0, method="linear")
    ordered = np.sort(results, axis=0)
    for i, q in enumerate((.025, .975)):
        j, frac = divmod(q*(draws-1), 1)
        close(ci[i], ordered[int(j)]*(1-frac)+ordered[int(j)+1]*frac)
    return np.moveaxis(ci, 0, -1)


def rounded(value):
    require(np.isfinite(value), "nonfinite")
    return round(float(value), 6) or 0.


def public_results(point, ci, prior, complete):
    require(point.shape == (2, 6) and ci.shape == (2, 3, 2) and np.isfinite(ci).all()
            and (ci[:, :, 0] <= ci[:, :, 1]).all(), "summary")
    results = {}
    for y, key in enumerate(ENDPOINTS):
        old = prior["outcomes"][key]
        previous = complete["outcomes"][key]
        n = old["observed"]
        require(n == previous["observed"] == (74, 69)[y] and old["missing"] == previous["missing"] == 108-n
                and n*(n-1) == (5402, 4692)[y], "coverage")
        close(point[y, 0], old["rules"]["bothMeasures"]["mae"]-old["rules"]["persistence"]["mae"], 1e-8)
        close(point[y, 0], previous["publishedDifference"], 1e-8)
        close(point[y, 3:], [point[y, 1]-point[y, 2], point[y, 2]-point[y, 0], point[y, 1]-point[y, 0]])
        results[key] = {"unit": previous["unit"], "observed": n, "missing": 108-n,
                        "observedWithInterval": n, "publishedMedianYears": old["medianYears"],
                        "orderedAssignments": n*(n-1),
                        "lossMinusPersistence": {name: rounded(point[y, i]) for i, name in enumerate(ARMS)},
                        "contrasts": {name: {"difference": rounded(point[y, 3+i]),
                                             "ci95": list(map(rounded, ci[y, i]))}
                                      for i, name in enumerate(CONTRASTS)}}
    return results


def run(cache, approved):
    common, f, prior, complete = engine(approved)
    replay(common, cache)
    files = common.source_bytes(f, cache, prior)
    train, test, frozen, targets, gaps = prepare(f, files, prior)
    del files
    with np.errstate(invalid="raise", divide="raise", over="raise"):
        point = score(test, frozen, targets, gaps, np.ones((1, len(test)), dtype=np.int64), 1)[0]
        limits = intervals(f, train, test, targets, gaps)
    outcomes = public_results(point, limits, prior, complete)
    common.source_bytes(f, cache, prior)
    engine(approved)
    lock, code = method_lock()
    require(lock == approved, "codeLock")
    return {"schema": SCHEMA, "status": "measured", "protocol": {"revision": PLAN, "sha256": PLAN_SHA},
            "originalReportSha256": ORIGINAL, "commonReportSha256": SENSITIVITY, "codeLock": lock,
            "codeSha256": code, "software": prior["software"], "source": complete["source"],
            "design": {"development": 154, "issued": 108, "bothObserved": 67, "nominalYears": NOMINAL,
                       "rule": "bothMeasures", "reference": "persistence", "penalty": 10,
                       "primary": "H.ownMinusMismatched", "descriptive": "C",
                       "bootstrap": {"seed": SEED, "draws": DRAWS, "rng": "PCG64", "refit": True,
                                     "pairedAcrossEndpoints": True, "unit": "participant",
                                     "distinctPeopleOnly": True, "percentiles": [2.5, 97.5],
                                     "interpolation": "linear"}},
            "checks": {"byteExactEarlierReports": 2, "originalForecasts": True, "equalPairMargins": True,
                       "noSelfAssignments": True, "persistenceInvariant": True, "constantIntervalControl": True,
                       "independentPointCheck": True, "independentRefitsAndPairSums": CHECK_REFITS},
            "outcomes": outcomes,
            "interpretation": "Negative own minus mismatched means lower apparent error using the recipient's "
                              "realized interval. Only the nominal horizon was available at issue.",
            "limits": "Retrospective timing sensitivity in the same Dallas evaluation cohort. Observed outcomes "
                      "only. Irregular visits, selective return, scanner changes, repeated testing and unknown "
                      "curation timing limit interpretation. No causal, clinical or external validation claim."}


def render(record):
    return json.dumps(record, sort_keys=True, indent=2, allow_nan=False)+"\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest="command")
    commands.add_parser("lock", help="Compute only the public code digest.")
    audit = commands.add_parser("audit", help="Approved private cache after protocol and code publication.")
    audit.add_argument("cache", type=Path)
    audit.add_argument("--code-sha256", required=True)
    args = parser.parse_args()
    if args.command == "lock":
        print(method_lock()[0])
        return 0
    start = time.monotonic()
    blocked = {"schema": SCHEMA, "status": "blocked"}
    try:
        require(sys.platform.startswith("linux") and len(os.sched_getaffinity(0)) == 1, "singleCPU")
        receipt = render(run(args.cache, args.code_sha256))
        require(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss <= LIMIT_KIB, "memory")
    except Blocked as failure:
        blocked["reason"] = str(failure)
    except Exception:
        blocked["reason"] = "sourceOrRuntime"
    print(json.dumps({"peakKiB": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss, "limitKiB": LIMIT_KIB,
                      "elapsedSeconds": round(time.monotonic()-start, 3)}, sort_keys=True), file=sys.stderr)
    if "reason" in blocked:
        sys.stdout.write(render(blocked))
        return 1
    sys.stdout.write(receipt)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
