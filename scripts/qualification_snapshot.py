"""Audit static test coverage at an explicit local Git commit. Never execute archived code or open study inputs."""
import argparse
from hashlib import sha1, sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import qualification as routine
import private_qualification as private

INCLUDE = ("tests", "integrations", ".github/workflows", "scripts", "package.json", "package-lock.json")
RUNNERS = {"scripts/qualification.py", "scripts/private_qualification.py", "scripts/qualification_snapshot.py"}
MIB = 1024**2
MAX_FILES = 4096
MAX_SIZE = 32*MIB


def check(condition):
    if not condition:
        raise ValueError()


def digest(obj):
    return sha256(json.dumps(obj, ensure_ascii=True, allow_nan=False, sort_keys=True, separators=(",", ":"))
                  .encode()).hexdigest()


def git(root, *args, data=None):
    env = {"PATH":"/usr/bin:/bin", "GIT_CONFIG_NOSYSTEM":"1", "GIT_CONFIG_GLOBAL":os.devnull,
           "GIT_NO_LAZY_FETCH":"1", "GIT_NO_REPLACE_OBJECTS":"1", "GIT_TERMINAL_PROMPT":"0", "GIT_OPTIONAL_LOCKS":"0"}
    return subprocess.run(["git", "-c", "protocol.allow=never", "-C", str(root), *args], input=data,
                          env=env, check=True, capture_output=True, timeout=45).stdout


def selected(path):
    return (not path.startswith("scripts/") or path in RUNNERS
            or bool(re.fullmatch(r"scripts/requirements[-.\w]*\.txt", path)))


def manifest(root, commit):
    check(re.fullmatch("[a-f0-9]{40}", commit))
    check(git(root, "rev-parse", "--verify", commit+"^{commit}").strip().decode() == commit)
    tree = git(root, "rev-parse", "--verify", commit+"^{tree}").strip().decode()
    listing = git(root, "ls-tree", "-rlz", "--full-tree", commit, "--", *INCLUDE)
    check(len(listing) <= 2*MIB)
    entries = {}
    for row in listing.rstrip(b"\0").split(b"\0"):
        meta, path = row.decode("ascii").split("\t")
        if not selected(path):
            continue
        mode, kind, oid, size = meta.split()
        check(kind == "blob" and mode in {"100644", "100755"} and re.fullmatch("[a-f0-9]{40}", oid))
        check(path not in entries and re.fullmatch(r"[a-zA-Z0-9._/-]{1,240}", path) and
              not path.startswith("/") and not set(path.split("/")) & {"", ".", "..", ".git"})
        check(0 <= int(size) <= 2*MIB)
        entries[path] = oid, int(size), mode
    check(0 < len(entries) <= MAX_FILES and sum(x[1] for x in entries.values()) <= MAX_SIZE)
    check({"package.json", "scripts/qualification.py", "scripts/private_qualification.py"} <= set(entries))
    return tree, entries


def stage(root, entries, scratch):
    """Materialize only regular tooling blobs. No checkout, archive expansion, hooks, modes or imports."""
    ids = "".join(oid+"\n" for oid, _, _ in entries.values()).encode()
    stream = BytesIO(git(root, "cat-file", "--batch", data=ids))
    hashes = {}
    for path, (oid, size, mode) in entries.items():
        check(stream.readline() == f"{oid} blob {size}\n".encode())
        raw = stream.read(size)
        check(len(raw) == size and stream.read(1) == b"\n")
        check(sha1(f"blob {size}\0".encode()+raw, usedforsecurity=False).hexdigest() == oid)
        hashes[path] = sha256(raw).hexdigest()
        target = scratch/path
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with target.open("xb") as handle:
            handle.write(raw)
    check(not stream.read(1))
    return hashes


def confirm_checkout(root, commit, entries, hashes):
    check(git(root, "rev-parse", "--verify", "HEAD").strip().decode() == commit)
    for path, (_, size, mode) in entries.items():
        current = root/path
        check(current.resolve(strict=True) == current and current.is_file() and current.stat().st_size == size)
        check(bool(current.stat().st_mode & 0o111) == (mode == "100755"))
        check(sha256(current.read_bytes()).hexdigest() == hashes[path])
    # Do not open unexpected files. An additional recognized source path needs a fresh review.
    untracked = git(root, "ls-files", "--others", "--exclude-standard", "-z", "--", *INCLUDE)
    check(not any(selected(name.decode("ascii")) for name in untracked.split(b"\0") if name))
    for folder in ("tests", "integrations"):
        for path in (root/folder).rglob("*"):
            check(not path.is_symlink())
            if path.suffix in {".js", ".mjs", ".cjs", ".py"} and not path.is_dir():
                check(path.relative_to(root).as_posix() in entries)


def selection_for(catalog, suites, hashes):
    """Reconcile the current reviewed routing rules with bytes from the requested historical commit."""
    check(suites and len(set(suites)) == len(suites) and set(suites) <= set(catalog))
    methods = []
    for suite in suites:
        for name, keys in catalog[suite].items():
            methods.append(dict(suite=suite, method=name, inputs=list(keys), runtime=private.ROUTES[keys[0]],
                                node=bool(private.NODE.intersection(keys)), testSha256=hashes["tests/"+suite+".py"]))
    return dict(schema="cerebro-private-selection-v1", runnerSha256=hashes["scripts/private_qualification.py"],
                discoverySha256=hashes["scripts/qualification.py"], methods=methods)


def verify_selection(preview, catalog, hashes):
    check(set(preview) == {"selection", "selectionSha256"})
    suites = list(dict.fromkeys(method["suite"] for method in preview["selection"]["methods"]))
    expected = selection_for(catalog, suites, hashes)
    check(digest(expected) == digest(preview["selection"]) == preview["selectionSha256"])
    # These public paths come from the validated catalog. Never echo arbitrary manifest fields.
    paths = ["scripts/qualification.py", "scripts/private_qualification.py"]
    paths.extend("tests/"+suite+".py" for suite in suites)
    return dict(methods=len(expected["methods"]), suites=len(suites), selectionSha256=digest(expected),
                fileSha256={name:hashes[name] for name in paths})


def verify_sources(sources, commit, selection, entries, hashes, catalog):
    """Compare the public file manifest at either side of a reviewed release mapping."""
    check(set(sources) == {"schema", "comparisons"} and sources["schema"] == "cerebro-qualification-sources-v1")
    rows = [row for row in sources["comparisons"] if commit in (row["localCommit"], row["githubCommit"])]
    check(len(rows) == 1)
    row = rows[0]
    check(set(row) == {"localCommit", "githubCommit", "selectionSha256", "files"})
    check(all(re.fullmatch("[a-f0-9]{40}", row[k]) for k in ("localCommit", "githubCommit")))
    check(row["selectionSha256"] == (selection["selectionSha256"] if selection else None))
    if selection:
        paths = set(selection["fileSha256"])
    else:
        # The original run predates selection commitments. Only compare its complete
        # optional suite file inventory. This supplies no retrospective method digest.
        paths = {"scripts/qualification.py", "scripts/private_qualification.py"}
        paths.update("tests/"+suite+".py" for suite in catalog)
    expected = {path:dict(gitBlob=entries[path][0], sha256=hashes[path]) for path in paths}
    check(row["files"] == expected)
    return dict(files=len(paths), filesSha256=digest(expected), canonicalManifestSha256=digest(sources))


def snapshot(root, commit, preview=None, *, checkout=False, sources=None):
    tree, entries = manifest(root, commit)
    with TemporaryDirectory(prefix="test-inventory-") as temporary:
        scratch = Path(temporary)
        hashes = stage(root, entries, scratch)
        report = routine.discover(scratch)
        catalog = private.inventory(report)
    check(all(hashes[path] == sha for path, sha in report["sourceSha256"].items()))
    if checkout:
        confirm_checkout(root, commit, entries, hashes)
    selection = verify_selection(preview, catalog, hashes) if preview is not None else None
    compared = (verify_sources(sources, commit, selection, entries, hashes, catalog)
                if sources is not None else None)
    tool_versions = {name:private.source_hash(HERE/Path(name).name) for name in sorted(RUNNERS)}
    files = {path:{"mode":entries[path][2], "sha256":sha} for path, sha in hashes.items()}
    routes = {suite:digest(selection_for(catalog, [suite], hashes)) for suite in catalog}
    identity = dict(commit=commit, tree=tree, filesSha256=digest(files), discoverySha256=digest(report),
                    privateRoutesSha256=digest(routes))
    methods = sum(report["declaredMethods"].values())
    optional = len(report["optionalMethods"])
    return dict(schema="cerebro-test-inventory-v1", scope="static-test-tooling", testsRun=0,
                inventorySha256=digest(identity), identity=identity, scannerSha256=digest(tool_versions),
                scannerMatchesCommit=all(hashes.get(name) == sha for name, sha in tool_versions.items()),
                checkoutCompared=checkout, toolingFiles=len(files), toolingBytes=sum(v[1] for v in entries.values()),
                groupFiles={group:len(paths) for group, paths in report["groups"].items()},
                pythonMethods=dict(declared=methods, routine=methods-optional, optional=optional),
                optionalSuites=len(routes), optionalBrowserFiles=len(report["browserOptions"]),
                verifiedSelection=selection, verifiedSources=compared)


def unique(items):
    data = dict(items)
    check(len(data) == len(items))
    return data


def load_json(path):
    check(path.is_file() and not path.is_symlink() and path.stat().st_size <= MIB)
    with path.open("rb") as handle:
        raw = handle.read(MIB+1)
    check(len(raw) <= MIB)
    return json.loads(raw, object_pairs_hook=unique)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError()


def main(args=None):
    cli = Parser(description=__doc__, allow_abbrev=False)
    cli.add_argument("--commit", required=True, help="Full local SHA-1 commit, no branch or tag.")
    cli.add_argument("--selection", type=Path, help="Previously reviewed public --preview JSON to reconcile.")
    cli.add_argument("--sources", type=Path, help="Reviewed source manifest to compare with this commit.")
    cli.add_argument("--check-checkout", action="store_true", help="Require HEAD and test tooling bytes to match.")
    cli.add_argument("--expect-inventory", help="Require a previously reviewed inventory SHA-256.")
    try:
        opts = cli.parse_args(args)
        preview = load_json(opts.selection) if opts.selection else None
        sources = load_json(opts.sources) if opts.sources else None
        report = snapshot(HERE.parent, opts.commit, preview, checkout=opts.check_checkout, sources=sources)
        if opts.expect_inventory is not None:
            check(opts.expect_inventory == report["inventorySha256"])
        print(json.dumps(report, sort_keys=True, indent=2, allow_nan=False))
        return 0
    except (Exception, KeyboardInterrupt):
        print('{"status":"inventory-unverified"}')
        return 1


if __name__ == "__main__":
    sys.exit(main())
