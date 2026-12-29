"""Participant-weighted probability checks on the separately reproduced source study.

The original scoring process must already have issued two identical receipts.
Observe its complete replay in memory. No model files or predictions are exported.
"""
import argparse
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import resource
import sys
from unittest.mock import patch

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent))
PROTOCOL = "fc59f93d1fe91f8423ac973f97b6f16d49661796"
PLAN = "docs/EEG-PROBABILITY-PLAN.md"
PINS = {PLAN: "72fe3c95c6691065bc9983836f92c1e473446e3e6a3632796102ec02b1827e38",
        "scripts/eeg_cohort_score.py": "c0599e30a134796125673a6c404a44df95c88cc9f7a8341bf643ca4f346db4f1",
        "scripts/eeg_training_cache.py": "24f7837e6b67b9bd502f9893efff157de92093ab72afe4b4162aabc52a212fb1",
        "scripts/eeg_restart_rehearsal.py": "96e4d01ec27a9184655d2a8a41708394d330f76436ad1287a550b03ff4595adb"}
FILES = tuple(pattern.format(name) for pattern in ("scripts/{}.py", "tests/test_{}.py")
              for name in ("eeg_probability_replay", "eeg_probability_scores", "eeg_band_power", "eeg_ensemble_size"))
THREADS = ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")


def require(ok, message="Evidence mismatch"):
    if not ok:
        raise ValueError(message)


def raw(obj):
    return (json.dumps(obj, allow_nan=False, sort_keys=True, indent=2)+"\n").encode()


def digest(data):
    return sha256(data).hexdigest()


def lock():
    hashes = {}
    for name in tuple(PINS)+FILES:
        path = ROOT/name
        require(path.resolve(strict=True) == path and path.is_file() and path.stat().st_size < 150000,
                "Invalid method")
        hashes[name] = digest(path.read_bytes())
        require(name not in PINS or hashes[name] == PINS[name], "Rebuild or plan changed")
    return hashes, digest(json.dumps(hashes, separators=(",", ":"), sort_keys=True).encode("ascii"))


def frozen(args, prior, scorer):
    # Restrict receipt paths to owner-only files. Two names for a single
    # inode do not provide two independent process outputs.
    expected = {}
    for key, a, b in (("join", args.first_join, args.second_join),
                      ("source", args.first_score, args.second_score)):
        va = prior.read_report(a)
        vb = prior.read_report(b)
        require(not a.samefile(b) and va == vb and raw(va) == a.read_bytes() == b.read_bytes(),
                "Two matching canonical receipts required")
        expected[key] = va
    join, source = expected["join"], expected["source"]
    require(scorer.verify_receipts(args.first_join, args.second_join) == join
            and join["developmentPeople"] == 60 and join["developmentTrials"] == 2692
            and join["pairs"] == 50 and join["pre6100"]["identicalTensors"] == 21, "Incomplete development")
    require(source["schema"] == "cerebro-single-cohort-v1" and source["cohort"] == "source"
            and source["implementation"] == scorer.locked() and source["pairedStarts"] == 50 and source["fits"] == 100
            and source["study"]["participants"] == 43 and source["study"]["trials"] == 1918
            and source["developmentReportSha256"] == digest(raw(join))
            and source["developmentSha256"] == prior.PIN and source["archiveSetSha256"] == join["archiveSetSha256"],
            "Source receipt is incomplete or unrelated")
    return join, source


def capture(people, reference, predictions):
    """Take a bounded copy only of aligned windows needed by the comparator."""
    import numpy as np

    require(len(reference) == len(people) == 43 and sum(map(len, reference)) == 1918)
    require(set(predictions) == {"pre", "post"} and
            all(a.shape == (50, 1918) and a.dtype == np.float64 and np.isfinite(a).all() and
                a.min() >= 0 and a.max() <= 1 for a in predictions.values()), "Unexpected probabilities")
    owners = np.repeat(np.arange(43), list(map(len, reference)))
    labels = np.empty(1918, dtype=np.int64)
    signals = np.empty((1918, 10, 320), dtype=np.float32)
    at = 0
    for person, ref in zip(people, reference, strict=True):
        require(len(person) == len(ref) and {r["label"] for r in ref} == {-1, 1}, "Invalid participant")
        for observed, fixed in zip(person, ref, strict=True):
            require(observed["label"] == fixed["label"] and np.array_equal(observed["post"], fixed["post"]),
                    "Trial alignment changed")
            x = observed["after"]
            require(x.shape == (10, 320) and x.dtype == np.float32 and np.isfinite(x).all()
                    and np.max(np.abs(x)) <= 8, "Invalid signal")
            signals[at] = x
            labels[at] = int(fixed["label"] == 1)
            at += 1
    require(at == 1918)
    # Copy only ~1.5 MiB of probabilities to keep later summaries independent.
    return signals, labels, owners, {key: value.copy() for key, value in predictions.items()}


def observe(args, scorer, operator, source):
    observed, predict = [], operator.predict

    def record(people, ref, models):
        require(not observed, "More than one evaluation")
        predictions = predict(people, ref, models)
        observed.append(capture(people, ref, predictions))
        return predictions

    with patch.object(operator, "predict", record):
        repeated = scorer.evaluate(args)
    require(raw(repeated) == raw(source) and len(observed) == 1, "Source replay differs")
    return observed.pop()


def validate_labels(labels, owners, probabilities, study):
    """Recover reference confusion and per-person balanced scores independently."""
    import numpy as np

    n = study["participants"]
    require(len(labels) == study["trials"] and np.array_equal(np.unique(owners), np.arange(n)))
    output = {}
    for window in ("pre", "post"):
        p = probabilities[window]
        values = p.mean(axis=0)
        exact = np.array([math.fsum(column)/50 for column in p.T])
        require(np.allclose(values, exact, rtol=0, atol=1e-12) and np.array_equal(values >= .5, exact >= .5))
        call = (values >= .5).astype(np.int64)
        rows = np.bincount(2*labels+call, minlength=4).reshape(2, 2)
        reference = study["models"][window]
        require(rows.tolist() == reference["confusion"], "Wrong calls")
        sides = 2*owners+labels
        counts = np.bincount(sides, minlength=2*n)
        require(counts.min() > 0)
        rate = np.bincount(sides, weights=(call == labels), minlength=2*n)/counts
        require(abs(float(rate.mean())-reference["balancedAccuracy"]) <= 1e-12, "Wrong participant scores")
        output[window] = values
    return output


def compare(train, sample, original):
    import numpy as np
    import eeg_band_power as band
    import eeg_probability_scores as scoring
    import eeg_ensemble_size as subsets

    signals, labels, owners, predictions = sample
    probabilities = validate_labels(labels, owners, predictions, original["study"])
    require(train["post"].shape == (2692, 1, 10, 320) and train["y"].shape == (2692,) and
            np.array_equal(np.unique(train["ids"]), np.arange(60)), "Development support")
    probabilities["band"], verification = band.predict(train["post"][:, 0], train["y"].astype(np.int64), signals)
    require(set(verification) == {"featureMax", "probabilityMax", "gradientMax", "iterations", "constantFeatures"}
            and all(0 <= verification[k] <= 1e-7 for k in ("featureMax", "probabilityMax", "gradientMax")),
            "Band baseline disagreement")
    result = scoring.summarize(probabilities, labels, owners)
    require(0 <= result["checkMax"] <= 1e-12, "Summary checks differ")
    sizes, error, brier = [1, 2, 5, 10], {}, {}
    for window in ("pre", "post"):
        losses, peak = subsets.audit(predictions[window], labels, owners)
        require(losses.shape == (4, original["study"]["participants"]) and np.isfinite(losses).all() and 0 <= peak <= 1e-12
                and np.max(np.diff(losses, axis=0)) <= 1e-12, "Start-size checks differ")
        per_person = np.bincount(owners, weights=(probabilities[window]-labels)**2)/np.bincount(owners)
        require(np.max(np.abs(per_person-losses[-1])) <= 1e-12)
        brier[window], error[window] = losses.mean(axis=1).tolist(), peak
        require(abs(brier[window][-1]-result["models"][window]["brier"]) <= 1e-12)
    return dict(**result, bandChecks=verification, ensemble=dict(sizes=sizes, subsets=[10, 45, 252, 1],
                                                               expected=brier, checkMax=error))


def analyze(args):
    hashes, method = lock()
    require(method == args.code_sha256, "Review the method commitment")
    import eeg_restart_rehearsal as prior
    import eeg_cohort_score as scorer
    join, source = frozen(args, prior, scorer)
    import eeg_encoder_score as operator
    import eeg_training_cache as cache
    # Original scorer rechecks the complete join before opening the holdout.
    sample = observe(args, scorer, operator, source)
    arrays = cache.load(args.training, mapped=True)
    report = compare(arrays, sample, source)
    require(cache.digest(arrays) == prior.PIN and frozen(args, prior, scorer) == (join, source)
            and lock() == (hashes, method), "Changed inputs")
    return dict(schema="cerebro-eeg-probability-v1", protocol=PROTOCOL, methodSha256=method, files=hashes,
                developmentReportSha256=digest(raw(join)), sourceReportSha256=digest(raw(source)),
                windowFits=50, participants=43, trials=1918, developmentPeople=60, developmentTrials=2692,
                seed=742, resamples=10000, neutral=.25, **report)


def main():
    if sys.argv[1:] == ["lock"]:
        print(lock()[1])
        return
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    for key in ("training", "root", "rehearsal", "joined", "first_join", "second_join",
                "phys", "first_score", "second_score"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--code-sha256", required=True)
    parser.set_defaults(cohort="source", external=None)
    args = parser.parse_args()
    require(sys.platform == "linux" and sys.flags.isolated and sys.dont_write_bytecode and
            len(os.sched_getaffinity(0)) == 1, "Use one CPU, python -I -B")
    for name in THREADS:
        os.environ[name] = "1"
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    blocked = []

    def offline(event, _args):
        if event in {"socket.connect", "socket.sendto", "socket.getaddrinfo", "socket.bind"}:
            blocked.append(True)
            raise PermissionError("Local scoring only")

    sys.addaudithook(offline)
    report = raw(analyze(args))
    require(not blocked and len(report) <= 32768, "Output held")
    sys.stdout.buffer.write(report)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("No result. Check method, receipts, environment and replay diagnostics.")
