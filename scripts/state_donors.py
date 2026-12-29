"""Offline donor-budget comparison for the fixed Desikan fMRI session replay."""
from collections import Counter
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import platform
import resource
import sys
from typing import NamedTuple

THREADS = ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
if __name__ == "__main__":
    for name in THREADS:
        os.environ[name] = "1"

import numpy as np
import scipy

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent))
import connectome_contrasts as reader
import state_replay as prior

PLAN = "docs/STATE-DONORS-PLAN.md"
PROTOCOL = "9fb137241e43e2561395218cfc3aab05aa356986"
LOCK = "scripts/connectome.lock.json"
PINS = {
    PLAN: "677c389cb519537ee570b40689fa671760f676d379c24e9d705c7a581f3153d7",
    LOCK: "5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c",
    "docs/STATE-REPLAY-PLAN.md": "f029ed62e4134440b53ee4d7154980d4e85ec5675e6f5ec960f109020464a008",
    "scripts/state_replay.py": "4e74f1628c988dfad9e263d70e33d836953639a2a8d39bedb949a486922b3ccc",
    "scripts/connectome_contrasts.py": "b11d218909e879f01ab1a1403bdee200e560dc80b23bad537483ddb4105302c3",
    "scripts/contrast_statistics.py": "bb6b6ca2251a80c317ae031f568e86aa64ae4c13f360769ff997fe7506995d6e",
    "scripts/connectome_study.py": "31d747988f20c9ef7bcd3690468986d2f48978f6c56470cb5a953ee0f05f44e9",
    "scripts/connectome_sessions.py": "dbfced9b8a73e99f4d04f833876bb482f0cd2f8a3cf47cc88d80ba0039a32b79",
    "scripts/connectome_fetch.py": "f9a96ef9edd0ce1b12cb780650590bff5505e9ab4dea65a3ff025f257f757f9c",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
    "scripts/graz_fetch.py": "48507d2382438a5ac26fae417aedf8b744382667a72f32035e05827d3913371d",
}
ZIP = "eeg-fmri_connectomes_desikan.zip"
PIN = dict(bytes=33_881_215, md5="def75312aec82a0520b255889235d413",
           sha256="b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346")
PUBLISHED = {
    "release": dict(history=.033172051712285, recent=.0401901366965461,
                    peers=.034196300044547316, combined=.027810686868364607),
    "reverse": dict(history=.03493392340631794, recent=.042539298955256696,
                    peers=.03249257750424613, combined=.0283256630862474)
}
GROUPS = {"64Ch1_5T": 16, "64Ch3T": 26, "64Ch7T": 9, "256Ch3T": 21}
LOCAL = "64Ch3T"
OUTSIDE = tuple(g for g in GROUPS if g != LOCAL)
BUDGET = 12
EDGES = 2278
Z95 = 1.959963984540054
METRICS = ("penalty", "absoluteDifference", "localGain", "externalGain")
MAX_KIB = 260*1024


class Blocked(ValueError):
    """Fixed messages only. Never expose private paths, identities or measurements."""


def require(ok, message):
    if not ok:
        raise Blocked(message)


def compare(checks, key, left, right, tolerance=1e-10):
    require(np.shape(left) == np.shape(right), "Incompatible verification terms")
    error = float(np.max(np.abs(np.asarray(left)-right)))
    require(math.isfinite(error) and error <= tolerance, "Failed numerical check for "+key)
    checks[key] = max(error, checks.get(key, 0.))


def memory():
    require(sys.platform.startswith("linux") and resource.getrusage(resource.RUSAGE_SELF).ru_maxrss < MAX_KIB,
            "Resident memory or operating system gate failed")


def versions():
    values = dict(python=platform.python_version(), numpy=np.__version__, scipy=scipy.__version__)
    require(platform.python_implementation() == "CPython" and values == dict(
        python="3.12.16", numpy="2.3.5", scipy="1.17.0") and
        all(os.environ.get(k) == "1" for k in THREADS[:4]) and
        all(os.environ.get(k, "1") == "1" for k in THREADS[4:]), "Numerical environment differs")
    return values


def commitments():
    for name, expected in PINS.items():
        path = ROOT/name
        require(not path.is_symlink() and sha256(path.read_bytes()).hexdigest() == expected,
                "Published protocol or method changed")
        if name.endswith(".py"):
            module = sys.modules[path.stem]
            require(Path(module.__file__).resolve() == path, "Unexpected reader module")
    require(tuple(reader.SITES.items()) == tuple(GROUPS.items()) and reader.REPEAT == prior.SITE == LOCAL
            and reader.manifest()[ZIP] == PIN, "Inconsistent site or archive definitions")
    return {**PINS, "scripts/"+HERE.name: sha256(HERE.read_bytes()).hexdigest()}


def split_release(keys, sizes, scans):
    """Discard validated EEG, person labels and session labels before any forecasting."""
    require(tuple(sizes) == tuple(GROUPS) and len(keys) == 72 and scans.shape == (121, 2, EDGES)
            and scans.dtype == np.float64 and np.isfinite(scans).all(), "Incomplete release")
    result, seen = {}, set()
    position = cursor = 0
    for group, count in GROUPS.items():
        expected = {2: 3, 3: 23} if group == LOCAL else {1: count}
        require(Counter(sizes[group]) == expected, "Session sizes changed")
        people = []
        for length in sizes[group]:
            site, person, labels = keys[position]
            position += 1
            require(site == group and isinstance(person, str) and person.strip() and
                    (group, person.strip()) not in seen, "Invalid participant key")
            seen.add((group, person.strip()))
            require(len(labels) == length and (length == 1 or
                    (all(isinstance(k, str) and k.strip() for k in labels)
                     and len({k.strip() for k in labels}) == length)), "Invalid session keys")
            people.append(scans[cursor:cursor+length, 1].copy())
            cursor += length
        result[group] = tuple(people)
    require(cursor == 121 and position == len(seen) == 72, "Unexpected cohort coverage")
    return result


def partition(groups, reverse=False, omit=None):
    """Separate all withheld entries before giving any matrix to the reference builder."""
    require(tuple(groups) == tuple(GROUPS) and type(reverse) is bool and
            (omit is None or (not reverse and omit in OUTSIDE)), "Unsupported scenario")
    ordered = [rows[::-1] if reverse else rows for rows in groups[LOCAL]]
    require(len(ordered) >= 3 and all(x.ndim == 2 and len(x) in (2, 3) for x in ordered),
            "Incomplete repeated sessions")
    histories = tuple(rows[:-1] for rows in ordered)
    external = {}
    for group in OUTSIDE:
        if group == omit:
            continue
        people = groups[group]
        require(len(people) >= 2 and all(x.ndim == 2 and len(x) == 1 for x in people),
                "Expected one scan per external donor")
        external[group] = np.stack([x[0] for x in people])
    targets = np.stack([rows[-1] for rows in ordered])
    return histories, external, targets


class Forecast(NamedTuple):
    mean: np.ndarray
    variance: np.ndarray


def panel(blocks, budget):
    """Mean and mean coordinate variance under uniform stratified sampling without replacement."""
    require(type(budget) is int and budget > 0 and len(blocks) and budget % len(blocks) == 0,
            "Unsupported donor budget")
    m = budget//len(blocks)
    d = blocks[0].shape[-1]
    mean = np.zeros(d, dtype=np.float64)
    variance = 0.
    for x in blocks:
        n = len(x)
        require(n >= max(2, m) and d > 0 and x.shape == (n, d) and x.dtype == np.float64 and
                np.isfinite(x).all(), "Insufficient or invalid donor block")
        center = x.mean(axis=0)
        sample_variance = float(np.square(x-center).sum()) / ((n-1)*d)
        mean += (m/budget)*center
        variance += (m/budget)**2 * (1-m/n)*sample_variance/m
    require(np.isfinite(mean).all() and math.isfinite(variance) and variance >= 0., "Invalid donor moments")
    return mean, variance


def predictions(histories, external, budget=BUDGET):
    """The only person-specific weight is the length of that person's calibration history."""
    n = len(histories)
    require(n >= 3 and all(x.ndim == 2 and len(x) in (1, 2) and x.dtype == np.float64 and
            x.shape[1:] == histories[0].shape[1:] and np.isfinite(x).all() for x in histories),
            "Invalid calibration histories")
    k = np.asarray([len(x) for x in histories], dtype=np.float64)
    first = np.stack([x[0] for x in histories])
    h = np.stack([x.mean(axis=0) for x in histories])
    recent = np.stack([x[-1] for x in histories])
    means, q = np.empty_like(h), np.empty(n)
    for i in range(n):
        # Exclude the target person by indexing, including in the variance calculation.
        means[i], q[i] = panel((np.delete(first, i, axis=0),), budget)
    outside, noise = panel(tuple(external.values()), budget)
    require(outside.shape == h.shape[1:], "Incompatible donor dimensions")
    forecasts = {"history": Forecast(h, np.zeros(n)), "recent": Forecast(recent, np.zeros(n))}
    for policy, center, variance in (("local", means, q),
                                     ("external", np.broadcast_to(outside, h.shape), np.full(n, noise))):
        forecasts[policy+"Only"] = Forecast(center, variance)
        forecasts[policy+"Combined"] = Forecast((k[:, None]*h+center)/(k[:, None]+1),
                                                variance/(k+1)**2)
    return forecasts


def contrasts(mse):
    h, local, external = mse["history"], mse["localCombined"], mse["externalCombined"]
    require(h > 0 and all(math.isfinite(x) and x >= 0 for x in mse.values()), "Invalid mean losses")
    result = dict(penalty=(external-local)/h, absoluteDifference=external-local,
                  localGain=1-local/h, externalGain=1-external/h)
    require(all(math.isfinite(x) for x in result.values()) and
            abs(result["penalty"]-(result["localGain"]-result["externalGain"])) <= 1e-10,
            "Undefined or inconsistent gains")
    return result


def score(forecasts, targets):
    require(targets.ndim == 2 and targets.dtype == np.float64 and targets.size and np.isfinite(targets).all(),
            "Invalid targets")
    terms, mse = {}, {}
    for name, (center, variance) in forecasts.items():
        require(center.shape == targets.shape and variance.shape == (len(targets),) and
                np.isfinite(center).all() and np.isfinite(variance).all() and (variance >= 0).all(),
                "Invalid or unpaired forecasts")
        mean_loss = float(np.mean(np.mean(np.square(center-targets), axis=1)))
        sampling = float(variance.mean())
        if name not in ("history", "recent"):
            terms[name] = dict(meanPrediction=mean_loss, sampling=sampling)
        mse[name] = mean_loss+sampling
    return dict(mse=mse, terms=terms, estimates=contrasts(mse))


def inclusion_losses(blocks, budget, history, target):
    """Independent calculation using marginal and joint panel-inclusion probabilities."""
    matrix = np.concatenate(blocks, axis=0)
    count = budget//len(blocks)
    p = np.concatenate([np.full(len(block), count/len(block)) for block in blocks])
    joint = np.outer(p, p)
    start = 0
    for block in blocks:
        n = len(block)
        joint[start:start+n, start:start+n] = count*(count-1)/(n*(n-1))
        start += n
    np.fill_diagonal(joint, p)
    require(abs(float(joint.sum())-budget**2) <= 1e-10 and abs(float(p.sum())-budget) <= 1e-10,
            "Inconsistent panel inclusion probabilities")
    # Each panel's residual equals the mean of its selected rows of Z. Expand the
    # squared norm into diagonal and pair contributions, including cross-stratum pairs.
    for suffix, z in (("Only", matrix-target),
                      ("Combined", (matrix+history.sum(axis=0))/(len(history)+1)-target)):
        average = p @ z / budget
        loss = float(np.sum(joint*(z @ z.T)))/(budget**2*len(target))
        mean_term = float(average @ average)/len(target)
        require(math.isfinite(loss) and loss >= 0 and math.isfinite(mean_term), "Invalid independent loss")
        yield suffix, loss, mean_term


def verify_inclusions(groups, reverse, omit, budget, result, checks):
    """Rebuild the five undeleted comparisons without using the forecast arrays."""
    ordered = tuple(x[::-1] if reverse else x for x in groups[LOCAL])
    external = tuple(np.concatenate(groups[g], axis=0) for g in OUTSIDE if g != omit)
    sums = {name: [] for name in result["mse"]}
    for i, visits in enumerate(ordered):
        y, h = visits[-1], visits[:-1]
        local = (np.stack([rows[0] for j, rows in enumerate(ordered) if j != i]),)
        for name, vector in (("history", sum(h)/len(h)), ("recent", h[-1])):
            sums[name].append(float((vector-y) @ (vector-y))/len(y))
        for source, donors in (("local", local), ("external", external)):
            for suffix, loss, fixed in inclusion_losses(donors, budget, h, y):
                name = source+suffix
                sums[name].append(loss)
                sums.setdefault(name+"Mean", []).append(fixed)
    averages = {key: math.fsum(values)/len(ordered) for key, values in sums.items()}
    for key, mse in result["mse"].items():
        compare(checks, "inclusionMse", averages[key], mse)
    for key, terms in result["terms"].items():
        compare(checks, "inclusionMeanPrediction", averages[key+"Mean"], terms["meanPrediction"])
        compare(checks, "inclusionSampling", averages[key]-averages[key+"Mean"], terms["sampling"])
    history = averages["history"]
    require(history > 0, "Zero independent history loss")
    local, external = averages["localCombined"], averages["externalCombined"]
    independent = [(external-local)/history, external-local, (history-local)/history, (history-external)/history]
    compare(checks, "inclusionContrasts", independent, [result["estimates"][k] for k in METRICS])


def scenario(groups, *, reverse=False, omit=None, budget=BUDGET, checks=None):
    histories, external, targets = partition(groups, reverse, omit)
    result = score(predictions(histories, external, budget), targets)
    if checks is not None:
        verify_inclusions(groups, reverse, omit, budget, result, checks)
    return dict(order="reverse" if reverse else "release", omitted=omit,
                localAvailable=len(histories)-1, externalAvailable={g: len(v) for g, v in external.items()},
                localDraw=budget, externalDraws={g: budget//len(external) for g in external}, **result)


def earlier_mse(local, checks):
    """Require the complete all-local prior in both orders before evaluating the smaller panels."""
    result = {}
    for order, expected in PUBLISHED.items():
        forecasts, target = prior.partition(local, reverse=order == "reverse")
        errors = prior.person_errors(forecasts, target)
        mse = dict(zip(prior.MODELS, map(float, errors.mean(axis=0)), strict=True))
        for name, value in expected.items():
            compare(checks, "publishedMse", value, mse[name], 1e-12)
        result[order] = mse
    return result


def verify_previous(row, previous, checks):
    earlier = previous[row["order"]]
    for key in ("history", "recent"):
        compare(checks, "priorTerms", row["mse"][key], earlier[key])
    for key, prior_key in (("localOnly", "peers"), ("localCombined", "combined")):
        item = row["terms"][key]
        compare(checks, "priorTerms", item["meanPrediction"], earlier[prior_key])
        compare(checks, "priorTerms", row["mse"][key]-earlier[prior_key], item["sampling"])


def deletions(groups, budget=BUDGET):
    """Every participant is removed once, including all visits and all donor roles."""
    rows = {}
    for group, people in groups.items():
        values = []
        for i in range(len(people)):
            reduced = {**groups, group: people[:i]+people[i+1:]}
            point = scenario(reduced, budget=budget)["estimates"]
            values.append([point[k] for k in METRICS])
        rows[group] = np.asarray(values)
    return rows


def intervals(estimates, deleted):
    require(tuple(deleted) == tuple(GROUPS), "Missing deletion stratum")
    variance = np.zeros(len(METRICS))
    for rows in deleted.values():
        n = len(rows)
        require(n >= 2 and rows.shape == (n, len(METRICS)) and np.isfinite(rows).all(),
                "Invalid deletion statistics")
        # Center around one value first so identical deletion values give exactly zero.
        shifts = rows-rows[0]
        variance += ((n-1)/n)*np.square(shifts-shifts.mean(axis=0)).sum(axis=0)
    statistics = {}
    for key, v in zip(METRICS, variance, strict=True):
        se = math.sqrt(float(v))
        bounds = [estimates[key]-Z95*se, estimates[key]+Z95*se]
        require(all(math.isfinite(x) for x in bounds), "Nonfinite interval")
        statistics[key] = dict(se=se, conditional95=bounds, degenerate=se == 0)
    primary = statistics["penalty"]
    lower, upper = primary["conditional95"]
    direction = ("degenerate" if primary["degenerate"] else "local" if lower > 0
                 else "external" if upper < 0 else "uncertain")
    sizes = {g: len(rows) for g, rows in deleted.items()}
    return dict(deletions=sum(sizes.values()), byGroup=sizes, normalMultiplier=Z95, statistics=statistics,
                favoredReference=direction)


def analyze(groups):
    checks = {}
    prior_mse = earlier_mse(groups[LOCAL], checks)
    primary = scenario(groups, checks=checks)
    sensitivity = [scenario(groups, reverse=True, checks=checks)]
    sensitivity.extend(scenario(groups, omit=group, checks=checks) for group in OUTSIDE)
    for row in (primary, *sensitivity):
        verify_previous(row, prior_mse, checks)
    uncertainty = intervals(primary["estimates"], deletions(groups))
    require(uncertainty["deletions"] == 72 and uncertainty["byGroup"] == GROUPS, "Incomplete jackknife")
    return dict(primary=primary, sensitivity=sensitivity, jackknife=uncertainty,
                checks=dict(earlierMse=prior_mse, inclusionScenarios=5, maxErrors=checks))


def run(folder):
    memory()
    runtime = versions()
    methods = commitments()
    require(not folder.is_symlink(), "Use direct private storage")
    root = reader.private(folder)
    # read_atlas verifies compressed length and both checksums before parsing a member.
    groups = split_release(*reader.read_atlas(root, "desikan", PIN))
    memory()
    with np.errstate(invalid="raise", over="raise", divide="raise"):
        results = analyze(groups)
    require(not folder.is_symlink() and reader.private(folder) == root, "Private location changed")
    with reader.archive(root/ZIP, PIN):
        pass
    require(commitments() == methods and versions() == runtime, "Method or runtime changed")
    memory()
    return dict(
        schema="cerbro-state-donors-v1", protocolCommit=PROTOCOL, planSha256=methods[PLAN],
        methodSha256=methods, versions=runtime, priorProtocolCommit=prior.PROTOCOL,
        files={ZIP: PIN}, doi="10.5281/zenodo.3905103", publicationDoi="10.1016/j.neuroimage.2021.117864",
        attribution="Wirsich et al., Zenodo v1, CC BY 4.0. New matched-budget donor comparisons.",
        coverage=dict(people=72, sessions=121, groups=GROUPS, targetGroup=LOCAL, repeatedSessions=75,
                      calibrationSessions=49, onePriorScan=3, twoPriorScans=23, targets=26, externalPeople=46,
                      atlas="desikan", edges=EDGES, modality="fmri"),
        scope="One repeated acquisition group. Release order and donor availability are unverified in time.",
        **results)


def main(args):
    try:
        require(len(args) == 1, "Expected one private cache directory")
        text = json.dumps(run(Path(args[0])), allow_nan=False, sort_keys=True, indent=2)
        memory()
    except Blocked as exc:
        sys.exit("Donor comparison blocked. "+str(exc))
    except Exception:
        sys.exit("Donor comparison blocked. Check the offline source and environment.")
    print(text)


if __name__ == "__main__":
    main(sys.argv[1:])
