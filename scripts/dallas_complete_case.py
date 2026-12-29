"""Offline Dallas common-follow-up sensitivity. Only the coarsened aggregate may leave the process."""
import argparse
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_EVEN
from hashlib import sha256
import json
from math import fsum
import os
from pathlib import Path
import platform
import sys

for setting in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "VECLIB_MAXIMUM_THREADS", "BLIS_NUM_THREADS"):
    os.environ[setting] = "1"
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
PLAN = ("e3a4ed0a35194f2de595093acdf1dc7f863955a8",
        "53d54271b1d11f99b7473725447de2225f420b6556189e42f8bbc31b2e5d592d")
ORIGINAL = ("4893b47a9a96ae1e6354cffa160512b7d7e9d3c7",
            "e82970d0bd0c74d61c24e15516099133ed556fa44609c159e953d913a1e4aff5")
READERS = {
    "dallas_forecast.py": "ca1c5e5535f775b53fe495a853584587216b2babddbb16cbaef153e67696400b",
    "dallas_source.py": "151594a96181460868173f60b0aabc865f561156a9037997e3acef6d2dccbc19",
    "dallas_tables.py": "0493c98ca897499351f430a0ff7f32bdaf846affc1a893ac16089f86787f8297",
}
ARTIFACT = ROOT/"docs/DALLAS-COMPLETE-CASE-RESULTS.json"
SOFTWARE = {"python": "3.12.16", "numpy": "2.2.6"}
SEED, DRAWS, CHECK_REFITS = 4856003, 5000, 10
ENDPOINTS = ("C", "H")
GRIDS = ("0.05", "0.01")
EPSILON = 1e-9
NEW_CODE = ("scripts/dallas_complete_case.py", "tests/test_dallas_complete_case.py")


class Stop(ValueError):
    """A failed release gate. Use fixed messages without any private arguments."""


def check(ok, message):
    if not ok:
        raise Stop(message)


def close(x, y, tolerance=EPSILON):
    a, b = np.asarray(x), np.asarray(y)
    check(a.shape == b.shape and np.all(np.abs(a-b) <= tolerance), "Arithmetic checks failed")


def pinned(path, expected):
    raw = path.read_bytes()
    check(sha256(raw).hexdigest() == expected, "Frozen source or protocol changed")
    return raw


def engine():
    pinned(ROOT/"docs/DALLAS-COMPLETE-CASE-PLAN.md", PLAN[1])
    for name, digest in READERS.items():
        pinned(ROOT/"scripts"/name, digest)
    import dallas_forecast as original
    for module in (original, original.source, original.tables):
        check(Path(module.__file__).resolve() == ROOT/"scripts"/(module.__name__+".py"),
              "Unexpected Dallas module")
    for name, (_, digest) in original.PLANS.items():
        pinned(ROOT/"docs"/name, digest)
    check(original.RULES[4] == "bothMeasures" and original.RULES[0] == "persistence" and
          original.HORIZON == 4.5 and original.MODALITIES == ENDPOINTS, "Changed forecast rules")
    return original


def original_gate(f, folder):
    runtime = {"python": platform.python_version(), "numpy": np.__version__}
    check(runtime == SOFTWARE and platform.python_implementation() == "CPython", "Runtime changed")
    raw = pinned(ROOT/"docs/DALLAS-FORECAST-RESULTS.json", ORIGINAL[1])
    prior = json.loads(raw)
    check(prior["software"] == runtime and prior["codeSha256"] == READERS,
          "Original code or runtime drift")
    # The original replay is isolated from the new issue-time pass. No replay arrays are reused.
    check(f.render(f.run(folder)).encode("utf-8") == raw, "Original aggregate did not reproduce")
    return prior


def source_bytes(f, folder, prior):
    s = f.source
    folder = s.storage(folder)
    dictionary = s.metadata(folder)
    s.prior_metadata(folder)
    check(all(dictionary[k]["Units"] == "years" for k in f.tables.ROSTER_FIELDS[1:]), "Timing units changed")
    objects = {key: s.read(folder, key) for key in s.PINS}
    fingerprints = {k: {"bytes": len(v), "sha256": sha256(v).hexdigest()} for k, v in objects.items()}
    check(len(objects) == 9 and fingerprints == prior["source"]["verifiedObjects"],
          "Dallas input inventory changed")
    failure = f.tables.failed_original(objects[s.COGNITION])
    check(failure == prior["originalCheck"] and failure["linkedForecasts"] == "blocked",
          "Original source failure changed")
    return objects


def issue(f, train, evaluation):
    """The two forecasts have no access to wave 3, even to the availability masks."""
    predictions = tuple(f.forecast(train, evaluation, y) for y in range(2))
    for y, pred in enumerate(predictions):
        check(f.verify_point(train, evaluation, y, pred) < EPSILON, "Point check failed")
    return predictions


def prepare(f, files, prior):
    """Rebuild the disjoint history arrays in the original split order."""
    t, s = f.tables, f.source
    groups, roster = t.roster(files[s.ROSTER])
    universe = set(roster)
    check(len(roster) == 464 and tuple(map(len, groups)) == (278, 186) and groups == t.split(universe)
          and set(groups[0]).isdisjoint(groups[1]), "Roster split changed")
    early = {key: {k: row[k] for k in t.ROSTER_FIELDS[1:5]} for key, row in roster.items()}
    del roster
    rows = {}

    def load(waves):
        for key in (s.AMENDED, s.IMAGING):
            new, headings = t.project(files[key], universe, key == s.AMENDED, waves)
            check(not rows.keys() & new.keys() and all(set(table) == universe for table in new.values())
                  and all(prior["inventory"][k] == v for k, v in headings.items()),
                  "Wave linkage or headings changed")
            rows.update(new)

    load((1, 2))
    first, second = (f.read_wave(universe, rows, w) for w in (1, 2))
    development_ids, train, dev_flow = f.history(groups[0], early, first, second)
    ids, evaluation, eval_flow = f.history(groups[1], early, first, second)
    check(len(development_ids) == len(train) == 154 and len(ids) == len(evaluation) == 108 and
          set(development_ids).isdisjoint(ids) and
          prior["allocation"] == {"roster": 464, "development": dev_flow, "evaluation": eval_flow},
          "Eligibility changed")
    predictions = issue(f, train, evaluation)
    load((3,))
    third = f.read_wave(ids, rows, 3)
    check(f.available(ids, 3, rows, third) == prior["coverage"]["evaluationEligibleW3"],
          "Follow-up status changed")
    targets = np.array([[third[i][y][1] for y in range(2)] for i in ids], dtype=np.float64)
    observed = np.isfinite(targets)
    common = observed.all(axis=1)
    ordered = tuple(i for i, keep in zip(ids, common) if keep)
    per_outcome = [tuple(i for i in ids if third[i][y][0] == third[i][1-y][0] == "usable")
                   for y in range(2)]
    check(ordered == per_outcome[0] == per_outcome[1] and len(set(ordered)) == 67 and
          observed.sum(axis=0).tolist() == [74, 69] and common.sum() >= 25,
          "Common follow-up changed")
    return train, evaluation, predictions, targets


def paired(pred, target, common):
    """Return available, common and common-minus-available contrasts along the last axis."""
    check(pred.shape == target.shape+(5,) and target.shape == common.shape and common.dtype == np.bool_
          and np.isfinite(pred).all() and not np.isinf(target).any(), "Invalid paired arrays")
    observed = np.isfinite(target)
    check(not np.any(common & ~observed), "Unobserved common outcome")
    a = np.abs(pred[..., 4]-target)
    b = np.abs(pred[..., 0]-target)

    def effect(mask):
        count = mask.sum(axis=-1)
        check((count > 0).all(), "Empty resampled mask")

        def average(loss):
            return np.where(mask, loss, 0.).sum(axis=-1)/count

        delta = average(a-b)
        close(delta, average(a)-average(b))
        return delta

    full, shared = effect(observed), effect(common)
    result = np.stack((full, shared, shared-full), axis=-1)
    check(np.isfinite(result).all(), "Nonfinite paired contrast")
    return result


def score(predictions, targets):
    check(targets.shape[-1] == len(predictions) == 2, "Expected two outcomes")
    common = np.isfinite(targets).all(axis=-1)
    return np.stack([paired(predictions[y], targets[..., y], common) for y in range(2)], axis=-2)


def intervals(f, train, evaluation, targets, draws=DRAWS, batch=32):
    """Draw one pair of participant vectors per replicate. Batch size never changes the RNG stream."""
    check(draws >= CHECK_REFITS and batch > 0, "Insufficient draws or invalid batch")
    rng = np.random.Generator(np.random.PCG64(SEED))
    results = np.empty((draws, 2, 3))
    for first in range(0, draws, batch):
        n = min(batch, draws-first)
        d = np.empty((n, len(train)), dtype=np.int64)
        e = np.empty((n, len(evaluation)), dtype=np.int64)
        for i in range(n):
            d[i] = rng.integers(len(train), size=len(train), dtype=np.int64)
            e[i] = rng.integers(len(evaluation), size=len(evaluation), dtype=np.int64)
        fit, test = train[d], evaluation[e]
        pred = tuple(f.forecast(fit, test, y) for y in range(2))
        for i in range(min(n, CHECK_REFITS-first)):
            for y in range(2):
                check(f.verify_point(fit[i], test[i], y, pred[y][i]) < EPSILON, "Refit check failed")
        results[first:first+n] = score(pred, targets[e])
    # Only the common contrast and the paired shift receive intervals.
    values = results[:, :, 1:]
    ci = np.quantile(values, [0.025, 0.975], axis=0, method="linear")
    ordered = np.sort(values, axis=0)
    for k, q in enumerate((0.025, 0.975)):
        j, tail = divmod((draws-1)*q, 1)
        close(ci[k], (1-tail)*ordered[int(j)]+tail*ordered[int(j)+1])
    return np.moveaxis(ci, 0, -1)


def tipping(f, pred, target, published):
    """Use all observed scores of this endpoint, including those outside the shared mask."""
    observed = np.isfinite(target)
    n, m = len(target), int((~observed).sum())
    check(0 < m < n and not np.isinf(target).any(), "Tipping requires observed and missing targets")
    total = fsum(abs(a-y)-abs(b-y) for a, b, y in zip(pred[observed, 4], pred[observed, 0], target[observed]))
    width = fsum(abs(a-b) for a, b in zip(pred[~observed, 4], pred[~observed, 0]))
    envelope = [-width/m, width/m]
    bounds = [(total-width)/n, (total+width)/n]
    close(bounds, [(total+m*t)/n for t in envelope])
    close(bounds, f.bounds(pred, target, 4, 0))
    close(bounds, published["fullGroupBounds"], 1e-8)
    close(total/(n-m), published["delta"], 1e-8)
    if abs(total) <= EPSILON:
        status = "observed-tie"
    elif abs(abs(total)-width) <= EPSILON:
        status = "boundary-tie"
    elif abs(total) < width:
        status = "reversal-inside-envelope"
    else:
        status = "direction-preserved"

    def four(value):
        return float(Decimal(str(value)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_EVEN)) or 0.

    return {"averageAtTie": four(-total/m), "missingEnvelope": list(map(four, envelope)),
            "zeroWidth": width == 0., "status": status}


def disclosure(common, ci, published, y):
    """Only one common-effect bin is released. Derive the shift range from that same bin."""
    check(np.isfinite(common) and ci.shape == (2, 2) and np.isfinite(ci).all()
          and (ci[:, 0] <= ci[:, 1]).all(), "Invalid disclosure interval")
    grid = Decimal(GRIDS[y])

    def snap(value, mode):
        return (value/grid).to_integral_value(rounding=mode)*grid

    def outward(values):
        return [float(snap(Decimal(str(x)), mode)) or 0.
                for x, mode in zip(values, (ROUND_FLOOR, ROUND_CEILING))]

    start = snap(Decimal(str(float(common))), ROUND_FLOOR)
    cell = (start, start+grid)
    change = [x-Decimal(str(published)) for x in cell]
    return {"grid": float(grid), "commonRange": [float(v) or 0. for v in cell],
            "shiftRange": outward(change), "commonCI95": outward(ci[0]), "shiftCI95": outward(ci[1])}


def summarize(f, prior, train, evaluation, predictions, targets):
    check(train.shape == (154, 8) and evaluation.shape == (108, 8) and targets.shape == (108, 2),
          "Wrong analysis dimensions")
    counts = np.isfinite(targets).sum(axis=0)
    common = int(np.isfinite(targets).all(axis=1).sum())
    check(counts.tolist() == [74, 69] and common == 67, "Evaluation coverage changed")
    point = score(predictions, targets)
    ci = intervals(f, train, evaluation, targets)
    outcomes = {}
    for y, name in enumerate(ENDPOINTS):
        old = prior["outcomes"][name]
        observed = int(counts[y])
        missing = len(evaluation)-observed
        rows = [r for r in old["contrasts"] if (r["left"], r["right"]) == ("bothMeasures", "persistence")]
        check(len(rows) == 1 and old["observed"] == observed and old["missing"] == missing
              and old["issued"] == len(evaluation), "Published comparison changed")
        reference = rows[0]
        close(point[y, 0], reference["delta"], 1e-8)
        outcomes[name] = {
            "unit": prior["design"]["units"][name], "observed": observed, "missing": missing,
            "publishedDifference": reference["delta"], "publishedBounds": reference["fullGroupBounds"],
            **disclosure(point[y, 1], ci[y], reference["delta"], y),
            "tipping": tipping(f, predictions[y], targets[:, y], reference),
        }
    return {"issued": len(evaluation), "common": common, "outcomes": outcomes}


def code_hashes():
    return {name: sha256((ROOT/name).read_bytes()).hexdigest() for name in NEW_CODE}


def run(folder):
    f = engine()
    code = code_hashes()
    prior = original_gate(f, folder)
    files = source_bytes(f, folder, prior)
    arrays = prepare(f, files, prior)
    summary = summarize(f, prior, *arrays)
    check(code == code_hashes(), "Sensitivity code changed during replay")
    engine()
    source = prior["source"]
    return {
        "schema": "cerebro.dallas-complete-case.v1",
        "protocol": {"revision": PLAN[0], "sha256": PLAN[1]},
        "baseline": {"revision": ORIGINAL[0], "sha256": ORIGINAL[1], "protocols": prior["protocols"],
                     "codeSha256": READERS},
        "software": SOFTWARE, "codeSha256": code,
        "source": {"study": source["study"], "citation": source["citation"], "license": source["license"],
                   "original": source["original"], "correction": source["correction"],
                   "credit": "Dallas Lifespan Brain Study participants and Park DC et al.",
                   "originalLinkedForecasts": "blocked", "verifiedObjects": len(files)},
        "design": {"left": "bothMeasures", "right": "persistence", "direction": "negative favors both measures",
                   "development": len(arrays[0]), "horizonYears": 4.5, "penalty": 10,
                   "bootstrap": {"draws": DRAWS, "seed": SEED, "rng": "PCG64", "unit": "participant",
                                 "pairedAcrossOutcomes": True, "refit": True, "percentiles": [2.5, 97.5],
                                 "interpolation": "linear", "independentlyCheckedRefits": CHECK_REFITS}},
        **summary,
        "precision": "Common effects use one grid cell. Shifts use that cell minus the published difference. "
                     "Shift ranges and bootstrap intervals round outward. Tipping averages use four decimals.",
        "limits": "Retrospective sensitivity in one previously evaluated Dallas cohort. Selective return, "
                  "scanner change, repeated testing, unequal intervals and unknown curation timing limit inference. "
                  "The tipping envelope holds forecasts fixed. No imputation, external validation, multiplicity "
                  "adjustment, equivalence or clinical claim.",
    }


def render(report):
    return json.dumps(report, allow_nan=False, sort_keys=True, indent=2)+"\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, help="owner-only cache used by the original Dallas study")
    parser.add_argument("--verify", action="store_true", help="compare to the released aggregate byte for byte")
    args = parser.parse_args()
    try:
        data = render(run(args.cache)).encode("utf-8")
        if args.verify:
            check(data == ARTIFACT.read_bytes(), "Sensitivity aggregate did not reproduce")
            print("Dallas common follow-up checks passed.")
        else:
            sys.stdout.buffer.write(data)
    except Stop as exc:
        raise SystemExit("Dallas sensitivity withheld. "+str(exc)) from None
    except Exception:
        raise SystemExit("Dallas sensitivity withheld. Check the runtime, original replay and private inputs.") from None


if __name__ == "__main__":
    main()
