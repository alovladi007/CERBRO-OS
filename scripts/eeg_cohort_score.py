"""Recheck all development gates and evaluate one fully available local EEG cohort."""
import argparse
from hashlib import sha256
import json
from math import isclose, isfinite
import os
from pathlib import Path
import resource
import sys
from time import monotonic
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
PLAN = "199775aeb1a9c746ccc233c68c9819dbe658871c"
PINS = {
    "docs/EEG-COHORT-REPLAY-PLAN.md": "2303fcaf9bc6b8d08a249639a1bb8eda2c8190e80e2a4818d5e4d9878edb6095",
    "scripts/eeg_development_join.py": "c018e72e5eec96873dcc6511c7966aae5c151c9d5e3aa7e256501eceab36db6a",
    "scripts/eeg_reference_replay.py": "c9b3d3803a9f1b9bb9bb445458db15d324cc8a46776ecbae148921522d10d9d5",
    "scripts/eeg_encoder_score.py": "d3e08be4b45c1c88e3eed9c591832dcb49654726a50b4689ecc519ef78b02cb8",
    "scripts/encoder_pairs.py": "84385222ed451e70b0ae48710ac8a16dad4d9e821a30d3222bdd41066f07e32d",
    "scripts/cho_fetch.py": "477c0ae1071a25e642667f75da127b49769aed6048364a59c765f95db82feb55",
    "scripts/cho_study.py": "f3578ffa41a548f1cd3bf5ec923f09bfc6ae3364bbbdda8d25e3d54217a00c46",
    "scripts/eeg_transfer.py": "ed8c060705a9939ccccaeb73622ddaf3ca6fe71eab854552589a550ef9ce28e6",
}
DESIGN = {"source": (43, 1918), "graz": (9, 2346), "cho": (50, 9676)}


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def digest(path):
    check(path.is_file() and not path.is_symlink(), "Invalid implementation file")
    return sha256(path.read_bytes()).hexdigest()


def locked():
    for name, expected in PINS.items():
        check(digest(ROOT/name) == expected, "Scoring implementation changed")
    return dict(plan=PLAN, inputs=PINS, supervisor=digest(Path(__file__)))


def verify_receipts(first, second):
    import eeg_restart_rehearsal as prior
    a, b = (prior.read_report(f) for f in (first, second))
    check(not first.samefile(second) and first.read_bytes() == second.read_bytes() and
          a == b and a["schema"] == "cerebro-development-join-v1" and a["epochs"] == 4000 and
          a["pairsByFold"] == [10]*5 and a["verified"] == {"pre":50, "post":50} and
          a["evaluatedTestPeople"] == 0, "Two consistent complete development reports required")
    return a


def check_comparator(actual, expected):
    for key in ("above", "below", "tied", "confusion"):
        check(actual[key] == expected[key], "Spatial count mismatch")
    for key in ("balancedAccuracy", "bootstrap95"):
        x = [actual[key]] if key == "balancedAccuracy" else actual[key]
        y = [expected[key]] if key == "balancedAccuracy" else expected[key]
        check(len(x) == len(y) and all(type(i) in (float, int) and isfinite(i) and
              isclose(i, j, abs_tol=1e-12, rel_tol=0) for i,j in zip(x,y)), "Spatial estimate mismatch")


def approved_reference(cohort, scorer):
    import eeg_reference_replay as refs
    raw = refs.main_files()
    transfer, cho = json.loads(raw["transfer"]), json.loads(raw["cho"])
    check(transfer["protocol"] == scorer.eeg.PROTOCOL and cho["protocol"] == scorer.cho.PROTOCOL,
          "Wrong reference protocol")
    for path in (scorer.eeg.graz_fetch.LOCK, scorer.cho.cho_fetch.LOCK):
        report = transfer if path == scorer.eeg.graz_fetch.LOCK else cho
        check(digest(path) == report["sha256"][path.name], "External manifest changed")
    expected = {"source":transfer["sourceTest"], "graz":transfer["external"], "cho":cho["external"]}[cohort]
    check((expected["participants"], expected["trials"]) == DESIGN[cohort], "Reference population mismatch")
    return expected, refs.published()["main"]


def aligned(held, original):
    import numpy as np

    def key(rows):
        return sha256(np.array([r["post"] for r in rows]).tobytes()).digest()
    by_hash = {key(p):p for p in held}
    check(len(by_hash) == len(held) == len(original), "Ambiguous source participants")
    keys = [key(p) for p in original]
    check(len(set(keys)) == len(keys) and by_hash.keys() == set(keys), "Source alignment changed")
    return [by_hash[k] for k in keys]


def transfer_indices(held, ordered):
    # The same row groups are passed by reference through aligned(). Reorder the
    # spatial matrices for the original transfer interval without moving encoder trials.
    where = {id(group):i for i,group in enumerate(ordered)}
    check(len(held) == len(ordered) == len(where) and {id(g) for g in held} == where.keys(),
          "Non-bijective comparator order")
    return [where[id(group)] for group in held]


def spatial_summary(eeg, spatial, order):
    import numpy as np
    check(len(order) == len(spatial) and sorted(order) == list(range(len(order))),
          "Invalid spatial reference permutation")
    values = eeg.accuracy(spatial[order])
    draws = np.random.default_rng(742).integers(len(values), size=(10000, len(values)))
    return dict(balancedAccuracy=float(values.mean()), bootstrap95=eeg.mi.interval(values, draws),
                above=int((values > .5+1e-12).sum()), below=int((values < .5-1e-12).sum()),
                tied=int((abs(values-.5) <= 1e-12).sum()), confusion=spatial.sum(axis=0).tolist())


def load_group(scorer, cohort, phys, external):
    eeg = scorer.eeg
    with patch.object(eeg.source, "verified", scorer.packed_imagery.recording):
        train, held = eeg.physionet(scorer.private(phys))
        if cohort == "source":
            original = scorer.enc.phys(phys, False)
            ordered = aligned(held, original)
            return train, ordered, original, transfer_indices(held, ordered)
    if cohort == "graz":
        days, _ = eeg.graz(scorer.private(external))
        return train, [a+b for a,b in zip(days["T"], days["E"], strict=True)], scorer.graz(external), list(range(9))
    check(cohort == "cho", "Unknown study")
    ref, _ = scorer.cho.cohort(scorer.private(external))
    return train, ref, scorer.cho_groups(external), list(range(50))


def analyze(scorer, models, cohort, expected, phys, external):
    import encoder_pairs
    eeg = scorer.eeg
    train, ref, people, order = load_group(scorer, cohort, phys, external)
    check((len(ref), sum(map(len, ref))) == DESIGN[cohort], "Incomplete evaluation group")
    spatial = eeg.assess(train, ref, ("spatial",))["spatial"]
    check(spatial.sum(axis=0).tolist() == expected["models"]["spatial"]["confusion"],
          "Original spatial baseline changed")
    import eeg_reference_replay as refs
    encoder_reference = refs.module("encoder-evaluation")["studies"][cohort]["models"]["spatial"]
    check_comparator(spatial_summary(eeg, spatial, order), expected["models"]["spatial"])
    check_comparator(spatial_summary(eeg, spatial, list(range(len(ref)))), encoder_reference)
    col = eeg.column
    calls = eeg.decode(col(train, "spatial"), col(train, "label"), col(ref, "spatial"))
    del train
    predictions = scorer.predict(people, ref, models)
    result = scorer.summarize(ref, predictions, spatial)
    check_comparator(result["models"]["spatial"], encoder_reference)
    joint = encoder_pairs.verify(ref, predictions, calls, result)
    return result, joint


def evaluate(args):
    signature = locked()
    import eeg_development_join as development
    import eeg_restart_rehearsal as prior
    receipt = verify_receipts(args.first_join, args.second_join)
    # Repeat both loss readers, all source/selection checks and pre-6100 comparison.
    # This also sets the single-thread deterministic PyTorch runtime exactly once.
    current = development.join(args.training, args.root, args.rehearsal, args.joined, verify=True)
    check(current == receipt, "Joined evidence no longer reproduces")
    import eeg_encoder_score as scorer
    import eeg_continue
    expected, references = approved_reference(args.cohort, scorer)
    with eeg_continue.lease(args.joined):
        check(development.fingerprint([args.joined]) == current["archiveSetSha256"], "Selection changed")
        models, replay = scorer.validation_replay.replay(args.joined, args.training, mapped=True)
        check(replay["complete"] and replay["verified"] == current["verified"] and
              replay["pairedByFold"] == current["pairsByFold"] and
              replay["maxAbsoluteError"] == current["torchReplay"]["maxAbsoluteError"] and
              replay["trainingSha256"] == prior.PIN, "Selection could not be verified")
        outcome, joint = analyze(scorer, models, args.cohort, expected, args.phys, args.external)
        check(development.fingerprint([args.joined]) == current["archiveSetSha256"] and
              locked() == signature and current == verify_receipts(args.first_join, args.second_join),
              "Final verification failed")
    return dict(schema="cerebro-single-cohort-v1", implementation=signature, cohort=args.cohort,
                protocol=scorer.enc.PROTOCOL, training=scorer.enc.identity(), fits=100, pairedStarts=50,
                developmentSha256=prior.PIN, archiveSetSha256=current["archiveSetSha256"],
                developmentReportSha256=digest(args.first_join), referenceSha256=references,
                study=outcome, joint=joint, resamples=10000, seed=742,
                limitations="Repeated directional-cue study with known historical results. "
                            "Intervals condition on the fitted models. No clinical or device validation.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cohort", choices=DESIGN)
    for name in ("training", "root", "rehearsal", "joined", "first_join", "second_join", "phys", "attempt"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--external", type=Path)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    check((args.cohort == "source") == (args.external is None), "External path required only for external studies")
    check(sys.platform.startswith("linux") and sys.flags.isolated and sys.dont_write_bytecode and
          len(os.sched_getaffinity(0)) == 1, "Pin one logical CPU and use python -I -B")
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0,0))
    for key in ("OMP_NUM_THREADS","OPENBLAS_NUM_THREADS","MKL_NUM_THREADS","NUMEXPR_NUM_THREADS",
                "BLIS_NUM_THREADS","VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"

    def offline(event, _args):
        if event in {"socket.connect","socket.sendto","socket.getaddrinfo","socket.bind"}:
            raise PermissionError("Local scoring only")

    sys.addaudithook(offline)
    import eeg_restart_rehearsal as prior
    prior.private(args.attempt.parent)
    path = args.attempt
    check(not path.is_symlink() and path.exists() == args.verify, "Use a fresh receipt or verify an existing one")
    if args.verify:
        before = prior.read_report(path)
    start = monotonic()
    result = evaluate(args)
    usage = resource.getrusage(resource.RUSAGE_SELF)
    timing = dict(elapsedMillis=round((monotonic()-start)*1000), peakKiB=usage.ru_maxrss,
                  cpuMillis=round(1000*(usage.ru_utime+usage.ru_stime)))
    if args.verify:
        check(before == result and before == prior.read_report(path) and
              path.read_bytes() == (json.dumps(result, sort_keys=True, allow_nan=False, indent=2)+"\n").encode(),
              "Repeated evaluation differs")
        print(json.dumps(result, allow_nan=False, indent=2, sort_keys=True))
    else:
        prior.write_new(path, result)
    print(json.dumps(dict(cohort=args.cohort, repeated=args.verify, **timing)), file=sys.stderr)


if __name__ == "__main__":
    main()
