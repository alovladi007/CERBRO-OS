"""One Node file per process, strict TAP evidence, serial resumable history on a frozen source."""
from collections import Counter
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import qualification_audit as audit
import node_tap as tap

ledger = audit.runner
require = ledger.require
SCHEMA = "cerebro-node-qualification-v1"
RESULTS = {"passed", "invalid-tap", "failed", "timeout", "interrupted", "time-limit",
           "output-limit", "launch-error", "changed"}
WALKING = "b46971b01a220b3a539a8a07cb77275a06031aea85e6bf6efda38b0c9d0e7b1a"
MARKERS = {
    "accounts": ("PostgreSQL storage", "PostgreSQL team publication review binds"),
    "restore-inventory": ("disposable PostgreSQL restores detect stale identities",),
    "replay-accounting": ("monitor reaps cancellation",),
    "replay-accounting-postgres": ("PostgreSQL replay costs reconcile",),
    "replay-readiness": ("queue comparison binds exact local pins",),
    "replay-readiness-postgres": ("PostgreSQL queue check with five column grants",),
    "team-replay-drill": ("disposable PG with a restricted worker",),
    "static-rollback": ("Both approved snapshots promote and roll back",),
    "offline-install": ("upgrade from the pinned 1.61.0 static tree",),
    "phantom-steps": ("the original Walking file independently reproduces step and specificity counts",),
    "phantom-shift": ("optional independent scalar replay on the actual 30-second Walking segment",),
}
PG = {"accounts", "restore-inventory", "replay-accounting-postgres",
      "replay-readiness-postgres", "team-replay-drill"}
STATIC = {"static-rollback", "offline-install"}
WALKING_SUITES = {"phantom-shift", "phantom-steps"}


def gated(source, paths):
    result = {}
    for i, path in enumerate(paths):
        name = Path(path).name.removesuffix(".test.mjs")
        text = (source/path).read_text(encoding="utf-8")
        # A new direct fixture caller needs a coverage marker and explicit admission rule.
        require(not re.search(r"""(?:from\s*|import\s*(?:\(\s*)?)['"][^'"]*postgres-fixture\.mjs""", text)
                or name in PG)
        read_key = r"""process\.env(?:\.|\[\s*['"])"""
        require(not re.search(read_key+"CEREBRO_STATIC_REHEARSAL", text) or name in STATIC)
        require(not re.search(read_key+"PHANTOM_NPZ", text) or name in WALKING_SUITES)
        if name in PG:
            result[i] = "postgres"
        elif name in STATIC:
            result[i] = "static"
        elif name in WALKING_SUITES:
            result[i] = "walking"
    return result


def fingerprint(path, tools, limit, executable=False):
    require(path.is_absolute() and path.resolve(strict=True) == path)
    info = path.stat()
    require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= limit)
    if executable:
        require(os.access(path, os.X_OK) and not info.st_mode & 0o022)
    with path.open("rb") as file:
        value = ledger.sha256_stream(file)
    tools[path] = ledger.stamp(info)
    require(ledger.stamp(path.lstat()) == tools[path])
    return value


def dependencies(root, tools):
    # Node ESM resolves an ancestor node_modules. Keep it out of the immutable candidate.
    base = root.parent/"node_modules"
    require(base.resolve(strict=True) == base and base.is_dir())
    lock = json.loads((root/"package-lock.json").read_bytes())["packages"]
    require("node_modules/pg" in lock)
    for key, entry in lock.items():
        if not key:
            continue
        require(key.startswith("node_modules/") and ".." not in Path(key).parts)
        file = root.parent/key/"package.json"
        require(file.resolve(strict=True) == file and file.stat().st_size <= 128*1024)
        require(json.loads(file.read_bytes())["version"] == entry["version"])
    pins, size = {}, 0
    def entries(folder, depth=0):
        require(depth <= 24)
        yield folder
        with os.scandir(folder) as items:
            for item in items:
                if item.is_dir(follow_symlinks=False):
                    yield from entries(Path(item.path), depth+1)
                else:
                    yield Path(item.path)

    for path in entries(base):
        info = path.lstat()
        require(len(pins) < 2048 and not path.is_symlink())
        key = path.relative_to(root.parent).as_posix()
        if path.is_dir():
            tools[path] = ledger.stamp(info)
            pins[key] = "directory"
        else:
            size += info.st_size
            require(size <= 32*ledger.MIB and stat.S_ISREG(info.st_mode))
            if info.st_size:
                pins[key] = fingerprint(path, tools, 8*ledger.MIB)
            else:
                tools[path] = ledger.stamp(info)
                pins[key] = "empty-file"
    return ledger.digest(pins)


def runtime(args, source):
    env = ledger.q.child_env("node", os.environ)
    env.update(REPLAY_PYTHON=sys.executable, PYTHON=sys.executable, MALLOC_ARENA_MAX="2", UV_THREADPOOL_SIZE="1",
               GIT_NO_LAZY_FETCH="1", GIT_NO_REPLACE_OBJECTS="1", GIT_TERMINAL_PROMPT="0",
               GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
    node = Path(shutil.which("node", path=env["PATH"])).resolve(strict=True)
    require(not node.is_relative_to(source) and not Path(sys.executable).resolve().is_relative_to(source))
    version = subprocess.check_output([node, "--version"], env=env, cwd=HERE, timeout=10,
                                      stderr=subprocess.DEVNULL).decode("ascii").strip()
    require(re.fullmatch(r"v(?:20|22|24)\.[0-9]+\.[0-9]+", version))
    # The package probe never executes a candidate Python module.
    profile, tools = ledger.runtime(env)
    variants, extra = {}, {}
    require(not args.postgres_tcp or args.postgres_bin)
    if args.postgres_bin:
        folder = args.postgres_bin
        require(not folder.is_relative_to(source))
        pins = {name:fingerprint(folder/name, tools, 256*ledger.MIB, True)
                for name in ("postgres", "initdb", "pg_ctl", "pg_dump", "pg_restore")}
        variants["postgres"] = dict(POSTGRES_TEST_BIN=str(folder), POSTGRES_TEST_TCP=str(int(args.postgres_tcp)))
        extra.update(postgres=pins, npmTree=dependencies(source, tools))
    if args.static_rehearsal:
        require(not args.archive)
        variants["static"] = {"CEREBRO_STATIC_REHEARSAL":"1"}
    if args.walking_npz:
        file = args.walking_npz
        require(file.is_absolute() and file.resolve(strict=True) == file and
                not file.is_relative_to(source) and file.stat().st_size == 2256426)
        require(fingerprint(file, tools, 2256426) == WALKING)
        extra["walking"] = WALKING
        variants["walking"] = {"PHANTOM_NPZ":str(file)}
    signature = ledger.digest([profile, version, variants, extra, args.heap_mib])
    return env, node, variants, signature, tools, version


def validate(state, binding, size, blocked, checkpoint):
    require(set(state) == {"binding", "events", "head"} and ledger.encode(state["binding"]) == ledger.encode(binding))
    events = state["events"]
    require(type(events) is list and len(events) <= 16384)
    previous = ledger.digest(binding)
    seen = checkpoint is None or checkpoint == previous
    passed, attempts, outcomes = {}, Counter(), Counter()
    latest, pending, times = {}, None, []
    for index, event in enumerate(events):
        require(type(event["at"]) is int and event["at"] > 0)
        if index % 2 == 0:
            pending = event["suite"]
            require(set(event) == {"at","suite"} and type(pending) is int and 0 <= pending < size
                    and pending not in passed and pending not in blocked)
            latest[pending] = index
            attempts[pending] += 1
        else:
            status, ms, proof = event["status"], event["elapsedMs"], event["tap"]
            require(set(event) == {"at","status","elapsedMs","tap"} and status in RESULTS)
            require((ms is None and status == "interrupted") or type(ms) is int and 0 <= ms < 2**63)
            if ms is not None:
                times.append(ms)
            if status == "passed":
                require(type(proof) is dict and set(proof) == {"tests","suites","orderSha256"}
                        and type(proof["tests"]) is int and 1 <= proof["tests"] <= 999999
                        and type(proof["suites"]) is int and 0 <= proof["suites"] <= 999999
                        and re.fullmatch("[0-9a-f]{64}", proof["orderSha256"]))
                passed[pending] = proof
            else:
                require(proof is None)
            pending = None
            outcomes[status] += 1
        previous = ledger.digest([previous, event])
        seen |= previous == checkpoint
    require(previous == state["head"] and seen)
    count = sum(attempts.values())
    summary = dict(creditedFiles=len(passed), creditedTests=sum(p["tests"] for p in passed.values()),
                   creditedSuites=sum(p["suites"] for p in passed.values()), remainingFiles=size-len(passed),
                   pending=int(pending is not None), neverAttempted=size-len(latest),
                   unresolvedFiles=len(latest)-len(passed)-int(pending is not None),
                   attempts=count, retries=count-len(attempts), outcomes=dict(outcomes),
                   timedAttempts=len(times), untimedAttempts=count-len(times), measuredAttemptMs=sum(times),
                   cleanFirstPass=size == count == len(passed), checkpointSha256=previous)
    return summary, pending, passed, latest


def finish(status, elapsed, proof=None):
    return dict(at=time.time_ns(), status=status, elapsedMs=elapsed, tap=proof)


def operate(args, report, started):
    report["reason"] = "source-mismatch"
    source = args.source.absolute()
    require(source.resolve(strict=True) == source and source.is_dir())
    with audit.candidate_root(source):
        source_pin, stamps = ledger.source_tree(args.commit, args.tree, args.archive)
    report["reason"] = "discovery-failed"
    catalog = ledger.q.discover(source)
    paths = catalog["groups"]["node"]
    require(0 < len(paths) <= 4096 and len(paths) == len(set(paths)))
    gates = gated(source, paths)
    only = args.only or paths
    require(len(set(only)) == len(only) and set(only) <= set(paths))
    selected_names = set(only)
    selected = {i for i, path in enumerate(paths) if path in selected_names}
    report["reason"] = "runtime-unavailable"
    env, node, variants, signature, tools, version = runtime(args, source)
    blocked = {i for i, gate in gates.items() if gate not in variants}
    code = {name:fingerprint(HERE/name, tools, ledger.MIB) for name in
            ("node_qualification.py","node_tap.py","qualification.py","qualification_resume.py","qualification_audit.py")}
    binding = dict(schema=SCHEMA, commit=args.commit, tree=args.tree, sourceSha256=source_pin,
                   discoverySha256=ledger.digest(catalog), runtimeSha256=signature, runnerSha256=ledger.digest(code))
    report.update(binding, node=version, files=len(paths), selectedFiles=len(selected), heapMiB=args.heap_mib,
                  initialCheckpointSha256=ledger.digest(binding), selectionSha256=ledger.digest(sorted(selected)),
                  blockedFiles=len(blocked), blockedSelectedFiles=len(selected & blocked),
                  blockedByGate=dict(Counter(gates[i] for i in blocked)), enabledGates=sorted(variants),
                  postgresTcp=args.postgres_tcp, fileListSha256=ledger.digest(paths))
    if args.action == "preview":
        return "preview", None
    folder = args.directory.absolute()
    require(not folder.is_relative_to(source) and not source.is_relative_to(folder))

    def guard():
        with audit.candidate_root(source):
            ledger.unchanged(stamps, args.archive)
        require(all(ledger.stamp(path.stat()) == prior for path, prior in tools.items()))

    report["reason"] = "private-storage"
    with ledger.private(folder) as fd:
        if args.action == "start":
            ledger.save(fd, dict(binding=binding, events=[], head=ledger.digest(binding)))
        report["reason"] = "history-mismatch"
        state = ledger.read(fd)
        prior, pending, passed, latest = validate(state, binding, len(paths), blocked, args.checkpoint_sha256)
        require(not prior["outcomes"].get("changed"))
        if args.action == "verify":
            require(state["head"] == args.checkpoint_sha256 and os.listdir(fd) == [ledger.STATE])
            queue = []
        else:
            queue = sorted(selected - blocked - passed.keys(), key=lambda i: (latest.get(i,-1), i))
            if pending is not None:
                ledger.save(fd, state, finish("interrupted", None))
        deadline, attempted, reason = started + args.max_seconds, 0, None
        for index in queue:
            if attempted >= args.max_files:
                reason = "file-limit"
                break
            report["reason"] = "resource-check"
            if args.min_available_mib and ledger.available_mib() < args.min_available_mib:
                reason = "memory-floor"
                break
            report["reason"] = "source-or-runtime-changed"
            guard()
            if time.monotonic() >= deadline:
                reason = "time-limit"
                break
            path = paths[index]
            child = {**env, **variants.get(gates.get(index), {})}
            markers = MARKERS.get(Path(path).name.removesuffix(".test.mjs"), ())
            report["reason"] = "history-mismatch"
            require(len(state["events"]) <= 16382)
            when = time.monotonic()
            ledger.save(fd, state, dict(at=time.time_ns(), suite=index))
            attempted += 1
            remaining = min(1200, deadline-time.monotonic())
            status, proof = tap.invoke(fd, source, node, path, child, args.heap_mib, remaining, markers) \
                if remaining > 0 else ("time-limit", None)
            try:
                guard()
            except Exception:
                status, proof = "changed", None
            ledger.save(fd, state, finish(status, int(1000*(time.monotonic()-when)), proof))
            if status in {"changed", "interrupted", "time-limit", "timeout", "output-limit"}:
                reason = status
                break
            if status != "passed" and gates.get(index) == "postgres":
                reason = "review-disposable-service"
                break
        report["reason"] = "source-or-runtime-changed"
        guard()
        with audit.candidate_root(source):
            require(ledger.source_tree(args.commit, args.tree, args.archive)[0] == source_pin)
        require(runtime(args, source)[3] == signature)
        report["reason"] = "history-mismatch"
        require(os.listdir(fd) == [ledger.STATE] and ledger.encode(ledger.read(fd)) == ledger.encode(state))
        totals, _, _, _ = validate(state, binding, len(paths), blocked, args.checkpoint_sha256)
        require(not totals["outcomes"].get("changed"))
        report.update(totals, attemptsThisInvocation=attempted)
        if totals["remainingFiles"] == 0:
            return "complete", None
        if reason:
            return "paused", reason
        if totals["unresolvedFiles"] and args.action != "verify" and not args.only:
            return "failed", "unresolved-files"
        return "paused", "missing-prerequisites" if blocked else "incomplete"


def main(argv=None):
    started = time.monotonic()
    out = dict(status="hold", reason="arguments")
    try:
        p = audit.Parser(description=__doc__, allow_abbrev=False)
        p.add_argument("action", choices=("preview","start","resume","verify"))
        p.add_argument("source", type=Path)
        p.add_argument("directory", type=Path, nargs="?")
        p.add_argument("--commit", required=True)
        p.add_argument("--tree", required=True)
        p.add_argument("--checkpoint-sha256")
        p.add_argument("--archive", action="store_true")
        p.add_argument("--postgres-bin", type=Path)
        p.add_argument("--postgres-tcp", action="store_true")
        p.add_argument("--static-rehearsal", action="store_true")
        p.add_argument("--walking-npz", type=Path)
        p.add_argument("--heap-mib", type=int, default=192)
        p.add_argument("--max-files", type=int, default=4096)
        p.add_argument("--max-seconds", type=int, default=86400)
        p.add_argument("--min-available-mib", type=int, default=0)
        p.add_argument("--only", nargs="+")
        args = p.parse_args(argv)
        require((args.action == "preview") == (args.directory is None))
        require(64 <= args.heap_mib <= 512 and 1 <= args.max_files <= 4096 and
                1 <= args.max_seconds <= 86400 and args.min_available_mib >= 0)
        require(args.action != "verify" or args.only is None)
        if args.action in {"start","preview"}:
            require(args.checkpoint_sha256 is None)
        else:
            require(re.fullmatch("[a-f0-9]{64}", args.checkpoint_sha256 or ""))
        out["status"], out["reason"] = operate(args, out, started)
    except (Exception, KeyboardInterrupt):
        out = dict(status="hold", reason=out["reason"])
    out.update(schema=SCHEMA, releaseApproved=False, elapsedMs=int(1000*(time.monotonic()-started)))
    print(json.dumps(out, sort_keys=True))
    return {"complete":0, "preview":0, "paused":2}.get(out["status"], 1)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, ledger.interrupt)
    sys.exit(main())
