"""Reproduce the preregistered Dallas summary from a verified private cache, fully offline."""
import argparse
import json
import os
from hashlib import sha256
from math import isfinite
from pathlib import Path
import platform
import re
import sys

for variable in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "OMP_NUM_THREADS"):
    os.environ[variable] = "1"
import numpy as np
import dallas_source as source
from dallas_source import require
import dallas_tables as tables

PLANS = {
    "DALLAS-FORECAST-PLAN.md": ("1838748aa98205268cb2b267272062dc2636ee05",
                                "f5f04187985d32ec852bbef00772bc1859e3d36d8f4bf2ec82c52a38f4f13c8c"),
    "DALLAS-FORECAST-AMENDMENT.md": ("ab97b0eda5ca8f45fa85d56f82ad9898014858f3",
                                     "de0c552d1d26f6932d2cbc576ab159eb164f4bc3d1e0c0def60923006968e8bc")
}
RULES = ("persistence", "personalSlope", "groupSlope", "sameMeasure", "bothMeasures")
PAIRS = ((1, 0), (2, 0), (3, 0), (4, 0), (4, 3))
STATUS = ("usable", "nonreturn", "unavailable", "uncertain", "conflict", "invalid", "missingBaseline")
SEEDS = (4856001, 4856002)
BOOTSTRAPS = 5000
HORIZON = 4.5
MAXIMA = (12., 1000.)
EMPTY = ("", "na", "n/a")
MODALITIES = ("C", "H")
GAPS = ("CogW2toW3", "MRIW2toW3")


def number(text):
    if not re.fullmatch(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", text):
        return None
    value = float(text)
    return value if isfinite(value) else None


def measure(row, kind, baseline=None):
    """Return modality-specific availability and, only when usable, a validated measurement."""
    require(kind in ("C", "H", "BASE"), "Unsupported measurement")
    if not row:
        return "uncertain", None
    flag, *cells = (v.strip().casefold() for v in row)
    require(len(cells) == (2 if kind == "H" else 1), "Invalid measurement width")
    absent = ["xx" == v for v in cells]
    if flag == "2":
        return ("nonreturn", None) if all(a or v in EMPTY for a, v in zip(absent, cells)) else ("conflict", None)
    if any(absent):
        return ("nonreturn", None) if flag in EMPTY and all(absent) else ("conflict", None)
    if flag in EMPTY:
        return "uncertain", None
    if flag != "1":
        return "invalid", None
    values = [number(v) for v in cells if v not in EMPTY]
    if any(v is None for v in values):
        return "invalid", None
    if kind == "C":
        valid = (not values or (re.fullmatch(r"[0-9]{1,2}(?:\.0+)?", cells[0]) is not None
                                and 0 <= values[0] <= 12))
    else:
        valid = all(0 < v <= (99999 if kind == "H" else 2500000) for v in values)
    if not valid:
        return "invalid", None
    if len(values) != len(cells):
        return "unavailable", None
    if kind == "H":
        if baseline is None:
            return "missingBaseline", None
        value = 1000*sum(values)/baseline
        if not 0 < value <= 1000:
            return "invalid", None
    else:
        value = values[0]
    return "usable", value


def read_wave(ids, rows, wave):
    result = {}
    for key in ids:
        c = rows["Episodic Memory", wave].get(key)
        h = rows["SubcorticalVolume", wave].get(key)
        baseline = measure(rows["GlobalVariables", 1].get(key), "BASE")[1]
        result[key] = (measure(c, "C"), measure(h, "H", baseline))
    return result


def frequencies(values):
    return {status: values.count(status) for status in STATUS}


def available(ids, wave, rows, data):
    result = {name: frequencies([data[i][y][0] for i in ids]) for y, name in enumerate(MODALITIES)}
    result["bothUsable"] = sum(all(m[0] == "usable" for m in data[i]) for i in ids)
    flags = [(rows["Episodic Memory", wave].get(i), rows["SubcorticalVolume", wave].get(i)) for i in ids]
    result["reportedReturnFlagsDiffer"] = sum(1 for a, b in flags if a and b and a[0] != b[0])
    return result


def history(ids, roster, first, second):
    """Construct only the issue-time features, in split order. Reasons form a sequential flow."""
    kept, records = [], []
    flow = {"assigned": len(ids), "incompleteMeasures": 0, "ageOrInterval": 0}
    for key in ids:
        (c1, h1), (c2, h2) = ([m[1] for m in data[key]] for data in (first, second))
        if None in (c1, h1, c2, h2):
            flow["incompleteMeasures"] += 1
            continue
        a1, a2, dc, dh = (number(roster[key][f]) for f in tables.ROSTER_FIELDS[1:5])
        if (None in (a1, a2, dc, dh) or not (18 <= a1 <= 110 and 18 <= a2 <= 110
                                            and 1 <= dc <= 10 and 1 <= dh <= 10)):
            flow["ageOrInterval"] += 1
            continue
        kept.append(key)
        records.append((a1, a2, c1, c2, h1, h2, dc, dh))
    flow["eligible"] = len(kept)
    return tuple(kept), np.array(records, dtype=np.float64).reshape(-1, 8), flow


def rate(history, y):
    return (history[..., 3+2*y]-history[..., 2+2*y])/history[..., 6+y]


def forecast(train, test, y):
    """Common five-column implementation for single fits and batches of bootstrap samples."""
    ix = 2+2*y
    current = test[..., ix+1]
    response = rate(train, y)
    mean = response.mean(axis=-1, keepdims=True)
    results = [current, current+HORIZON*rate(test, y), current+HORIZON*mean]
    for columns in ([0, ix], [0, ix, 6-ix]):
        start = train[..., columns]
        center = start.mean(axis=-2, keepdims=True)
        scale = start.std(axis=-2, keepdims=True)
        scale = np.where(np.ptp(start, axis=-2, keepdims=True) == 0, 1., scale)
        design = (start-center)/scale
        xt = design.swapaxes(-2, -1)
        beta = np.linalg.solve(xt@design + 10*np.eye(len(columns)), xt@(response-mean)[..., None])
        apply = (test[..., [j+1 for j in columns]]-center)/scale
        results.append(current+HORIZON*(mean+(apply@beta)[..., 0]))
    predictions = np.clip(np.stack(results, axis=-1), 0., MAXIMA[y])
    require(np.isfinite(predictions).all(), "Invalid forecast")
    return predictions


def verify_point(train, test, y, predicted):
    """Independent point check with an explicit intercept and ridge penalty rows."""
    baseline, current, other = ((2, 3, 4), (4, 5, 2))[y]
    response = np.array([(r[current]-r[baseline])/r[y+6] for r in train])
    last = test[:, current]
    checks = [last, last+4.5*(last-test[:, baseline])/test[:, 6+y], last+4.5*sum(response)/len(train)]
    for indices in ((0, baseline), (0, baseline, other)):
        raw = np.column_stack([train[:, j] for j in indices])
        new = np.column_stack([test[:, j+1] for j in indices])
        center, scale = np.mean(raw, axis=0), np.std(raw, axis=0)
        scale[raw.min(axis=0) == raw.max(axis=0)] = 1
        design = np.column_stack((np.ones(len(raw)), (raw-center)/scale))
        penalty = np.column_stack((np.zeros(len(indices)), np.sqrt(10.)*np.eye(len(indices))))
        lhs = np.vstack((design, penalty))
        rhs = np.concatenate((response, np.zeros(len(indices))))
        coef = np.linalg.lstsq(lhs, rhs, rcond=None)[0]
        checks.append(last+4.5*(coef[0]+((new-center)/scale)@coef[1:]))
    alt = np.clip(np.column_stack(checks), 0, (12, 1000)[y])
    error = float(np.max(np.abs(predicted-alt)))
    require(error < 1e-9, "Point forecast verification failed")
    return error


def stats(predicted, target):
    losses = np.abs(predicted-target[..., None])
    effects = [losses[..., a]-losses[..., b] for a, b in PAIRS]
    return np.concatenate((losses.mean(axis=-2), np.stack(effects, axis=-1).mean(axis=-2)), axis=-1)


def intervals(train, test, target, y, draws=BOOTSTRAPS, batch=64):
    """Each draw advances PCG64 by the development sample then the observed evaluation sample."""
    rng = np.random.Generator(np.random.PCG64(SEEDS[y]))
    scores = np.empty((draws, len(RULES)+len(PAIRS)))
    for first in range(0, draws, batch):
        size = min(batch, draws-first)
        d = np.empty((size, len(train)), dtype=np.int64)
        e = np.empty((size, len(test)), dtype=np.int64)
        for row in range(size):
            d[row] = rng.integers(len(train), size=len(train))
            e[row] = rng.integers(len(test), size=len(test))
        scores[first:first+size] = stats(forecast(train[d], test[e], y), target[e])
    return np.quantile(scores, [0.025, 0.975], axis=0, method="linear").T


def bounds(predicted, target, a, b):
    observed = np.isfinite(target)
    difference = (np.abs(predicted[observed, a]-target[observed])
                  - np.abs(predicted[observed, b]-target[observed])).sum()
    width = np.abs(predicted[~observed, a]-predicted[~observed, b]).sum()
    return [(difference-width)/len(target), (difference+width)/len(target)]


def summarize(train, test, ids, pred, y, third, roster):
    values = np.array([third[key][y][1] for key in ids], dtype=np.float64)
    good = np.isfinite(values)
    observed = int(good.sum())
    missing = len(values)-observed
    times = [number(roster[key][GAPS[y]]) for key, ok in zip(ids, good) if ok]
    times = [v for v in times if v is not None and v > 0]
    result = {"issued": len(test), "observed": observed, "missing": missing,
              "observedWithInterval": len(times), "medianYears": np.median(times) if len(times) >= 10 else None,
              "wave2Means": None}
    if min(observed, missing) >= 10:
        current = test[:, 3+2*y]
        result["wave2Means"] = {"observed": current[good].mean(), "missing": current[~good].mean()}
    if observed < 25:
        return dict(result, status="blocked-insufficient-outcomes")
    point = stats(pred[good], values[good])
    ci = intervals(train, test[good], values[good], y)
    bias = (pred[good]-values[good, None]).mean(axis=0)
    result["status"] = "scored"
    result["rules"] = {name: {"mae": point[i], "ci95": ci[i].tolist(), "signedError": bias[i]}
                       for i, name in enumerate(RULES)}
    result["contrasts"] = [{"left": RULES[a], "right": RULES[b], "delta": point[j], "ci95": ci[j].tolist(),
                            "fullGroupBounds": bounds(pred, values, a, b)}
                           for j, (a, b) in enumerate(PAIRS, start=len(RULES))]
    return result


def provenance(cache):
    docs = source.ROOT/"docs"
    for name, (_, expected) in PLANS.items():
        require(sha256((docs/name).read_bytes()).hexdigest() == expected, "Dallas protocol changed")
    return {
        "protocols": {n: {"revision": rev, "sha256": sha} for n, (rev, sha) in PLANS.items()},
        "software": {"python": platform.python_version(), "numpy": np.__version__},
        "codeSha256": {f: sha256((source.ROOT/"scripts"/f).read_bytes()).hexdigest() for f in
                       ("dallas_source.py", "dallas_tables.py", "dallas_forecast.py")},
        "source": {"study": "Dallas Lifespan Brain Study", "license": "CC0-1.0",
                   "citation": "10.1038/s41597-025-04847-7",
                   "original": {"doi": source.DOI, "revision": source.REVISION},
                   "correction": {"doi": source.PRIOR_DOI, "revision": source.PRIOR, "file": source.PRIOR_FILE},
                   "verifiedObjects": {name: {"bytes": len(raw), "sha256": sha256(raw).hexdigest()}
                                       for name, raw in cache.items()}}
    }


def run(root):
    root = source.storage(root)
    dictionary = source.metadata(root)
    source.prior_metadata(root)
    require(all(dictionary[k]["Units"] == "years" for k in tables.ROSTER_FIELDS[1:]), "Unexpected timing units")
    cache = {name: source.read(root, name) for name in source.PINS}
    report = {"schema": "cerebro.dallas-forward.v1", **provenance(cache),
              "originalCheck": tables.failed_original(cache[source.COGNITION]),
              "design": {"horizonYears": HORIZON, "penalty": 10, "drawsPerOutcome": BOOTSTRAPS,
                         "rng": "PCG64", "seeds": dict(zip(MODALITIES, SEEDS)), "units": {
                             "C": "words", "H": "parts per thousand of baseline intracranial volume"}},
              "inventory": {"rosterFields": tables.ROSTER_FIELDS}}
    groups, roster = tables.roster(cache[source.ROSTER])
    ids = set(roster)
    rows = {}

    def read_waves(waves):
        for key in (source.AMENDED, source.IMAGING):
            new, inventory = tables.project(cache[key], ids, key == source.AMENDED, waves)
            rows.update(new)
            report["inventory"].update(inventory)

    read_waves((1, 2))
    first, second = (read_wave(ids, rows, i) for i in (1, 2))
    train_ids, train, development = history(groups[0], roster, first, second)
    test_ids, test, evaluation = history(groups[1], roster, first, second)
    report["allocation"] = {"roster": len(ids), "development": development, "evaluation": evaluation}
    predictions = {}
    report["pointCheckMaxError"] = {}
    if len(train_ids) >= 40 and test_ids:
        for y, name in enumerate(MODALITIES):
            predictions[name] = forecast(train, test, y)
            report["pointCheckMaxError"][name] = verify_point(train, test, y, predictions[name])

    # No third-wave worksheet measurements have been loaded into the analysis at issue time.
    read_waves((3,))
    third = read_wave(ids, rows, 3)
    report["coverage"] = {f"wave{w}": available(ids, w, rows, m)
                          for w, m in enumerate((first, second, third), start=1)}
    report["coverage"]["baselineIntracranial"] = frequencies(
        [measure(rows["GlobalVariables", 1].get(i), "BASE")[0] for i in ids])
    report["coverage"]["usableW1AndW3WithoutW2"] = {
        name: sum(1 for i in ids if first[i][y][1] is not None and second[i][y][1] is None
                  and third[i][y][1] is not None) for y, name in enumerate(MODALITIES)}
    report["coverage"]["usableW3AfterW2Nonreturn"] = {
        name: sum(1 for i in ids if second[i][y][0] == "nonreturn" and third[i][y][0] == "usable")
        for y, name in enumerate(MODALITIES)}
    report["coverage"]["evaluationEligibleW3"] = available(test_ids, 3, rows, third)
    report["coverage"]["developmentEligibleW3"] = available(train_ids, 3, rows, third)
    report["outcomes"] = {
        name: summarize(train, test, test_ids, predictions[name], y, third, roster)
        if name in predictions else {"status": "blocked-insufficient-history", "issued": 0}
        for y, name in enumerate(MODALITIES)}
    return report


def render(report):
    def compact(value):
        if isinstance(value, dict):
            return {k: compact(v) for k, v in value.items()}
        if isinstance(value, (list, tuple)):
            return [compact(item) for item in value]
        if isinstance(value, (float, np.floating)):
            return float(f"{value:.10g}")
        return value
    return json.dumps(compact(report), indent=2, sort_keys=True, allow_nan=False)+"\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--verify", action="store_true", help="compare against the committed aggregate")
    args = parser.parse_args()
    data = render(run(args.root))
    if args.verify:
        require(data.encode() == (source.ROOT/"docs"/"DALLAS-FORECAST-RESULTS.json").read_bytes(),
                "Dallas aggregate did not reproduce")
        print("All Dallas checks and forecasts reproduced.")
    else:
        sys.stdout.write(data)
