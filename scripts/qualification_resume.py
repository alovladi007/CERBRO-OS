"""Resume one routine Python qualification group on a frozen Git checkout or extracted archive."""
import argparse
from collections import Counter
from contextlib import contextmanager
import fcntl
from hashlib import sha1, sha256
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

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import qualification as q

MIB = 1024**2
STATE, STAGING = "qualification.json", ".qualification.next"
SCHEMA = "cerebro-qualification-resume-v1"
RESULTS = {"passed", "failed", "timeout", "interrupted", "time-limit", "no-proof", "launch-error", "changed"}


def require(condition):
    if not condition:
        raise ValueError()


def encode(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("ascii")


def digest(data):
    return sha256(encode(data)).hexdigest()


def stamp(info):
    return info.st_dev, info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def identity(path, size):
    """Stream one ordinary source file, including its Git blob identifier for interoperability."""
    content = sha256()
    blob = sha1(f"blob {size}\0".encode(), usedforsecurity=False)
    with path.open("rb") as source:
        remaining = size
        while remaining:
            chunk = source.read(min(MIB, remaining))
            require(chunk)
            blob.update(chunk)
            content.update(chunk)
            remaining -= len(chunk)
        require(not source.read(1))
    return blob.digest(), content.hexdigest()


def source_tree(commit, tree, archive):
    for value in (commit, tree):
        require(re.fullmatch("[a-f0-9]{40}", value) and value != "0"*40)
    gitdir = ROOT/".git"
    if archive:
        require(not os.path.lexists(gitdir))
    else:
        require(not gitdir.is_symlink() and (gitdir.is_dir() or gitdir.is_file()))
        output = subprocess.check_output(["git","-c","protocol.allow=never","-C",str(ROOT),
            "rev-parse","HEAD","HEAD^{tree}"], env={"PATH":os.defpath,"GIT_CONFIG_NOSYSTEM":"1",
            "GIT_CONFIG_GLOBAL":os.devnull,"GIT_NO_LAZY_FETCH":"1","GIT_NO_REPLACE_OBJECTS":"1",
            "GIT_OPTIONAL_LOCKS":"0"}, stderr=subprocess.DEVNULL, timeout=30)
        require(output.splitlines() == [commit.encode(), tree.encode()])
    files, stamps, total = {}, {}, 0

    def visit(directory, depth):
        nonlocal total
        require(depth <= 40)
        items = []
        with os.scandir(directory) as entries:
            for entry in entries:
                path = Path(entry.path)
                if path == gitdir and not archive:
                    continue
                require(entry.name != ".git" and not entry.is_symlink())
                info = entry.stat(follow_symlinks=False)
                name = os.fsencode(entry.name)
                if stat.S_ISDIR(info.st_mode):
                    child = visit(path, depth+1)
                    items.append((name+b"/", b"40000 "+name+b"\0"+child))
                else:
                    total += info.st_size
                    require(stat.S_ISREG(info.st_mode) and len(files) < 8192 and total <= 256*MIB)
                    mode = b"100755" if info.st_mode & 0o100 else b"100644"
                    blob, strong = identity(path, info.st_size)
                    require(stamp(info) == stamp(path.lstat()))
                    files[path.relative_to(ROOT).as_posix()] = (mode.decode(), strong)
                    stamps[path] = stamp(info)
                    items.append((name, mode+b" "+name+b"\0"+blob))
        require(items)  # An extracted Git tree has no empty directories.
        body = b"".join(row for _, row in sorted(items))
        return sha1(f"tree {len(body)}\0".encode()+body, usedforsecurity=False).digest()

    require(visit(ROOT, 0).hex() == tree)
    return digest(files), stamps


def unchanged(stamps, archive):
    """Cheap mutation check between suites. Every invocation also hashes the entire tree."""
    count = 0
    def walk(folder):
        nonlocal count
        with os.scandir(folder) as entries:
            for entry in entries:
                if not archive and folder == ROOT and entry.name == ".git":
                    continue
                path = Path(entry.path)
                if entry.is_dir(follow_symlinks=False):
                    walk(path)
                else:
                    require(stamps.get(path) == stamp(entry.stat(follow_symlinks=False)))
                    count += 1
    walk(ROOT)
    require(count == len(stamps))


def runtime(env):
    # Query the same child interpreter, working directory and allowlisted environment that will run tests.
    code = """import sys,platform,json,hashlib,importlib.metadata as md
packages = sorted((d.metadata['Name'], d.version) for d in md.distributions())
value = [sys.executable,sys.version,sys.platform,platform.machine(),packages]
print(hashlib.sha256(json.dumps(value,sort_keys=True).encode()).hexdigest())"""
    package_pin = subprocess.check_output([sys.executable, "-B", "-c", code], cwd=ROOT, env=env,
                                          stderr=subprocess.DEVNULL, timeout=60).decode().strip()
    require(re.fullmatch("[0-9a-f]{64}", package_pin))
    tools, stamps = {}, {}
    for role, path in (("python", sys.executable), ("git", shutil.which("git", path=env.get("PATH"))),
                       ("node", shutil.which("node", path=env.get("PATH")))):
        if path is None:
            tools[role] = None
            continue
        target = Path(path).resolve(strict=True)
        info = target.stat()
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 256*MIB)
        with target.open("rb") as file:
            tools[role] = [str(target), sha256_stream(file)]
        stamps[Path(path)] = stamp(info)
    return digest([env, package_pin, tools]), stamps


def sha256_stream(file):
    h = sha256()
    for chunk in iter(lambda: file.read(MIB), b""):
        h.update(chunk)
    return h.hexdigest()


def available_mib():
    """Linux admission estimate, with conservative allowance for visible cgroup v2 pressure."""
    match = re.search(r"^MemAvailable:\s+([0-9]+) kB$", Path("/proc/meminfo").read_text(), re.M)
    require(match)
    limits = [int(match[1]) * 1024]
    base = Path("/sys/fs/cgroup")
    if (base/"cgroup.controllers").is_file():
        group = re.search(r"^0::/([^\n]*)$", Path("/proc/self/cgroup").read_text(), re.M)
        require(group and ".." not in Path(group[1]).parts)
        folder = base/group[1]
        while folder.is_relative_to(base):
            if (folder/"memory.max").is_file():
                mx = (folder/"memory.max").read_text().strip()
                if mx != "max":
                    limits.append(max(0, int(mx) - int((folder/"memory.current").read_text())))
            folder = folder.parent
    return min(limits)//MIB


@contextmanager
def private(path):
    path = path.absolute()
    require(path.resolve(strict=True) == path and not path.is_relative_to(ROOT) and not ROOT.is_relative_to(path))
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY)
    try:
        info = os.fstat(fd)
        require(info.st_uid == os.geteuid() and stat.S_IMODE(info.st_mode) == 0o700)
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        require(set(os.listdir(fd)) <= {STATE, STAGING})
        for name in os.listdir(fd):
            info = os.stat(name, dir_fd=fd, follow_symlinks=False)
            require(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid() and info.st_nlink == 1 and
                    stat.S_IMODE(info.st_mode) == 0o600 and info.st_size <= 4*MIB)
        yield fd
        require(os.path.samestat(os.fstat(fd), path.lstat()))
    finally:
        os.close(fd)


def read(folder):
    with os.fdopen(os.open(STATE, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder), "rb") as stream:
        before = os.fstat(stream.fileno())
        require(stat.S_ISREG(before.st_mode) and before.st_uid == os.geteuid() and before.st_nlink == 1 and
                stat.S_IMODE(before.st_mode) == 0o600 and 0 < before.st_size <= 4*MIB)
        raw = stream.read(4*MIB+1)
        require(stamp(before) == stamp(os.fstat(stream.fileno())) ==
                stamp(os.stat(STATE, dir_fd=folder, follow_symlinks=False)))
    require(len(raw) <= 4*MIB)
    data = json.loads(raw)
    require(encode(data) == raw)
    return data


def save(folder, state, event=None):
    if event is None:
        require(not os.listdir(folder))
    else:
        require(encode(read(folder)) == encode(state))
        state["events"].append(event)
        state["head"] = digest([state["head"],event])
    raw = encode(state)
    require(len(raw) <= 4*MIB)
    # An unpublished staging file after eviction cannot grant credit.
    if STAGING in os.listdir(folder):
        os.unlink(STAGING, dir_fd=folder)
    flags = os.O_WRONLY | os.O_NOFOLLOW | os.O_CREAT | os.O_EXCL
    with os.fdopen(os.open(STAGING, flags, 0o600, dir_fd=folder), "wb") as stream:
        require(stream.write(raw) == len(raw))
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(STAGING, STATE, src_dir_fd=folder, dst_dir_fd=folder)
    os.fsync(folder)
    require(encode(read(folder)) == raw)


def validate(state, binding, count, checkpoint):
    require(set(state) == {"binding", "events", "head"} and state["binding"] == binding)
    previous, passed, active, statuses, latest = digest(binding), set(), None, Counter(), {}
    found = checkpoint is None or checkpoint == previous
    require(type(state["events"]) is list and len(state["events"]) <= 16384)
    for i, event in enumerate(state["events"]):
        require(type(event["at"]) is int and event["at"] > 0)
        if i % 2 == 0:
            active = event["suite"]
            require(set(event) == {"at","suite"} and type(active) is int and 0 <= active < count and active not in passed)
            latest[active] = i
        else:
            require(set(event) == {"at","status","elapsedMs"} and event["status"] in RESULTS)
            require((event["elapsedMs"] is None and event["status"] == "interrupted") or
                    (type(event["elapsedMs"]) is int and event["elapsedMs"] >= 0))
            if event["status"] == "passed":
                passed.add(active)
            statuses[event["status"]] += 1
            active = None
        previous = digest([previous,event])
        found |= previous == checkpoint
    require(previous == state["head"] and found)
    return passed, active, statuses, latest


def run_suite(folder, args, env, timeout):
    # An exit code alone could be os._exit(0) from a test before unittest_file finished.
    require(args[:3] == [sys.executable, "-B", "-c"])
    reader, writer = os.pipe()
    try:
        args[3] += f"; import os; os.write({writer}, b'checked')"
        os.set_blocking(reader, False)
        with subprocess.Popen(args, cwd=ROOT, env=env, pass_fds=(folder,writer), start_new_session=True,
                              stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as child:
            try:
                code = child.wait(timeout=timeout)
            except (subprocess.TimeoutExpired, KeyboardInterrupt) as error:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait()
                if isinstance(error, KeyboardInterrupt):
                    return "interrupted"
                return "timeout" if timeout == 1200 else "time-limit"
            if code:
                return "failed"
            os.close(writer)
            writer = None
            return "passed" if os.read(reader, 32) == b"checked" else "no-proof"
    except OSError:
        return "launch-error"
    finally:
        os.close(reader)
        if writer is not None:
            os.close(writer)


def operate(args, out, started):
    out["reason"] = "source-mismatch"
    source, stamps = source_tree(args.commit, args.tree, args.archive)
    out["reason"] = "discovery-failed"
    catalog = q.discover(ROOT)
    paths = catalog["groups"][args.group]
    require(0 < len(paths) <= 4096 and len(set(paths)) == len(paths))
    env = q.child_env(args.group, os.environ)
    out["reason"] = "runtime-unavailable"
    profile, tools = runtime(env)
    binding = {"schema":SCHEMA, "group":args.group, "commit":args.commit, "tree":args.tree,
               "sourceSha256":source, "runtimeSha256":profile, "discoverySha256":digest(catalog)}
    out.update(binding)
    out["reason"] = "private-state-unavailable"
    with private(args.directory) as folder:
        out["reason"] = "evidence-mismatch"
        if args.action == "start":
            require(args.checkpoint_sha256 is None)
            save(folder, {"binding":binding, "events":[], "head":digest(binding)})
        state = read(folder)
        passed, pending, _, latest = validate(state, binding, len(paths), args.checkpoint_sha256)
        order = sorted(set(range(len(paths))) - passed, key=lambda n:(latest.get(n,-1),n))
        attempts, reason = 0, None
        if args.action == "verify":
            order = []
        elif pending is not None:
            # The lock is inherited by the executing child, so no live claim can be converted here.
            save(folder, state, {"at":time.time_ns(),"status":"interrupted","elapsedMs":None})
        deadline = started + args.max_seconds if args.max_seconds else float("inf")

        def guard():
            unchanged(stamps, args.archive)
            require(all(stamp(path.stat()) == original for path, original in tools.items()))

        for index in order:
            if attempts >= args.max_suites:
                reason = "suite-limit"
                break
            if time.monotonic() >= deadline:
                reason = "time-limit"
                break
            out["reason"] = "memory-unavailable"
            if args.min_available_mib and available_mib() < args.min_available_mib:
                reason = "memory-floor"
                break
            path = paths[index]
            out["reason"] = "source-or-runtime-changed"
            guard()
            q.unchanged(catalog, path)
            command = q.command(path, catalog["optionalMethods"], catalog["methodIds"][path])
            out["reason"] = "evidence-mismatch"
            require(len(state["events"]) < 16384)
            launch = time.monotonic()
            if launch >= deadline:
                reason = "time-limit"
                break
            save(folder, state, {"at":time.time_ns(),"suite":index})
            attempts += 1
            timeout = min(1200, deadline-time.monotonic())
            result = run_suite(folder, command, env, timeout) if timeout > 0 else "time-limit"
            try:
                q.unchanged(catalog, path)
                guard()
            except Exception:
                result = "changed"
            save(folder, state, {"at":time.time_ns(),"status":result,
                                 "elapsedMs":int((time.monotonic()-launch)*1000)})
            if result in {"time-limit","interrupted","changed"}:
                reason = result
                break

        out["reason"] = "source-or-runtime-changed"
        guard()
        require(source_tree(args.commit, args.tree, args.archive)[0] == source)
        out["reason"] = "evidence-mismatch"
        require(encode(read(folder)) == encode(state))
        passed, pending, statuses, _ = validate(state, binding, len(paths), args.checkpoint_sha256)
        methods = [name for i in passed for name in catalog["methodIds"][paths[i]]]
        skipped = sum(name in catalog["optionalMethods"] for name in methods)
        timings = [event["elapsedMs"] for event in state["events"][1::2] if event["elapsedMs"] is not None]
        out.update(checkpointSha256=state["head"], suites=len(paths), creditedSuites=len(passed),
                   remainingSuites=len(paths)-len(passed), routinesPassed=len(methods)-skipped, expectedSkips=skipped,
                   measuredAttemptMs=sum(timings), timedAttempts=len(timings),
                   pendingAttempt=pending is not None, attemptsThisInvocation=attempts,
                   attempts=(len(state["events"])+1)//2, outcomes=dict(statuses))
        if len(paths) == len(passed):
            return "complete", None
        if reason is not None:
            return "paused", reason
        return ("paused","incomplete") if args.action == "verify" else ("failed","unresolved-suites")


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError()


def main(argv=None):
    started = time.monotonic()
    out = {"schema":SCHEMA, "status":"hold", "reason":"arguments"}
    try:
        parser = Parser(description=__doc__)
        parser.add_argument("action", choices=("start","resume","verify"))
        parser.add_argument("group", choices=("python","encoder"))
        parser.add_argument("directory", type=Path)
        parser.add_argument("--archive", action="store_true")
        parser.add_argument("--commit", required=True)
        parser.add_argument("--tree", required=True)
        parser.add_argument("--checkpoint-sha256")
        parser.add_argument("--max-suites", type=int, default=4096)
        parser.add_argument("--max-seconds", type=int)
        parser.add_argument("--min-available-mib", type=int, default=0)
        args = parser.parse_args(argv)
        require(1 <= args.max_suites <= 4096 and args.min_available_mib >= 0 and
                (args.max_seconds is None or 1 <= args.max_seconds <= 86400))
        out["status"], out["reason"] = operate(args, out, started)
    except (Exception, KeyboardInterrupt):
        out = {"schema":SCHEMA, "status":"hold", "reason":out["reason"]}
    out["elapsedMs"] = int((time.monotonic()-started)*1000)
    print(json.dumps(out, sort_keys=True))
    return {"complete":0, "paused":2}.get(out["status"],1)


def interrupt(*_):
    raise KeyboardInterrupt()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, interrupt)
    sys.exit(main())
