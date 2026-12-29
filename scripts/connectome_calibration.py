"""Prespecified held-center EEG calibration. Two independent runs are required.

The locked operator only reads the full Desikan archive. It never extracts
members or emits a row, panel assignment, map, fitted model or private path.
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
PLAN = ROOT / "docs/CONNECTOME-CALIBRATION-PLAN.md"
PLAN_SHA = "f46892b98dca2583c6ff651d72a234639d9e79a2735f5ef3066c5fa1ab245108"
PROTOCOL = "728ee5c8a813edf84e4f69ce65d6422cc38a67c8"
PRIOR = "web/lib/connectome-evidence.mjs"
PRIOR_REVISION = "941a3f11f60602d56320b1d80a5e1f2e581047fc"
MODULES = ("connectome_contrasts", "contrast_statistics", "connectome_study", "connectome_sessions",
           "connectome_fetch", "physionet_fetch", "graz_fetch")
METHODS = ("scripts/connectome_calibration.py", "tests/test_connectome_calibration.py")
THREADS = ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
NAME = "eeg-fmri_connectomes_desikan.zip"
FILE = dict(bytes=33_881_215, md5="def75312aec82a0520b255889235d413",
            sha256="b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346")
SITES = {"64Ch1_5T": 16, "64Ch3T": 26, "64Ch7T": 9, "256Ch3T": 21}
SCANS = {"64Ch1_5T": 16, "64Ch3T": 75, "64Ch7T": 9, "256Ch3T": 21}
MEMBERS = {s: f"eeg-fmri_connectomes_desikan_scrubbed_{s}.mat" for s in SITES}
BANDS = ("delta", "theta", "alpha", "beta", "gamma")
EDGES, K, MINIMUM, CRITICAL = 2278, 4, 1e-14, 1.959963984540054

if __name__ == "__main__":
    os.umask(0o077)
    for name in THREADS:
        os.environ[name] = "1"

import numpy as np
import scipy


class Stop(ValueError):
    """A failed or incomplete verification withholds the entire result."""


def require(ok, message="Numerical check failed"):
    if not ok:
        raise Stop(message)


def agree(actual, reference, *, prior=False):
    a, b = np.asarray(actual), np.asarray(reference)
    tolerance = 1e-12 if prior else 1e-10*(1+np.abs(b))
    require(a.shape == b.shape and np.isfinite(a).all() and np.isfinite(b).all() and
            np.all(np.abs(a-b) <= tolerance), "Prior mismatch" if prior else "Independent check failed")


def budget():
    u = resource.getrusage(resource.RUSAGE_SELF)
    require(u.ru_maxrss < 180*1024 and u.ru_utime+u.ru_stime <= 180, "Resource limit")


def runtime():
    require(sys.platform == "linux" and platform.python_implementation() == "CPython" and
            sys.flags.isolated and sys.dont_write_bytecode and all(os.environ[key] == "1" for key in THREADS)
            and (sys.version_info[:3], np.__version__, scipy.__version__) == ((3, 12, 16), "2.3.5", "1.17.0"),
            "Incorrect runtime")
    return dict(python="3.12.16", numpy=np.__version__, scipy=scipy.__version__, numericalThreads=1)


def digest(path):
    require(path.resolve(strict=True) == path and path.is_file() and path.stat().st_size < 400000,
            "Unsafe method path")
    return sha256(path.read_bytes()).hexdigest()


def pins():
    require(digest(PLAN) == PLAN_SHA, "Protocol changed")
    rows = re.findall(r"^\| \x60([\w./-]+)\x60 \| \x60([a-f0-9]{64})\x60 \|$",
                      PLAN.read_text(encoding="utf8"), re.M)
    expected = {"scripts/"+m+".py" for m in MODULES} | {
        PRIOR, "docs/CONNECTOME-PROTOCOL.md", "scripts/connectome.lock.json"}
    require(len(rows) == len(expected) and {name for name, _ in rows} == expected, "Unexpected dependencies")
    for name, value in rows:
        require(digest(ROOT/name) == value, "Dependency changed")
    return dict(rows)


def method():
    code = {name: digest(ROOT/name) for name in METHODS}
    lock = sha256(json.dumps(code, sort_keys=True, separators=(",", ":")).encode("ascii")).hexdigest()
    return code, lock


def readers():
    pins()
    sys.path.insert(0, str(HERE.parent))
    import connectome_contrasts as reader
    import connectome_study as model
    require(all(Path(sys.modules[m].__file__).resolve() == HERE.with_name(m+".py") for m in MODULES) and
            reader.manifest()[NAME] == FILE and tuple(model.BANDS) == BANDS and
            tuple(model.SITES.items()) == tuple(SITES.items()) and reader.ATLASES["desikan"] == 68 and
            reader.REPEAT == "64Ch3T", "Reader mismatch")
    return reader, model


def prior_report():
    text = (ROOT/PRIOR).read_text(encoding="utf8")
    # Parse the single data literal only. Never execute the JavaScript.
    report = json.loads(text.split("export const evidence = ", 1)[1].strip().removesuffix(";"))
    study = report["studies"]["desikan-full"]
    require(report["schema"] == "cerbro-connectome-v1" and report["protocol"] == PRIOR_REVISION and
            tuple(report["sites"].items()) == tuple(SITES.items()) and report["participants"] == 72 and
            tuple(report["bands"]) == BANDS and study["edges"] == EDGES and study["sessions"] == 121,
            "Prior structure mismatch")
    result = study["measures"]["cohi"]["forward"]
    require(len(result["sites"]) == 4, "Prior groups changed")
    return result


def roster(names):
    require(sorted(names) == sorted(MEMBERS.values()), "Unexpected archive members")


def location(root, reader):
    require(root.is_absolute() and root.resolve(strict=True) == root and reader.private(root) == root and
            root.stat().st_uid == os.geteuid(), "Private storage required")
    path = root / NAME
    require(path.is_file() and not path.is_symlink(), "Unsafe input")
    return path


def vector(value, edges):
    require(isinstance(value, np.ndarray) and value.shape == (edges,) and value.dtype.kind == "f" and
            np.isfinite(value).all() and np.ptp(value) > 0, "Invalid measurement")
    return np.asarray(value, dtype=np.float64)


def unique(row, seen):
    key = sha256((row+0.).tobytes()).digest()
    require(key not in seen, "Duplicate measurement")
    seen.add(key)


def paired(records, site, keys, counts, alternate, seen, edges=EDGES):
    """Check every private session against the separate alpha and fMRI reader."""
    n = SITES[site]
    expected = {2: 3, 3: 23} if site == "64Ch3T" else {1: n}
    require(len(records) == len(keys) == len(counts) == n and Counter(counts) == expected and
            alternate.shape == (SCANS[site], 2, edges), "Session structure mismatch")
    x, y = np.empty((n, 5*edges)), np.empty((n, edges))
    names, pos = set(), 0
    for i, record in enumerate(records):
        person = record["name"]
        require(record["atlas"] == "desikan" and isinstance(person, str) and person.strip() and
                person.strip() not in names, "Person or atlas mismatch")
        names.add(person.strip())
        raw = record["sess"]
        blocks = [raw] if isinstance(raw, dict) else raw
        require(len(blocks) == counts[i], "Session count mismatch")
        labels, eeg, fmri = [], [], []
        for session in blocks:
            label = session["sess_name"]
            if len(blocks) == 1 and isinstance(label, np.ndarray) and label.size == 0:
                labels.append(None)
            else:
                require(isinstance(label, str) and label.strip() and label.strip() not in labels,
                        "Session label mismatch")
                labels.append(label.strip())
            f = vector(session["fMRI"], edges)
            methods = session["EEG"]
            require(sorted(m["name"] for m in methods) == ["cohi", "hilb_Ortho", "hilb_noOrtho"],
                    "Method mismatch")
            bands = next(m["bands"] for m in methods if m["name"] == "cohi")
            require(tuple(b["name"] for b in bands) == BANDS, "Band mismatch")
            e = np.concatenate([vector(b["conn"], edges) for b in bands])
            require(np.array_equal(alternate[pos, 0], e[2*edges:3*edges]) and
                    np.array_equal(alternate[pos, 1], f), "Reader disagreement")
            unique(e, seen[0])
            unique(f, seen[1])
            eeg.append(e)
            fmri.append(f)
            pos += 1
        require(keys[i] == (site, person, tuple(labels)), "Session order mismatch")
        x[i], y[i] = np.mean(eeg, axis=0), np.mean(fmri, axis=0)
    require(pos == SCANS[site] and np.isfinite(x).all() and np.isfinite(y).all(), "Invalid coverage")
    return x, y


class Cohort(NamedTuple):
    groups: np.ndarray
    eeg: np.ndarray
    fmri: np.ndarray


def read(root, reader):
    path = location(root, reader)
    x, y = np.empty((72, 5*EDGES)), np.empty((72, EDGES))
    groups = np.empty(72, dtype=np.int64)
    seen, old, start = (set(), set()), set(), 0
    with reader.archive(path, FILE) as archive:
        roster(archive.namelist())
        for index, site in enumerate(SITES):
            with archive.open(MEMBERS[site]) as stream:
                records = reader.loadmat(stream, simplify_cells=True, variable_names=["subj"])["subj"]
            alternate = np.empty((SCANS[site], 2, EDGES))
            keys, counts = reader.read_center(records, site, "desikan", alternate, old)
            end = start+SITES[site]
            x[start:end], y[start:end] = paired(records, site, keys, counts, alternate, seen, EDGES)
            groups[start:end] = index
            del records, alternate, keys, counts
            gc.collect()
            budget()
            start = end
    require(start == 72 and len(seen[0]) == len(seen[1]) == len(old) == 121, "Incomplete sample")
    return Cohort(groups, x, y)


class Fold(NamedTuple):
    mean: np.ndarray
    predictions: np.ndarray
    targets: np.ndarray


def independent_fit(x, y, held):
    """Solve for the centered output coefficients, separate from the published weights."""
    center = x.mean(axis=0)
    z = x-center
    std = np.sqrt(np.mean(z*z, axis=0))
    std[std < 1e-10] = 1.
    z /= std
    t = (held-center)/std
    mean = np.mean(y, axis=0)
    kernel = (z@z.T)/x.shape[1]
    kernel.flat[::len(kernel)+1] += 1.
    coefficients = np.linalg.solve(kernel, y-mean)
    return mean+(t@z.T/x.shape[1])@coefficients


def fold(cohort, h, model):
    labels, x, y = cohort
    mask = labels == h
    require(labels.ndim == 1 and labels.dtype.kind in "iu" and x.ndim == y.ndim == 2 and
            len(labels) == len(x) == len(y) and min(x.shape[1], y.shape[1]) > 0 and
            x.dtype == y.dtype == np.float64 and np.isfinite(x).all() and np.isfinite(y).all() and
            mask.sum() >= K+2 and (~mask).sum() >= 2, "Invalid fold")
    train, target, held = x[~mask], y[~mask], x[mask]
    mean = target.mean(axis=0)
    predicted = model.weights(train, held) @ target
    agree(predicted, independent_fit(train, target, held))
    return Fold(mean, predicted, y[mask])


def folds(cohort, model):
    require(np.array_equal(np.unique(cohort.groups), np.arange(4)), "Missing center")
    return [fold(cohort, h, model) for h in range(4)]


def check_leakage(cohort, original, model):
    for h, selected in enumerate(original):
        targets = cohort.fmri.copy()
        targets[cohort.groups == h] += np.arange(targets.shape[1], dtype=float)+1.
        changed = fold(cohort._replace(fmri=targets), h, model)
        agree(changed.mean, selected.mean)
        agree(changed.predictions, selected.predictions)
        require(not np.array_equal(changed.targets, selected.targets), "Held-target control failed")


def baseline(part):
    m, p, y = part
    require(p.ndim == 2 and y.shape == p.shape and m.shape == (p.shape[1],) and len(p) >= K+2 and
            p.shape[1] > 0 and np.isfinite(m).all() and np.isfinite(p).all() and np.isfinite(y).all(),
            "Invalid panel support")
    # Directly evaluate every ordered wrong pairing without a people-by-people-by-edges tensor.
    wrong = math.fsum(float(np.mean((p[np.arange(len(p)) != i]-target)**2))
                      for i, target in enumerate(y))/len(p)
    return dict(trainingMean=float(np.mean((y-m)**2)), original=float(np.mean((p-y)**2)),
                originalMismatch=wrong)


def verify_prior(parts, published):
    actual = [baseline(row) for row in parts]
    require(len(actual) == len(published["sites"]) == 4, "Incomplete prior")
    pooled = {key: np.mean([r[key] for r in actual]) for key in actual[0]}
    for computed, expected in zip([*actual, pooled], [*published["sites"], published["overall"]], strict=True):
        for new, old in (("trainingMean", "baseline"), ("original", "mse"), ("originalMismatch", "wrong")):
            agree(computed[new], expected[old], prior=True)


def nonnegative(x):
    require(math.isfinite(x) and x >= -1e-12, "Negative or nonfinite loss")
    return float(max(0., x))


def components(part):
    m, p, y = part
    old = baseline(part)
    n = len(p)
    a = n/(n-1)
    d, r = p-m, y-m
    shift = d.mean(axis=0)
    q = d-shift
    spread = float(np.mean(q*q))
    covariance = float(np.mean(q*r))
    common = float(np.mean(shift**2-2*shift*r.mean(axis=0)))
    within = spread-2*covariance
    base = old["trainingMean"]
    agree(old["original"], base+common+within)
    agree(old["originalMismatch"], base+common+spread+2*covariance/(n-1))
    energy = a*(1+1/K)*spread
    sampling = nonnegative(energy-a*a*spread)
    calibrated = nonnegative(base+energy-2*a*covariance)
    mismatch = nonnegative(base+energy)
    agree(mismatch-calibrated, old["originalMismatch"]-old["original"])
    agree(calibrated-old["original"], -common+energy-spread-2*covariance/(n-1))
    agree(calibrated, float(np.mean((m+a*q-y)**2))+sampling)
    return dict(**old, calibrated=calibrated, calibratedMismatch=mismatch,
                commonCost=common, withinCost=within, spread=spread, covariance=covariance,
                correctionEnergy=energy, panelVariance=sampling)


def panel_reference(p, mask):
    """Finite-population reference, conditional on the omitted members."""
    pool = p[mask]
    size = len(pool)
    require(size >= K and size > 1, "Insufficient reference pool")
    mean = np.mean(pool, axis=0)
    variance = float(np.sum(np.mean((pool-mean)**2, axis=1))/(size-1))
    return mean, (1-K/size)*variance/K


def independent_panels(part, row):
    """Enumerate target and substituted donor. Integrate remaining panel choices exactly."""
    m, p, y = part
    ids = np.arange(len(p))
    matched, wrong, cost = [], [], []
    for i, target in enumerate(y):
        _, variance = panel_reference(p, ids != i)
        cost.append(variance)
        for j in ids[ids != i]:
            mean, variance = panel_reference(p, (ids != i) & (ids != j))
            matched.append(float(np.mean((m+p[i]-mean-target)**2))+variance)
            wrong.append(float(np.mean((m+p[j]-mean-target)**2))+variance)
    agree([np.mean(v) for v in (matched, wrong, cost)],
          [row["calibrated"], row["calibratedMismatch"], row["panelVariance"]])


def verify_invariance(part, row):
    offset = np.linspace(-.5, .7, part.predictions.shape[1])
    shifted = components(part._replace(predictions=part.predictions+offset))
    for key in ("calibrated", "calibratedMismatch", "panelVariance"):
        agree(row[key], shifted[key])


COMPARATORS = ("trainingMean", "original", "calibratedMismatch")
STATISTICS = tuple(key+suffix for key in COMPARATORS for suffix in ("Gain", "Reduction"))


def effects(row):
    require(all(np.isfinite(v) for v in row.values()), "Nonfinite summary")
    result = {}
    for comparator in COMPARATORS:
        reference = row[comparator]
        require(reference > MINIMUM, "Undefined comparison")
        result[comparator+"Gain"] = float(1-row["calibrated"]/reference)
        result[comparator+"Reduction"] = float(reference-row["calibrated"])
    require(all(math.isfinite(v) for v in result.values()))
    return result


def pool(rows, weights):
    require(len(rows) == len(weights) == 4 and np.isfinite(weights).all() and np.min(weights) > 0 and
            all(set(row) == set(rows[0]) for row in rows), "Invalid pool")
    total = math.fsum(weights)
    result = {k: math.fsum(w*r[k] for w, r in zip(weights, rows, strict=True))/total for k in rows[0]}
    agree(result["originalMismatch"]-result["original"], result["calibratedMismatch"]-result["calibrated"])
    return dict(terms=result, effects=effects(result))


def coverage(n):
    require(n >= K+2, "Insufficient peers")
    panels = n*math.comb(n-1, K)
    return dict(people=n, targetPanels=panels, orderedComparisons=panels*(n-1-K))


def intervals(point, exclusions):
    """Within-stratum centering accounts for removing one complete person in every role."""
    require(len(exclusions) == 4 and all(len(block) >= K+3 for block in exclusions), "Incomplete jackknife")
    result = {}
    for key in STATISTICS:
        variance = 0.
        for block in exclusions:
            values = np.array([delete[key] for delete in block], dtype=float)
            require(np.isfinite(values).all(), "Invalid jackknife")
            n = len(values)
            # Center the differences to preserve exact zero for a constant deletion block.
            differences = values-values[0]
            variance += (n-1)/n*float(np.sum((differences-differences.mean())**2))
        se = math.sqrt(variance)
        require(math.isfinite(se) and math.isfinite(point[key]), "Invalid jackknife")
        result[key] = dict(se=se, ci95=[point[key]-CRITICAL*se, point[key]+CRITICAL*se])
    return result


def delete_one(data, model):
    labels = data.groups
    require(np.array_equal(np.unique(labels), np.arange(4)), "Missing jackknife group")
    blocks = []
    for h in range(4):
        ids = np.flatnonzero(labels == h)
        require(len(ids) >= K+3, "Too few people for jackknife")
        block = []
        for person in ids:
            keep = np.arange(len(labels)) != person
            remainder = Cohort(*(a[keep] for a in data))
            rows = [components(part) for part in folds(remainder, model)]
            for row in rows:
                effects(row)  # All center ratios must remain defined.
            block.append(pool(rows, [1.]*4)["effects"])
            del remainder
        blocks.append(block)
        budget()
    return blocks


def hierarchy(point, uncertainty):
    primary = uncertainty["trainingMeanGain"]
    secondary = uncertainty["originalGain"]
    direction = "degenerate" if not primary["se"] else (
        "lower-error" if primary["ci95"][0] > 0 else
        "higher-error" if primary["ci95"][1] < 0 else "uncertain")
    conditions = dict(positiveOverTrainingMean=primary["se"] > 0 and primary["ci95"][0] > 0,
                      positiveOverOriginal=secondary["se"] > 0 and secondary["ci95"][0] > 0,
                      matchedBelowMismatch=point["calibratedMismatchReduction"] > 0)
    return dict(primaryDirection=direction, conditions=conditions, advantage=all(conditions.values()))


def analyze(data, model, published):
    parts = folds(data, model)
    verify_prior(parts, published)
    check_leakage(data, parts, model)
    sizes, rows, centers = [], [], {}
    for site, part in zip(SITES, parts, strict=True):
        n = len(part.predictions)
        require(n == SITES[site], "Unexpected held support")
        row = components(part)
        independent_panels(part, row)
        verify_invariance(part, row)
        centers[site] = dict(**coverage(n), sessions=SCANS[site], terms=row, effects=effects(row))
        sizes.append(n)
        rows.append(row)
    balanced = pool(rows, [1.]*4)
    by_person = pool(rows, sizes)
    exclusions = delete_one(data, model)
    require([len(block) for block in exclusions] == sizes, "Wrong jackknife coverage")
    uncertainty = intervals(balanced["effects"], exclusions)
    return dict(centers=centers, equalCenter=balanced, equalPerson=by_person,
                jackknife=uncertainty, assessment=hierarchy(balanced["effects"], uncertainty))


def enumerate_panels(part):
    """Small generated cases only. Directly score each actual panel and each eligible substitution."""
    m, p, y = part
    require(K+2 <= len(y) <= 9, "Generated control size")
    matched, mismatch, variances = [], [], []
    for i, target in enumerate(y):
        means = []
        peers = [j for j in range(len(y)) if j != i]
        for panel in combinations(peers, K):
            reference = np.mean(p[list(panel)], axis=0)
            means.append(reference)
            matched.append(float(np.mean((m+p[i]-reference-target)**2)))
            for j in peers:
                if j not in panel:
                    mismatch.append(float(np.mean((m+p[j]-reference-target)**2)))
        variances.append(float(np.mean(np.var(means, axis=0))))
    counts = coverage(len(y))
    require(len(matched) == counts["targetPanels"] and len(mismatch) == counts["orderedComparisons"])
    return [float(np.mean(v)) for v in (matched, mismatch, variances)]


def controls():
    rng = np.random.Generator(np.random.PCG64(3905126))
    cases = []
    for n in (K+2, K+4):
        p = rng.normal(size=(n, 5))
        v = np.linspace(1., 2., 5)
        base = np.zeros_like(v)
        # Constant displacement, aligned variations and opposing changes.
        for predictions, outcomes in ((np.broadcast_to(v, p.shape), p), (p+v, p), (p+v, -p)):
            part = Fold(base, predictions, outcomes)
            row = components(part)
            independent_panels(part, row)
            verify_invariance(part, row)
            agree(enumerate_panels(part), [row[k] for k in ("calibrated", "calibratedMismatch", "panelVariance")])
            cases.append(row)
        flat, aligned, opposite = cases[-3:]
        agree([flat["calibrated"], flat["calibratedMismatch"], flat["panelVariance"]],
              [flat["trainingMean"], flat["trainingMean"], 0.])
        require(aligned["calibrated"] < aligned["calibratedMismatch"] and
                opposite["calibrated"] > opposite["calibratedMismatch"], "Control direction failed")
    for operation in (lambda: coverage(K+1), lambda: roster(list(MEMBERS.values())[1:]),
                      lambda: vector(np.ones(3), 3), lambda: effects({**cases[1], "trainingMean": 0.})):
        try:
            operation()
        except Stop:
            continue
        raise Stop("Rejection control failed")
    return dict(enumeratedCases=len(cases), opposingDirection=True, zeroSpread=True, negativeControls=4)


def run(root, expected):
    engine = runtime()
    locked = pins()
    code, code_lock = method()
    require(code_lock == expected, "Operator lock mismatch")
    reader, model = readers()
    previous = prior_report()
    generated = controls()
    budget()
    data = read(root, reader)
    result = analyze(data, model, previous)
    del data
    with reader.archive(location(root, reader), FILE) as archive:
        roster(archive.namelist())
    require(pins() == locked and method() == (code, code_lock) and runtime() == engine,
            "Changed verification input")
    budget()
    totals = {key: sum(row[key] for row in result["centers"].values())
              for key in ("people", "sessions", "targetPanels", "orderedComparisons")}
    require(totals["people"] == 72 and totals["sessions"] == 121, "Wrong support")
    return dict(schema="cerebro-connectome-calibration-v1", protocol=PROTOCOL, planSha256=PLAN_SHA,
                dependencySha256=locked, codeSha256=code, codeLock=code_lock, runtime=engine,
                files={NAME: FILE}, doi="10.5281/zenodo.3905103", license="CC BY 4.0",
                publicationDoi="10.1016/j.neuroimage.2021.117864",
                attribution="Wirsich et al., Zenodo v1. New analysis of local EEG reference calibration "
                            "for processed EEG and fMRI connectivity estimates.",
                coverage=dict(**totals, groups=4, atlas="desikan", regions=68, edges=EDGES, eegBands=list(BANDS),
                              eegMethod="cohi", localEegReferences=K, pairedSessionsPerPerson={"1": 46, "2": 3, "3": 23}),
                design=dict(primary="equalCenter.effects.trainingMeanGain", secondary="equalCenter.effects.originalGain",
                            sensitivity="Equal people", control="Distinct substituted EEG outside the same panel",
                            gain="One minus calibrated MSE divided by comparator MSE after pooling losses",
                            reduction="Comparator minus calibrated MSE. Positive favors calibration.",
                            interval="Conditional 95% stratified delete-one-person jackknife",
                            critical=CRITICAL, deletions=72, penalty=1., standardDeviationFloor=1e-10),
                checks=dict(generated=generated, pairedReaderAgreement=True, verifiedPriorLosses=15,
                            independentPanelGroups=4, heldTargetAlterations=4, commonShiftChecks=4,
                            pairingDifferenceInvariant=True, originalFoldRefits=4, deletionFoldRefits=288),
                **result,
                limits="Exploratory reuse of four acquisition groups. The absolute mismatch difference is "
                       "inherited from the original model. Reference availability, registration, participant "
                       "identity across sites and acquisition times are unverified. Scanner, montage, population, "
                       "motion and processing may contribute. No prospective, causal or clinical claim.")


def encode(report):
    raw = (json.dumps(report, ensure_ascii=False, allow_nan=False, sort_keys=True, indent=2)+"\n").encode("utf8")
    require(len(raw) <= 24*1024, "Aggregate too large")
    return raw


def main():
    if sys.argv[1:] == ["lock"]:
        pins()
        print(method()[1])
        return
    require(len(sys.argv) == 5 and sys.argv[1] == "audit" and sys.argv[3] == "--code-sha256" and
            re.fullmatch("[a-f0-9]{64}", sys.argv[4]), "Use audit PRIVATE_DIRECTORY --code-sha256 EXPECTED")
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    ceiling = min([180]+[v for v in resource.getrlimit(resource.RLIMIT_CPU) if v != resource.RLIM_INFINITY])
    resource.setrlimit(resource.RLIMIT_CPU, (ceiling, ceiling))
    blocked = []

    def offline(event, args):
        if (event in ("os.system", "os.exec", "os.fork", "os.posix_spawn", "subprocess.Popen") or
                event.startswith("socket.")):
            blocked.append(True)
            raise Stop("Unexpected external operation")

    sys.addaudithook(offline)
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        payload = encode(run(Path(sys.argv[2]), sys.argv[4]))
    require(not blocked, "Unexpected external operation")
    budget()
    sys.stdout.buffer.write(payload)


if __name__ == "__main__":
    try:
        main()
    except Stop as error:
        sys.exit("No release. "+str(error))
    except Exception:
        sys.exit("No release. Check source, environment and analytical gates.")
