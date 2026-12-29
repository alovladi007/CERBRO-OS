"""Review a complete or partial routine browser ledger without running a browser or candidate tests."""
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import qualification_audit as routine
import browser_qualification as browser

ledger = routine.runner
require = ledger.require
SCHEMA = "cerebro-browser-qualification-audit-v1"
COMPATIBLE = ("scripts/qualification.py", "scripts/qualification_resume.py", "scripts/browser_qualification.py")


def discovery(source, commit, tree, archive):
    with routine.candidate_root(source):
        source_pin, stamps = ledger.source_tree(commit, tree, archive)
    for rel in COMPATIBLE:
        require((source/rel).read_bytes() == (HERE.parent/rel).read_bytes())
    catalog = ledger.q.discover(source)
    paths = catalog["groups"]["browser"]
    external = catalog["groups"]["external"]
    # Inventory all test files separately from the classifier, including accidentally hidden scripts.
    found = {p.relative_to(source).as_posix() for p in stamps
             if p.name.endswith("-browser.py") and p.relative_to(source).parts[0] in {"tests", "integrations"}}
    require(0 < len(paths) <= 4096 and len(paths)+len(external) == len(found)
            and set(paths+external) == found and catalog["externalInputs"] == ledger.q.EXTERNAL
            and set(external) == set(ledger.q.EXTERNAL)
            and set(catalog["browserOptions"]) <= set(paths))
    require(all(sha256((source/p).read_bytes()).hexdigest() == catalog["sourceSha256"][p] for p in found))
    candidate = dict(commit=commit, tree=tree, sourceSha256=source_pin, discoverySha256=ledger.digest(catalog))
    return catalog, candidate, stamps


# The writer records all package versions in sorted order. Check active labels independently
# in case a different package shadows a duplicate in a layered installation.
PACKAGES = """
import importlib.metadata as md,sys,json
print(json.dumps([list(sys.version_info[:2]),md.version('playwright'),md.version('numpy')]))
"""


def local_runtime(folder, source, runtime_pin, browser_pin):
    env, path, chromium, stamp = browser.environment(os.environ)
    require(chromium == browser_pin and not path.is_relative_to(source))
    require(not Path(sys.executable).resolve().is_relative_to(source))
    # Use the clean ledger directory, never the candidate, as cwd for the trusted Python probes.
    with routine.candidate_root(folder):
        runtime, tools = ledger.runtime(env)
    require(runtime == runtime_pin)
    tools[path] = stamp
    output = subprocess.check_output([sys.executable, "-B", "-c", PACKAGES], cwd=folder, env=env,
                                     stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
    require(len(output) <= 512)
    python, playwright, numpy = json.loads(output)
    return tools, (python == [3, 12] and playwright == "1.56.0" and numpy == "2.2.6")


def history(state, binding, paths, checkpoint, inspect_tail):
    # A stale head may be useful after eviction, but only its exact prefix can earn credit.
    ledger.validate(state, binding, len(paths), checkpoint)
    all_events = state["events"]
    if any(event.get("status") == "changed" for event in all_events):
        raise RecordedDrift()
    end = len(all_events)
    if state["head"] != checkpoint:
        require(inspect_tail)
        previous, end = ledger.digest(binding), 0
        while previous != checkpoint:
            previous = ledger.digest([previous, all_events[end]])
            end += 1
    events = all_events[:end]
    prefix = dict(binding=binding, head=checkpoint, events=events)
    passed, pending, outcomes, _ = ledger.validate(prefix, binding, len(paths), checkpoint)
    attempts = Counter(e["suite"] for e in events[::2])
    unresolved = set(attempts) - passed - {pending}
    untouched = set(range(len(paths))) - attempts.keys()
    require(len(passed)+len(unresolved)+len(untouched)+int(pending is not None) == len(paths))
    recovered, latest = Counter(), {}
    for start, finish in zip(events[::2], events[1::2]):
        i, outcome = start["suite"], finish["status"]
        latest[i] = outcome
        if i in passed and outcome != "passed":
            recovered[outcome] += 1
    times = [e["elapsedMs"] for e in events[1::2] if e["elapsedMs"] is not None]
    require(all(t < 2**63 for t in times))
    total = sum(attempts.values())
    require(total == sum(outcomes.values()) + int(pending is not None))
    complete = len(passed) == len(paths) and end == len(all_events)
    return dict(suites=len(paths), creditedSuites=len(passed), remainingSuites=len(paths)-len(passed),
                neverAttempted=len(untouched), unresolvedSuites=len(unresolved), pending=int(pending is not None),
                unresolvedOutcomes=dict(Counter(latest[i] for i in unresolved)),
                attempts=total, retries=total-len(attempts), retriedSuites=sum(n>1 for n in attempts.values()),
                outcomes=dict(outcomes), recoveredOutcomes=dict(recovered), timedAttempts=len(times),
                untimedAttempts=total-len(times), measuredAttemptMs=sum(times),
                cleanFirstPass=complete and total == len(paths), neverAttemptedIndices=sorted(untouched),
                unresolvedIndices=sorted(unresolved),
                pendingIndex=pending, checkpointSha256=checkpoint, anchoredLedgerSha256=ledger.digest(prefix),
                unanchoredEvents=len(all_events)-end, unanchoredTailOpen=end < len(all_events) and len(all_events)%2 == 1)


def link_routine(path, expected, candidate, catalog):
    # Bind the externally pinned *summary*, never infer that either original ledger was rechecked.
    require(path.is_absolute() and path.resolve(strict=True) == path)
    before = path.lstat()
    require(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= 65536)
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW), "rb") as stream:
        require(ledger.stamp(before) == ledger.stamp(os.fstat(stream.fileno())))
        raw = stream.read(65537)
        require(len(raw) == before.st_size and ledger.stamp(before) == ledger.stamp(os.fstat(stream.fileno())))
    report = json.loads(raw)
    require(raw == (json.dumps(report, sort_keys=True)+"\n").encode("ascii"))
    require(report.pop("summarySha256") == expected == ledger.digest(report))
    require(report["schema"] == routine.SCHEMA and report["scope"] == "routine-python-and-encoder"
            and report["status"] == "complete" and report["releaseApproved"] is False and report["suitesRerun"] == 0
            and report["candidate"] == candidate and set(report["groups"]) == set(routine.GROUPS)
            and report["auditorSha256"] == sha256((HERE/"qualification_audit.py").read_bytes()).hexdigest())
    for field in ("runtimeSha256", "checkpointSha256"):
        values = {stats[field] for stats in report["groups"].values()}
        require(len(values) == 2 and all(re.fullmatch("[a-f0-9]{64}", v) for v in values))
    for group in routine.GROUPS:
        stats, paths = report["groups"][group], catalog["groups"][group]
        ids = sorted(name for p in paths for name in catalog["methodIds"][p])
        skipped = {name:catalog["optionalMethods"][name] for name in ids if name in catalog["optionalMethods"]}
        require(stats["suites"] == stats["outcomes"]["passed"] == len(paths)
                and stats["declaredMethods"] == len(ids) and stats["permittedSkips"] == len(skipped)
                and stats["routinePasses"] == len(ids)-len(skipped)
                and stats["declaredIdsSha256"] == ledger.digest(ids)
                and stats["permittedSkipsSha256"] == ledger.digest(skipped))
    require(ledger.encode(routine.combined(report["groups"])) == ledger.encode(report["totals"]))
    return ledger.stamp(before)


class RecordedDrift(ValueError):
    """The writer saw a change during a suite, even if a later attempt passed."""


def result(status, **more):
    return dict(schema=SCHEMA, scope="routine-browser-scripts", status=status, releaseApproved=False,
                browserLaunched=False, suitesRerun=0, optionalBranchesCredited=0, externalScriptsCredited=0,
                routineLedgersRechecked=False, **more)


def audit(args):
    stage = "invalid-inputs"
    try:
        source, directory = args.source.absolute(), args.state.absolute()
        require(source == source.resolve(strict=True) and source.is_dir() and not HERE.is_relative_to(source) and
                not source.is_relative_to(directory) and not directory.is_relative_to(source))
        pins = [args.checkpoint_sha256, args.runtime_sha256, args.chromium_sha256]
        require((args.routine_report is None) == (args.routine_summary_sha256 is None))
        if args.routine_report is not None:
            pins.append(args.routine_summary_sha256)
            require(not args.routine_report.is_relative_to(source))
        require(all(re.fullmatch(r"[a-f0-9]{64}", v) and v != "0"*64 for v in pins))
        require(not (args.detached and args.require_bench_packages))
        stage = "private-storage"
        with ledger.private(directory) as fd:
            require(os.listdir(fd) == [ledger.STATE])
            initial = ledger.stamp(os.stat(ledger.STATE, dir_fd=fd, follow_symlinks=False))
            state = ledger.read(fd)
            stage = "candidate-mismatch"
            catalog, candidate, stamps = discovery(source, args.commit, args.tree, args.archive)
            paths = catalog["groups"]["browser"]
            binding = dict(candidate, schema=browser.SCHEMA, runtimeSha256=args.runtime_sha256,
                           chromiumSha256=args.chromium_sha256)
            stage = "history-mismatch"
            coverage = history(state, binding, paths, args.checkpoint_sha256, args.inspect_tail)
            stage = "routine-summary-mismatch"
            if args.routine_report is not None:
                linked = link_routine(args.routine_report, args.routine_summary_sha256, candidate, catalog)
            stage = "runtime-mismatch"
            tools, matches = {}, None
            if not args.detached:
                tools, matches = local_runtime(directory, source, args.runtime_sha256, args.chromium_sha256)
                require(matches or not args.require_bench_packages)
            stage = "evidence-changed"
            with routine.candidate_root(source):
                ledger.unchanged(stamps, args.archive)
                require(ledger.source_tree(args.commit, args.tree, args.archive)[0] == candidate["sourceSha256"])
            require(all(ledger.stamp(path.stat()) == original for path, original in tools.items()))
            if not args.detached:
                require(local_runtime(directory, source, args.runtime_sha256, args.chromium_sha256) == (tools, matches))
            if args.routine_report is not None:
                require(args.routine_report.resolve(strict=True) == args.routine_report and
                        ledger.stamp(args.routine_report.lstat()) == linked)
            require(os.listdir(fd) == [ledger.STATE] and ledger.encode(ledger.read(fd)) == ledger.encode(state)
                    and ledger.stamp(os.stat(ledger.STATE, dir_fd=fd, follow_symlinks=False)) == initial)
        complete = not coverage["remainingSuites"] and not coverage["unanchoredEvents"]
        checked = result("complete" if complete else "partial", candidate=candidate, coverage=coverage,
                         runtimeMode="historical-pins-only" if args.detached else "local-recheck",
                         runtimeSha256=args.runtime_sha256, chromiumSha256=args.chromium_sha256,
                         localBenchPackageVersionsMatch=matches, routineSummarySha256=args.routine_summary_sha256,
                         browserListSha256=ledger.digest(paths), externalScriptsExcluded=len(catalog["externalInputs"]),
                         scriptsWithOptionalBranches=len(catalog["browserOptions"]),
                         auditorSha256=sha256(Path(__file__).read_bytes()).hexdigest())
        return dict(checked, summarySha256=ledger.digest(checked))
    except RecordedDrift:
        return result("hold", reason="recorded-source-or-runtime-change")
    except (Exception, KeyboardInterrupt):
        return result("hold", reason=stage)


def main(argv=None):
    p = routine.Parser(description=__doc__, allow_abbrev=False)
    p.add_argument("source", type=Path)
    p.add_argument("state", type=Path)
    for key in ("commit", "tree", "checkpoint-sha256", "runtime-sha256", "chromium-sha256"):
        p.add_argument("--"+key, required=True)
    for flag in ("archive", "detached", "require-bench-packages", "inspect-tail"):
        p.add_argument("--"+flag, action="store_true")
    p.add_argument("--routine-report", type=Path)
    p.add_argument("--routine-summary-sha256")
    try:
        report = audit(p.parse_args(argv))
    except ValueError:
        report = result("hold", reason="arguments")
    print(json.dumps(report, sort_keys=True))
    return {"complete":0, "partial":2}.get(report["status"], 1)


if __name__ == "__main__":
    sys.exit(main())
