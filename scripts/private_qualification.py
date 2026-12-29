"""Serial local replay of explicitly requested data-gated unittests. Never run a browser."""
import argparse
from collections import Counter
from hashlib import sha256
from importlib.metadata import version
import json
import os
from pathlib import Path
import platform
import re
import resource
import shutil
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import qualification

ROOT = HERE.parent
PINS = {
    "regression": {"numpy": "2.2.6", "scipy": "1.15.3", "nibabel": "5.3.2"},
    "encoder": {"numpy": "2.3.5", "scipy": "1.17.0", "nibabel": "5.3.2"},
}
GIT = {"DS004148_METADATA", "DS004148_ORDER_METADATA", "DS007558_METADATA"}
NODE = {"CHB_SIGNAL_DIR", "CEREBRO_ANEURYSM_CACHE"}
ARCHIVES = {"PHANTOM_SHIFT_KIT", "CEREBRO_IVYGAP_ZIP"}
FILE_INPUTS = ARCHIVES | {"CEREBRO_CAMRI_DENO", "CEREBRO_CORK_SUMMARIES"}
ROUTES = {key: "regression" for key in GIT | {"CEREBRO_EPI_WATER_CACHE", "CEREBRO_ANEURYSM_CACHE",
                                             "CEREBRO_DALLAS_CACHE", "CEREBRO_CAMRI_DIR", "CEREBRO_CAMRI_DENO"}}
ROUTES.update({key: "encoder" for key in ARCHIVES | {"CEREBRO_CONTRAST_CACHE", "STATE_REPLAY_DIR",
                                                    "CHB_ANNOTATIONS_DIR", "CHB_SIGNAL_DIR", "CEREBRO_NEONATAL_CACHE",
                                                    "CEREBRO_CORK_SUMMARIES", "CEREBRO_SLEEP_CACHE"}})
VERDICTS = ("passed", "skipped", "failed", "test-error", "no-exact-test", "source-changed", "runtime-error",
            "python-version", "package-version", "node-version", "missing-utility", "import-error",
            "blocked-operation", "unexpected-result")
THREADS = ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "OPENBLAS_NUM_THREADS",
           "VECLIB_MAXIMUM_THREADS", "BLIS_NUM_THREADS", "UV_THREADPOOL_SIZE", "MALLOC_ARENA_MAX")


class Invalid(Exception):
    pass


def require(ok):
    if not ok:
        raise Invalid()


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise Invalid()  # An argument can itself contain a private path or value.


def inventory(discovery):
    """Only reviewed Python input gates from discovery. No implicit selection by environment."""
    allowed = set(discovery["groups"]["python"] + discovery["groups"]["encoder"])
    result = {}
    for name, keys in sorted(discovery["optionalMethods"].items()):
        require(re.fullmatch(r"test_[a-zA-Z0-9_]+\.[a-zA-Z0-9_]+\.test_[a-zA-Z0-9_]+", name))
        suite = name.split(".")[0]
        require(f"tests/{suite}.py" in allowed and keys and set(keys) <= qualification.REPLAY)
        require(set(keys) <= set(ROUTES) and len({ROUTES[key] for key in keys}) == 1)
        result.setdefault(suite, {})[name] = tuple(sorted(keys))
    return result


def choose(catalog, suites, inputs):
    require(suites and inputs and len(suites) == len(set(suites)) and len(inputs) == len(set(inputs)))
    require(set(suites) <= set(catalog))
    names = [(name, keys) for suite in suites for name, keys in catalog[suite].items()]
    require(names and set(inputs) == {k for _, keys in names for k in keys})
    return names


def source_hash(path):
    require(path.resolve(strict=True) == path and path.is_file() and 0 < path.stat().st_size <= 2*1024**2)
    return sha256(path.read_bytes()).hexdigest()


def selection(names, root):
    """Only public code, method names, routes and flag names enter this commitment."""
    methods = []
    for name, keys in names:
        suite = name.split(".")[0]
        require(re.fullmatch(r"test_[a-zA-Z0-9_]+", suite))
        methods.append(dict(suite=suite, method=name, inputs=list(keys), runtime=ROUTES[keys[0]],
                            node=bool(NODE.intersection(keys)), testSha256=source_hash(root/"tests"/(suite+".py"))))
    return dict(schema="cerebro-private-selection-v1", runnerSha256=source_hash(HERE/"private_qualification.py"),
                discoverySha256=source_hash(HERE/"qualification.py"), methods=methods)


def digest(record):
    return sha256(json.dumps(record, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def listed(catalog, root):
    rows = []
    for cases in catalog.values():
        record = selection(cases.items(), root)
        rows.extend(dict(method, selectionSha256=digest(record)) for method in record["methods"])
    return rows


def inputs_for(keys, env):
    data = {}
    for key in keys:
        require(key in ROUTES and key in qualification.REPLAY and env.get(key))
        path = Path(env[key])
        require(path.is_absolute() and path.resolve(strict=True) == path and not path.is_relative_to(ROOT))
        require(path.is_file() if key in FILE_INPUTS else path.is_dir())
        data[key] = str(path)
    return data


def child_env(data, scratch, node):
    env = {k: "1" for k in THREADS}
    path = ["/usr/bin", "/bin"]
    if NODE.intersection(data):
        require(node and Path(node).is_absolute() and Path(node).name == "node" and
                os.access(node, os.X_OK) and ":" not in node)
        path.insert(0, str(Path(node).parent))
    env.update(PATH=os.pathsep.join(path), LANG="C.UTF-8", HOME=scratch, TMPDIR=scratch, XDG_CACHE_HOME=scratch,
               PYTHONDONTWRITEBYTECODE="1", GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
               GIT_NO_LAZY_FETCH="1", GIT_NO_REPLACE_OBJECTS="1", GIT_TERMINAL_PROMPT="0", GIT_OPTIONAL_LOCKS="0")
    return {**env, **data}


def check_runtime(profile, keys):
    if platform.python_implementation() != "CPython" or platform.python_version() != "3.12.16":
        return "python-version"
    try:
        if any(version(package) != pin for package, pin in PINS[profile].items()):
            return "package-version"
    except ImportError:
        return "package-version"
    if GIT.intersection(keys) and not shutil.which("git"):
        return "missing-utility"
    if NODE.intersection(keys):
        try:
            node = subprocess.check_output(["node", "--version"], timeout=15, stderr=subprocess.DEVNULL)
            if node.strip() != b"v24.24.0":
                return "node-version"
        except (OSError, subprocess.SubprocessError):
            return "missing-utility"


def restrict(keys, root):
    """Defense against accidental online mode in a reviewed study, not a sandbox for untrusted code."""
    blocked = []
    paths = {os.environ[k] for k in GIT.intersection(keys)}
    node = [["node", "--version"]]
    if "CEREBRO_ANEURYSM_CACHE" in keys:
        node.append(["node", "--v8-pool-size=1", "--max-old-space-size=96", str(root/"scripts/aneurysm_grid.mjs")])
    if "CHB_SIGNAL_DIR" in keys:
        node.append(["node", str(root/"scripts/chb_signal_check.mjs")])

    def allowed(exe, args):
        if exe == "node":
            return NODE.intersection(keys) and list(args) in node
        if exe == "git":
            return (len(args) >= 6 and list(args[:4]) == ["git", "-c", "protocol.allow=never", "-C"] and
                    args[4] in paths and args[5] in ("ls-tree", "rev-parse", "show", "cat-file", "diff-tree"))
        if exe == sys.executable and len(args) >= 4 and list(args[:3]) == [sys.executable, "-I", "-B"]:
            script = Path(args[3])
            return script.resolve() == script and script.parent == root/"scripts" and script.suffix == ".py"
        return False

    def audit(event, args):
        if event in ("socket.connect", "socket.sendto", "socket.bind", "socket.getaddrinfo", "os.system", "os.exec") or (
                event == "subprocess.Popen" and not allowed(*args[:2])):
            blocked.append(True)
            raise PermissionError("Offline run only")
    sys.addaudithook(audit)
    return blocked


def exact_case(name):
    """Require precisely the requested unittest and a clean, unskipped result."""
    suite = unittest.defaultTestLoader.loadTestsFromName(name)
    if suite.countTestCases() != 1:
        return "no-exact-test"
    item = next(iter(suite))
    if not isinstance(item, unittest.TestCase) or item.id() != name:
        return "no-exact-test"
    result = unittest.TestResult()
    suite.run(result)
    if result.errors:
        return "test-error"
    if result.failures:
        return "failed"
    if result.skipped:
        return "skipped"
    if (result.testsRun != 1 or result.unexpectedSuccesses or result.expectedFailures or
            not result.wasSuccessful()):
        return "unexpected-result"
    return "passed"


def evaluate(name, profile, keys, expected):
    from importlib import import_module
    if not (sys.flags.isolated and sys.dont_write_bytecode):
        return "runtime-error"
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.sched_setaffinity(0, {min(os.sched_getaffinity(0))})
    root = Path.cwd()
    suite = name.split(".")[0]
    test = root/"tests"/(suite+".py")

    def unchanged():
        try:
            return profile == ROUTES[keys[0]] and digest(selection([(name, keys)], root)) == expected
        except (OSError, Invalid, RuntimeError):
            return False

    if not unchanged():
        return "source-changed"
    blocked = restrict(keys, root)
    issue = check_runtime(profile, keys)
    if issue:
        return issue
    sys.path[:0] = [str(root/"tests"), str(root/"scripts"), str(root)]
    try:
        module = import_module(suite)
        if Path(module.__file__).resolve() != test:
            return "no-exact-test"
        verdict = exact_case(name)
    except ImportError:
        verdict = "import-error"
    except Exception:
        verdict = "test-error"
    if not unchanged():
        return "source-changed"
    return "blocked-operation" if blocked else verdict


def child(fd, name, profile, keys, digest):
    fd = int(fd)
    os.set_inheritable(fd, False)
    try:
        status = evaluate(name, profile, keys.split(","), digest)
    except BaseException:
        status = "runtime-error"
    os.write(fd, bytes([VERDICTS.index(status)+1]))
    os.close(fd)


def wait(proc, deadline):
    """Use a per-process Linux high-water mark even when another case previously used more memory."""
    expired = False
    try:
        while True:
            pid, status, usage = os.wait4(proc.pid, os.WNOHANG)
            if pid:
                break
            if time.monotonic() >= deadline:
                expired = True
                os.killpg(proc.pid, signal.SIGKILL)
                pid, status, usage = os.wait4(proc.pid, 0)
                break
            time.sleep(.025)
    except BaseException:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait()
        raise
    proc.returncode = os.waitstatus_to_exitcode(status)
    return expired, usage.ru_maxrss or None


def execute(interpreter, name, data, node, timeout, root=ROOT, expected=None):
    profile = ROUTES[next(iter(data))]
    require(profile in PINS and all(ROUTES[k] == profile for k in data))
    if expected is None:
        expected = digest(selection([(name, tuple(data))], root))
    code = ("import sys; sys.path.insert(0,sys.argv[1]); "
            "from private_qualification import child; child(*sys.argv[2:])")
    with TemporaryDirectory(prefix="qualification-") as scratch:
        env = child_env(data, scratch, node)
        read_fd, write_fd = os.pipe()
        try:
            command = [interpreter, "-I", "-B", "-c", code, str(HERE), str(write_fd),
                       name, profile, ",".join(data), expected]
            with subprocess.Popen(command, cwd=root, env=env, start_new_session=True, pass_fds=(write_fd,),
                                  stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as proc:
                expired, peak = wait(proc, time.monotonic()+timeout)
                if expired:
                    return "timeout", peak
                if proc.returncode:
                    return "child-error", peak
                os.set_blocking(read_fd, False)
                try:
                    marker = os.read(read_fd, 2)
                except BlockingIOError:
                    marker = b""
                if len(marker) != 1 or not 1 <= marker[0] <= len(VERDICTS):
                    return "unexpected-result", peak
                return VERDICTS[marker[0]-1], peak
        finally:
            os.close(write_fd)
            os.close(read_fd)


def run(selected, interpreters, env, node, timeout=1200, root=ROOT, record=None):
    require(sys.platform.startswith("linux") and 1 <= timeout <= 3600)
    attempts = []
    started = time.monotonic()
    for i, (name, keys) in enumerate(selected):
        before = time.monotonic()
        profile, peak = ROUTES[keys[0]], None
        try:
            data = inputs_for(keys, env)
        except (Invalid, OSError, ValueError, RuntimeError):
            status = "missing-or-unsafe-input"
        else:
            try:
                python = interpreters.get(profile)
                require(python and Path(python).is_file() and os.access(python, os.X_OK))
                # Preserve venv entry-point symlinks when making the path absolute.
                expected = None if record is None else digest(dict(record, methods=[record["methods"][i]]))
                status, peak = execute(os.path.abspath(python), name, data, node, timeout, root, expected)
            except Invalid:
                status = "missing-utility"
            except (OSError, ValueError, subprocess.SubprocessError):
                status = "launch-error"
        attempts.append(dict(suite=name.split(".")[0], runtime=profile, status=status,
                             wallMillis=round(1000*(time.monotonic()-before)), peakKiB=peak))
    total = Counter(item["status"] for item in attempts)
    passed = total["passed"]
    return dict(schema="cerebro-private-qualification-v1", ok=bool(attempts) and passed == len(attempts),
                selectedMethods=len(attempts), passed=passed, skipped=total["skipped"],
                failed=len(attempts)-passed-total["skipped"], outcomes=dict(total),
                wallMillis=round(1000*(time.monotonic()-started)),
                peakKiB=max((item["peakKiB"] for item in attempts if item["peakKiB"]), default=None),
                methods=attempts)


def main(args=None):
    cli = Parser(description=__doc__, allow_abbrev=False)
    mode = cli.add_mutually_exclusive_group(required=True)
    mode.add_argument("--list", action="store_true")
    mode.add_argument("--suite", action="append", help="Exact test module name. Repeat to select more.")
    cli.add_argument("--input", action="append", help="Required environment variable name only. Repeat per variable.")
    cli.add_argument("--preview", action="store_true", help="Review an explicit selection without reading inputs.")
    cli.add_argument("--expect-selection", help="Require the reviewed selection SHA-256 before reading inputs.")
    cli.add_argument("--regression-python")
    cli.add_argument("--encoder-python")
    cli.add_argument("--node", help="Trusted absolute path of Node 24.24.0 when needed.")
    cli.add_argument("--timeout", type=int, default=1200, help="Wall seconds per method, 1 through 3600.")
    try:
        opts = cli.parse_args(args)
        catalog = inventory(qualification.discover())
        if opts.list:
            require(not (opts.input or opts.node or opts.regression_python or opts.encoder_python or
                         opts.preview or opts.expect_selection is not None))
            print(json.dumps(listed(catalog, ROOT), indent=2))
            return 0
        selected = choose(catalog, opts.suite, opts.input)
        record = selection(selected, ROOT)
        expected = digest(record)
        if opts.expect_selection is not None and opts.expect_selection != expected:
            print(json.dumps(dict(ok=False, status="selection-mismatch")))
            return 2
        if opts.preview:
            require(not (opts.node or opts.regression_python or opts.encoder_python))
            print(json.dumps(dict(selection=record, selectionSha256=expected), indent=2))
            return 0
        interpreters = {"regression": opts.regression_python, "encoder": opts.encoder_python}
        require(all(interpreters[ROUTES[keys[0]]] for _, keys in selected))
        node = opts.node or (shutil.which("node") if NODE.intersection(opts.input) else None)
        report = run(selected, interpreters, os.environ, node, opts.timeout, ROOT, record)
        report["selectionSha256"] = expected
        print(json.dumps(report, allow_nan=False, indent=2))
        return 0 if report["ok"] else 1
    except Exception:
        print(json.dumps(dict(ok=False, status="invalid-selection-or-discovery")))
        return 2
    except KeyboardInterrupt:
        print(json.dumps(dict(ok=False, status="interrupted")))
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
