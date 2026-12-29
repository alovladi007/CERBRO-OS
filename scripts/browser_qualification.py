"""Bounded, resumable Chromium qualification on a frozen source tree."""
from pathlib import Path
import json
import os
import re
import signal
import stat
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import qualification as q
import qualification_resume as ledger

SCHEMA = "cerebro-browser-qualification-v1"
require = ledger.require


def environment(source):
    env = q.child_env("browser", source)
    # A fixed executable is mandatory, including when Playwright has another browser installed.
    explicit = {source[name] for name in ("CHROMIUM_BIN", "CHROMIUM_EXECUTABLE") if source.get(name)}
    require(len(explicit) == 1)
    path = Path(next(iter(explicit)))
    require(path.is_absolute() and path == path.resolve(strict=True))
    info = path.stat()
    require(stat.S_ISREG(info.st_mode) and os.access(path, os.X_OK) and 0 < info.st_size <= 1024*ledger.MIB)
    with path.open("rb") as binary:
        signature = ledger.sha256_stream(binary)
    require(ledger.stamp(info) == ledger.stamp(path.stat()))
    require(env["CHROMIUM_BIN"] == env["CHROMIUM_EXECUTABLE"] == str(path))
    require(not (set(env) & (q.BROWSER_OPTIONS | q.REPLAY)))
    return env, path, signature, ledger.stamp(info)


def invocation(path):
    # run_suite appends its proof write after run_path returns. An early sys.exit(0)
    # does not supply a proof. Match the path and argv a normal script would receive.
    code = ("import sys,runpy,os; sys.argv=sys.argv[1:]; "
            "sys.path[0]=os.path.dirname(os.path.abspath(sys.argv[0])); "
            "runpy.run_path(sys.argv[0],run_name='__main__')")
    return [sys.executable, "-B", "-c", code, path]


def space_mib(folder):
    info = os.statvfs(folder)
    return info.f_bavail * info.f_frsize // ledger.MIB


def order(paths, passed, latest, only):
    require(only is None or len(set(only)) == len(only) and set(only) <= set(paths))
    return sorted((i for i, path in enumerate(paths) if i not in passed and (only is None or path in only)),
                  key=lambda i: (latest.get(i, -1), i))


def summary(state, binding, paths, checkpoint):
    passed, pending, counts, _ = ledger.validate(state, binding, len(paths), checkpoint)
    elapsed = [e["elapsedMs"] for e in state["events"][1::2] if e["elapsedMs"] is not None]
    failures = []
    for index, event in enumerate(state["events"][1::2]):
        if event["status"] != "passed":
            suite = state["events"][2*index]["suite"]
            failures.append(dict(path=paths[suite], status=event["status"], recovered=suite in passed))
    return dict(checkpointSha256=state["head"], suites=len(paths), creditedSuites=len(passed),
                remainingSuites=len(paths)-len(passed), unverified=[p for i,p in enumerate(paths) if i not in passed],
                pending=paths[pending] if pending is not None else None,
                attempts=(len(state["events"])+1)//2, outcomes=dict(counts), measuredAttemptMs=sum(elapsed),
                timedAttempts=len(elapsed), previousFailures=failures, privateFixturesRun=0)


def operate(args, out, started):
    out["reason"] = "source-mismatch"
    source, stamps = ledger.source_tree(args.commit, args.tree, args.archive)
    out["reason"] = "discovery-failed"
    catalog = q.discover(ROOT)
    paths = catalog["groups"]["browser"]
    require(0 < len(paths) <= 4096 and len(set(paths)) == len(paths))
    require(set(paths).isdisjoint(catalog["groups"]["external"]))
    out["reason"] = "runtime-unavailable"
    env, executable, chromium, stamp = environment(os.environ)
    profile, tools = ledger.runtime(env)
    tools[executable] = stamp
    binding = dict(schema=SCHEMA, commit=args.commit, tree=args.tree, sourceSha256=source,
                   discoverySha256=ledger.digest(catalog), runtimeSha256=profile, chromiumSha256=chromium)
    out.update(binding)

    def guard():
        ledger.unchanged(stamps, args.archive)
        require(all(ledger.stamp(k.stat()) == v for k,v in tools.items()))
        require(executable == executable.resolve(strict=True))

    deadline = started + args.max_seconds
    out["reason"] = "private-state-unavailable"
    with ledger.private(args.directory) as fd:
        out["reason"] = "evidence-mismatch"
        if args.action == "start":
            ledger.save(fd, {"binding":binding, "events":[], "head":ledger.digest(binding)})
        state = ledger.read(fd)
        passed, pending, _, latest = ledger.validate(state, binding, len(paths), args.checkpoint_sha256)
        if args.action == "verify":
            require(state["head"] == args.checkpoint_sha256)
            queued = []
        else:
            queued = order(paths, passed, latest, args.only)
            if pending is not None:
                ledger.save(fd, state, dict(at=time.time_ns(),status="interrupted",elapsedMs=None))
        reason = None
        attempts = 0
        for i in queued:
            if attempts >= args.max_suites:
                reason = "suite-limit"
                break
            out["reason"] = "resource-check"
            if args.min_available_mib and ledger.available_mib() < args.min_available_mib:
                reason = "memory-floor"
                break
            if args.min_free_mib and min(space_mib(p) for p in [args.directory,env.get("TMPDIR","/tmp")]) < args.min_free_mib:
                reason = "disk-floor"
                break
            out["reason"] = "source-or-runtime-changed"
            guard()
            path = paths[i]
            q.unchanged(catalog, path)
            out["reason"] = "evidence-mismatch"
            require(len(state["events"]) <= 16382)
            start = time.monotonic()
            if start >= deadline:
                reason = "time-limit"
                break
            ledger.save(fd, state, dict(at=time.time_ns(),suite=i))
            attempts += 1
            remaining = min(1200, deadline - time.monotonic())
            result = ledger.run_suite(fd, invocation(path), env, remaining) if remaining > 0 else "time-limit"
            try:
                guard()
            except Exception:
                result = "changed"
            ledger.save(fd, state, dict(at=time.time_ns(),status=result,elapsedMs=int(1000*(time.monotonic()-start))))
            if result in {"changed","interrupted","time-limit"}:
                reason = result
                break

        out["reason"] = "source-or-runtime-changed"
        guard()
        require(ledger.source_tree(args.commit, args.tree, args.archive)[0] == source)
        out["reason"] = "evidence-mismatch"
        require(ledger.encode(ledger.read(fd)) == ledger.encode(state))
        out.update(summary(state,binding,paths,args.checkpoint_sha256),attemptsThisInvocation=attempts)
        if not out["remainingSuites"]:
            return "complete", None
        if reason:
            return "paused", reason
        if args.only or args.action == "verify":
            return "paused", "incomplete"
        return "failed", "unresolved-suites"


def main(argv=None):
    started = time.monotonic()
    report = dict(schema=SCHEMA,status="hold",reason="arguments")
    try:
        p = ledger.Parser(description=__doc__,allow_abbrev=False)
        p.add_argument("action",choices=("start","resume","verify"))
        p.add_argument("directory",type=Path)
        p.add_argument("--commit",required=True)
        p.add_argument("--tree",required=True)
        p.add_argument("--archive",action="store_true")
        p.add_argument("--checkpoint-sha256")
        p.add_argument("--only",nargs="+")
        p.add_argument("--max-suites",type=int,default=4096)
        p.add_argument("--max-seconds",type=int,default=86400)
        p.add_argument("--min-available-mib",type=int,default=0)
        p.add_argument("--min-free-mib",type=int,default=0)
        args = p.parse_args(argv)
        require(1 <= args.max_suites <= 4096 and 1 <= args.max_seconds <= 86400)
        require(min(args.min_free_mib,args.min_available_mib) >= 0 and (args.only is None or args.action != "verify"))
        require((args.action == "start" and args.checkpoint_sha256 is None) or
                (args.action != "start" and re.fullmatch("[a-f0-9]{64}",args.checkpoint_sha256 or "")))
        report["status"], report["reason"] = operate(args,report,started)
    except (Exception, KeyboardInterrupt):
        report = dict(schema=SCHEMA,status="hold",reason=report["reason"])
    report["elapsedMs"] = int(1000*(time.monotonic()-started))
    print(json.dumps(report,sort_keys=True))
    return {"complete":0,"paused":2}.get(report["status"],1)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM,ledger.interrupt)
    sys.exit(main())
