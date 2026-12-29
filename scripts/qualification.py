"""Discover the repository's tests without importing them. Execute one routine group only on request."""
import argparse
import ast
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shlex
import signal
import subprocess
import sys
import unittest


ROOT = Path(__file__).resolve().parents[1]
GROUPS = ("browser", "python", "encoder", "node", "external")
RUNNABLE = ("browser", "python", "encoder")
# sleep_continue.pinned() checks the original published NumPy/SciPy versions
# before acquisition, even along code paths that never import a training stack.
PINNED_NUMERICS = {"tests/test_sleep_continue.py", "tests/test_sleep_context_budget.py"}
HELPERS = {"browser_wait.py", "verify_fmri_capacity.py", "lesion-masks-fixture.mjs",
           "oncology-review-fixture.mjs", "postgres-fixture.mjs", "vascular-fixture.mjs"}
# The only *whole* script requiring a private file. Optional methods stay in routine suites.
EXTERNAL = {"tests/phantom-review-browser.py": "PHANTOM_NPZ"}
REPLAY = {"CEREBRO_SLEEP_CACHE", "CEREBRO_NEONATAL_CACHE", "CEREBRO_ANEURYSM_CACHE", "CEREBRO_EPI_WATER_CACHE", "CEREBRO_CONTRAST_CACHE",
          "CEREBRO_IVYGAP_ZIP", "CEREBRO_DALLAS_CACHE", "CEREBRO_CAMRI_DIR", "CEREBRO_CAMRI_DENO",
          "CEREBRO_CORK_SUMMARIES", "CHB_ANNOTATIONS_DIR", "CHB_SIGNAL_DIR", "DS004148_METADATA",
          "DS004148_ORDER_METADATA", "DS007558_METADATA", "PHANTOM_SHIFT_KIT", "STATE_REPLAY_DIR"}
BROWSER_OPTIONS = {"CONNECTOME_PRIVATE", "SLEEP_PRIVATE", "EEGMMIDB_PRIVATE", "IMAGERY_PRIVATE",
                   "CEREBRO_TEST_REPLAYS", "CEREBRO_REQUIRE_NER", "PHANTOM_NPZ"}
BROWSER_CONTROLS = {"CHROMIUM_BIN", "CHROMIUM_EXECUTABLE", "BRAINVISION_TEST_PORT", "CAPTURE",
                    "CEREBRO_PREVIEW_DIR", "CHECK_SCREEN", "EEGMMIDB_PREVIEW", "IMAGERY_PREVIEW",
                    "LAB_SCREENSHOT_DIR", "SHOT"}


def ensure(condition, message):
    if not condition:
        raise ValueError(message)


def dotted(expr):
    if isinstance(expr, ast.Name):
        return expr.id
    if isinstance(expr, ast.Attribute):
        return dotted(expr.value) + "." + expr.attr
    return ""


def env_keys(tree):
    found = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and dotted(node.func) in {"os.getenv", "os.environ.get"}:
            expr = node.args[0] if node.args else None
        elif isinstance(node, ast.Subscript) and dotted(node.value) == "os.environ" and isinstance(node.ctx, ast.Load):
            expr = node.slice
        else:
            continue
        ensure(isinstance(expr, ast.Constant) and isinstance(expr.value, str), "Dynamic test environment key")
        found.add(expr.value)
    return found


def needs_encoder(tree):
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            names = [node.module or ""]
        elif (isinstance(node, ast.Call) and dotted(node.func).split(".")[-1] in
              {"find_spec", "import_module", "__import__"} and node.args and
              isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str)):
            names = [node.args[0].value]
        else:
            continue
        if any(name.split(".")[0] == "torch" for name in names):
            return True
    return False


def required_inputs(tree):
    """Flag unconditional reads like the real-recording script's top-level assignment."""
    return {node.slice.value for stmt in tree.body if isinstance(stmt, (ast.Assign, ast.AnnAssign))
            for node in ast.walk(stmt) if isinstance(node, ast.Subscript) and
            dotted(node.value) == "os.environ" and isinstance(node.ctx, ast.Load)
            and isinstance(node.slice, ast.Constant)}


def methods(tree, module):
    """Record specific input-gated methods rather than accepting all skips in their file."""
    classes, declared, optional = set(), set(), {}
    for cls in tree.body:
        if isinstance(cls, (ast.FunctionDef, ast.AsyncFunctionDef)):
            ensure(not cls.name.startswith("test"), f"Module-level unittest is not collected in {module}")
        if not isinstance(cls, ast.ClassDef):
            continue
        ensure(cls.name not in classes, f"Duplicate class in {module}")
        classes.add(cls.name)
        for fn in cls.body:
            if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)) or not fn.name.startswith("test"):
                continue
            name = f"{module}.{cls.name}.{fn.name}"
            ensure(name not in declared, f"Duplicate unittest {name}")
            declared.add(name)
            keys = set()
            for decorator in fn.decorator_list:
                if (isinstance(decorator, ast.Call) and dotted(decorator.func).split(".")[-1] == "skipUnless"
                        and decorator.args):
                    keys.update(env_keys(decorator.args[0]))
            if keys:
                optional[name] = sorted(keys)
    return sorted(declared), optional


def verify_node(root, files):
    command = json.loads((root / "package.json").read_text(encoding="utf8"))["scripts"]["test"]
    args = shlex.split(command)
    ensure(args[:2] == ["node", "--test"], "Review package test command")
    matched = []
    for pattern in args[2:]:
        if re.fullmatch(r"--test-concurrency=\d+", pattern):
            continue
        ensure(re.fullmatch(r"(?:tests|integrations)/[a-zA-Z0-9_*/.-]+\.test\.mjs", pattern)
               and ".." not in pattern, "Review Node test pattern")
        matched.extend(p.relative_to(root).as_posix() for p in root.glob(pattern))
    ensure(Counter(files) == Counter(matched), "Package test patterns omit or duplicate Node suites")


def discover(root=ROOT):
    groups = {group: [] for group in GROUPS}
    optional, options, counts, ids, digests = {}, {}, {}, {}, {}
    for base in ("tests", "integrations"):
        folder = root / base
        ensure(folder.is_dir() and not folder.is_symlink(), "Invalid test root")
        for path in sorted(folder.rglob("*")):
            name = path.name
            relative = path.relative_to(root)
            rel = relative.as_posix()
            ensure(not path.is_symlink(), f"Unexpected test link {rel}")
            if path.is_dir() or "__pycache__" in relative.parts:
                continue
            if base == "tests" and path.parent == folder and name in HELPERS:
                continue
            is_test = name.startswith("test_") or re.search(r"(?:-browser|[.]test|[.]spec|_test)\.", name)
            if not is_test and (base == "integrations" or "fixtures" in relative.parts or
                                path.suffix not in {".js", ".mjs", ".cjs", ".py"}):
                continue
            ensure(path.is_file() and path.stat().st_size <= 2 * 1024**2, f"Unexpected test file {rel}")
            raw = path.read_bytes()
            digests[rel] = sha256(raw).hexdigest()
            if re.fullmatch(r"(?:tests|integrations/[\w-]+)/[\w.-]+\.test\.mjs", rel):
                groups["node"].append(rel)
                continue
            if not re.fullmatch(r"tests/(?:test_[a-zA-Z0-9_]+|[\w-]+-browser)\.py", rel):
                raise ValueError(f"Unclassified test or helper {rel}")
            tree = ast.parse(raw, filename=rel)
            keys = env_keys(tree)
            required = required_inputs(tree)
            ensure(required == ({EXTERNAL[rel]} if rel in EXTERNAL else set()),
                   f"Review required test inputs in {rel}")
            if name.endswith("-browser.py"):
                ensure(keys <= BROWSER_CONTROLS | BROWSER_OPTIONS, f"Review browser input options in {rel}")
                if rel in EXTERNAL:
                    groups["external"].append(rel)
                    continue
                if keys & BROWSER_OPTIONS:
                    options[rel] = sorted(keys & BROWSER_OPTIONS)
                groups["browser"].append(rel)
            else:
                names, gated = methods(tree, path.stem)
                ensure(len(names) > len(gated), f"No routine unittest methods in {rel}")
                ensure(keys <= REPLAY and keys == {k for values in gated.values() for k in values},
                       f"Review Python input gates in {rel}")
                optional.update(gated)
                counts[rel] = len(names)
                ids[rel] = names
                group = "encoder" if rel in PINNED_NUMERICS or needs_encoder(tree) else "python"
                groups[group].append(rel)
    ensure(set(groups["external"]) == set(EXTERNAL), "Review stale external test entries")
    for key in RUNNABLE + ("node",):
        ensure(groups[key], f"Empty {key} group")
    verify_node(root, groups["node"])
    return {"groups": groups, "declaredMethods": counts, "methodIds": ids, "sourceSha256": digests,
            "optionalMethods": optional,
            "browserOptions": options, "externalInputs": EXTERNAL}


def child_env(group, source):
    # Forward execution settings only. Never automatically opt in to private inputs or previews.
    keep = {"PATH", "HOME", "USER", "LOGNAME", "VIRTUAL_ENV", "TMPDIR", "TEMP", "TMP",
            "LANG", "LC_ALL", "LC_CTYPE", "TZ", "LD_LIBRARY_PATH", "SYSTEMROOT"}
    if group == "browser":
        keep.update({"PLAYWRIGHT_BROWSERS_PATH", "CHROMIUM_BIN", "CHROMIUM_EXECUTABLE"})
    env = {key: source[key] for key in keep if key in source}
    if binary := env.get("CHROMIUM_BIN") or env.get("CHROMIUM_EXECUTABLE"):
        env["CHROMIUM_BIN"] = env["CHROMIUM_EXECUTABLE"] = binary
    for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS",
                "NUMEXPR_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        env[key] = "1"
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return env


class ObservedResult(unittest.TextTestResult):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.started, self.stopped = [], []

    def startTest(self, test):
        self.started.append(test.id())
        super().startTest(test)

    def stopTest(self, test):
        self.stopped.append(test.id())
        super().stopTest(test)


def collected(suite):
    for test in suite:
        if isinstance(test, unittest.TestSuite):
            yield from collected(test)
        else:
            yield test.id()


def check_result(result, expected, declared=None):
    skipped = [test.id() for test, reason in result.skipped]
    ensure(result.wasSuccessful(), "Unittest reported failures")
    ensure(result.testsRun > len(result.skipped), "No routine tests executed")
    ensure(Counter(skipped) == Counter(expected), "Unexpected skip difference")
    if declared is not None:
        ensure(result.testsRun == len(declared) and Counter(result.started) == Counter(result.stopped) ==
               Counter(declared), "Executed unittest IDs differ from discovery")


def unittest_file(name, expected, declared=None):
    if declared is None:
        declared, _ = methods(ast.parse((ROOT/"tests"/name).read_bytes()), Path(name).stem)
    suite = unittest.defaultTestLoader.discover("tests", pattern=name)
    ensure(Counter(collected(suite)) == Counter(declared), "Collected unittest IDs differ from discovery")
    result = unittest.TextTestRunner(verbosity=2, resultclass=ObservedResult).run(suite)
    check_result(result, expected, declared)


def command(path, optional, declared=None):
    if path.endswith("-browser.py"):
        return [sys.executable, "-B", path]
    module = Path(path).stem
    expected = [name for name in optional if name.startswith(module + ".")]
    code = ("import sys,json; from scripts.qualification import unittest_file; "
            "unittest_file(sys.argv[1],json.loads(sys.argv[2]),json.loads(sys.argv[3]))")
    return [sys.executable, "-B", "-c", code, Path(path).name, json.dumps(expected), json.dumps(declared)]


def unchanged(report, path):
    file = ROOT/path
    ensure(file.resolve(strict=True) == file and file.stat().st_size <= 2*1024**2 and
           sha256(file.read_bytes()).hexdigest() == report["sourceSha256"][path],
           f"Test source changed since discovery {path}")


def run(report, group):
    ensure(group in RUNNABLE, "Unavailable group")
    files = report["groups"][group]
    env = child_env(group, os.environ)
    failures = []
    for index, path in enumerate(files, 1):
        print(f"[{index}/{len(files)}] {path}", flush=True)
        unchanged(report, path)
        args = command(path, report["optionalMethods"], report["methodIds"].get(path))
        with subprocess.Popen(args, cwd=ROOT, env=env, start_new_session=True) as process:
            try:
                status = process.wait(timeout=1200)
            except (subprocess.TimeoutExpired, KeyboardInterrupt) as error:
                if os.name == "posix":
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                else:
                    process.kill()
                if isinstance(error, KeyboardInterrupt):
                    raise
                print("Timed out", path, file=sys.stderr)
                status = 124
            if status:
                failures.append(path)
        unchanged(report, path)
    ensure(not failures, f"{group} failures {', '.join(failures)}")
    print(f"Passed {len(files)} {group} files", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--check", action="store_true", help="validate discovery and print counts only (default)")
    action.add_argument("--json", action="store_true", help="emit the complete inventory without executing it")
    action.add_argument("--list", choices=GROUPS, help="print the exact files for one group")
    action.add_argument("--run", choices=RUNNABLE, help="execute a group serially in isolated child processes")
    args = parser.parse_args()
    report = discover()
    if args.list:
        print(*report["groups"][args.list], sep="\n")
    elif args.json:
        print(json.dumps(report, sort_keys=True, indent=2))
    elif args.run:
        run(report, args.run)
    else:
        for group, files in report["groups"].items():
            print(f"{group} files {len(files)}")
        print("Declared Python methods", sum(report["declaredMethods"].values()))
        print("Input-gated methods", len(report["optionalMethods"]))
        print("Discovery only. No tests executed.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, SyntaxError, KeyError) as error:
        sys.exit(str(error))
