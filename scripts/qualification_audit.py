"""Read two final routine qualification ledgers on one frozen source. Never collect or run candidate tests."""
import argparse
from collections import Counter
from contextlib import contextmanager, ExitStack
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import qualification_resume as runner

SCHEMA = "cerebro-qualification-audit-v1"
GROUPS = ("python", "encoder")
COMPATIBLE = ("scripts/qualification.py", "scripts/qualification_resume.py",
              ".github/workflows/approved-bids-pilot.yml")
SHARED = {"mne":"1.10.2","nibabel":"5.3.2","cryptography":"46.0.3","h5py":"3.15.1","scikit-learn":"1.8.0"}
PROFILES = {
    "python": {**SHARED, "numpy":"2.2.6", "scipy":"1.15.3"},
    "encoder": {**SHARED, "numpy":"2.3.5", "scipy":"1.17.0", "torch":"2.8.0+cpu"},
}


def require(condition):
    if not condition:
        raise ValueError()


@contextmanager
def candidate_root(source):
    # Reuse the trusted operator's Git-tree and stamp checks on the supplied archive.
    # No archived module is imported. Only the serial auditor changes this process-local global.
    previous = runner.ROOT
    runner.ROOT = source
    try:
        yield
    finally:
        runner.ROOT = previous


def discovery(source, commit, tree, archive):
    with candidate_root(source):
        source_hash, stamps = runner.source_tree(commit, tree, archive)
    for item in COMPATIBLE:
        require((source/item).read_bytes() == (HERE.parent/item).read_bytes())
    catalog = runner.q.discover(source)
    paths = [path for group in GROUPS for path in catalog["groups"][group]]
    require(len(paths) == len(set(paths)) and set(paths) == set(catalog["methodIds"]) ==
            set(catalog["declaredMethods"]))
    ids = [name for path in paths for name in catalog["methodIds"][path]]
    require(len(ids) == len(set(ids)) and set(catalog["optionalMethods"]) < set(ids))
    for path in paths:
        declared = catalog["methodIds"][path]
        require(len(declared) == catalog["declaredMethods"][path] and
                set(declared) - catalog["optionalMethods"].keys())
    return catalog, {"commit":commit, "tree":tree, "sourceSha256":source_hash,
                     "discoverySha256":runner.digest(catalog)}, stamps


# Run in the operator's original child environment, outside the candidate checkout.
# metadata.version resolves the first active distribution, important in layered environments.
PROBE = """
import importlib.metadata as md, json, os, sys
from pathlib import Path
pins = json.loads(sys.argv[2])
if sys.version_info[:2] != (3,12) or any(md.version(name) != v for name,v in pins.items()):
    sys.exit(3)
sys.path.insert(0, sys.argv[1])
import qualification_resume as qr
qr.ROOT = Path.cwd()
identity, tools = qr.runtime(qr.q.child_env(sys.argv[3], os.environ))
if not all(qr.stamp(path.stat()) == original for path,original in tools.items()):
    sys.exit(4)
print(identity)
"""


def profile(group, executable, directory, source):
    require(executable.is_absolute() and executable.is_file() and os.access(executable, os.X_OK))
    require(not executable.is_relative_to(source) and not executable.resolve(strict=True).is_relative_to(source))
    env = runner.q.child_env(group, os.environ)
    # Preserve the invoked venv path even if two installations link the same base executable.
    args = [str(executable), "-B", "-c", PROBE, str(HERE), json.dumps(PROFILES[group]), group]
    raw = subprocess.check_output(args, cwd=directory, env=env, stdin=subprocess.DEVNULL,
                                  stderr=subprocess.DEVNULL, timeout=150)
    require(re.fullmatch(b"[0-9a-f]{64}\n", raw))
    return raw.decode().strip()


def group_record(group, state, head, catalog, candidate, runtime):
    paths = catalog["groups"][group]
    binding = dict(candidate, schema=runner.SCHEMA, group=group, runtimeSha256=runtime)
    require(state["head"] == head)
    passed, pending, outcomes, _ = runner.validate(state, binding, len(paths), head)
    require(pending is None and passed == set(range(len(paths))) and outcomes["passed"] == len(paths))
    starts, finishes = state["events"][::2], state["events"][1::2]
    attempts = Counter(e["suite"] for e in starts)
    require(len(starts) == len(finishes) == sum(outcomes.values()))
    timings = [e["elapsedMs"] for e in finishes if e["elapsedMs"] is not None]
    declared = sorted(name for path in paths for name in catalog["methodIds"][path])
    skips = {name:catalog["optionalMethods"][name] for name in declared if name in catalog["optionalMethods"]}
    return {"suites":len(paths), "declaredMethods":len(declared), "permittedSkips":len(skips),
            "routinePasses":len(declared)-len(skips), "attempts":len(starts),
            "retries":len(starts)-len(paths), "retriedSuites":sum(n>1 for n in attempts.values()),
            "outcomes":dict(outcomes), "timedAttempts":len(timings), "untimedAttempts":len(starts)-len(timings),
            "measuredAttemptMs":sum(timings), "checkpointSha256":head, "ledgerSha256":runner.digest(state),
            "runtimeSha256":runtime, "declaredIdsSha256":runner.digest(declared),
            "permittedSkipsSha256":runner.digest(skips)}


def combined(groups):
    fields = ("suites", "declaredMethods", "permittedSkips", "routinePasses", "attempts", "retries",
              "retriedSuites", "timedAttempts", "untimedAttempts", "measuredAttemptMs")
    totals = {name:sum(groups[group][name] for group in GROUPS) for name in fields}
    totals["outcomes"] = dict(Counter(groups["python"]["outcomes"]) + Counter(groups["encoder"]["outcomes"]))
    totals["cleanFirstPass"] = totals["retries"] == 0
    return totals


def result(status, **details):
    return {"schema":SCHEMA, "status":status, "scope":"routine-python-and-encoder",
            "releaseApproved":False, "suitesRerun":0, **details}


def audit(args):
    stage = "invalid-inputs"
    try:
        source = args.source.absolute()
        require(source == source.resolve(strict=True) and source.is_dir())
        directories = {k:getattr(args, k+"_state").absolute() for k in GROUPS}
        checkpoints = {k:getattr(args,k+"_checkpoint_sha256") for k in GROUPS}
        require(len(set(checkpoints.values())) == 2 and
                all(re.fullmatch("[0-9a-f]{64}", v) for v in checkpoints.values()))
        require(len(set(directories.values())) == 2)
        require(all(not p.is_relative_to(source) and not source.is_relative_to(p) for p in directories.values()))
        states, folders, groups = {}, {}, {}
        with ExitStack() as locks:
            for group in GROUPS:
                stage = group+"-storage"
                folder = folders[group] = locks.enter_context(runner.private(directories[group]))
                require(os.listdir(folder) == [runner.STATE])
                states[group] = runner.read(folder)
                require(states[group]["head"] == checkpoints[group])
            stage = "candidate-mismatch"
            catalog, candidate, stamps = discovery(source, args.commit, args.tree, args.archive)
            for group in GROUPS:
                stage = group+"-runtime"
                runtime = profile(group, getattr(args,group), directories[group], source)
                require(runtime == states[group]["binding"]["runtimeSha256"])
                stage = group+"-history"
                groups[group] = group_record(group, states[group], checkpoints[group], catalog, candidate, runtime)
            stage = "evidence-changed"
            require(groups["python"]["runtimeSha256"] != groups["encoder"]["runtimeSha256"])
            with candidate_root(source):
                runner.unchanged(stamps, args.archive)
                require(runner.source_tree(args.commit, args.tree, args.archive)[0] == candidate["sourceSha256"])
            for group, folder in folders.items():
                require(os.listdir(folder) == [runner.STATE] and
                        runner.digest(runner.read(folder)) == groups[group]["ledgerSha256"])
        summary = result("complete", candidate=candidate, groups=groups, totals=combined(groups),
                         auditorSha256=sha256(Path(__file__).read_bytes()).hexdigest())
        return dict(summary, summarySha256=runner.digest(summary))
    except (Exception, KeyboardInterrupt):
        return result("hold", reason=stage)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError()


def main(argv=None):
    parser = Parser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--archive", action="store_true")
    parser.add_argument("--commit", required=True)
    parser.add_argument("--tree", required=True)
    for group in GROUPS:
        parser.add_argument("--"+group, required=True, type=Path)
        parser.add_argument("--"+group+"-state", required=True, type=Path)
        parser.add_argument("--"+group+"-checkpoint-sha256", required=True)
    try:
        report = audit(parser.parse_args(argv))
    except ValueError:
        report = result("hold", reason="arguments")
    print(json.dumps(report, sort_keys=True))
    return int(report["status"] != "complete")


if __name__ == "__main__":
    sys.exit(main())
