"""Offline BIDS validation of the pinned nonhuman release. No acquisition or processing approval."""
import argparse
from collections import Counter
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import resource
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory, TemporaryFile
import time
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import camri_inventory as src
from camri_inventory import check

WHEEL = "bids_validator_deno-3.1.1-py3-none-any.whl"
WHEEL_SHA = "45e37e791f4fec10fd421055b7252171284a36dbdd368848b211f9b4f22fc415"
JS_SHA = "2f372d9e4ef9d99537323ed5315c71e8eea2ed99d3a492f6a6c8f5f6f31bdedb"
DENO_SHA = "af311da844fc9898be927f0ebc271057bebce4b4ea53287b45fd44b795bc37e5"
BLOCK = 1024**2
SCHEMA = "cerebro-camri-bids-validation-v1"


def runtime(deno, wheel, work):
    check(deno.resolve(strict=True) == deno and deno.is_file() and os.access(deno, os.X_OK) and
          0 < deno.stat().st_size < 256*BLOCK, "runtime")
    digest = sha256()
    with deno.open("rb") as binary:
        for block in iter(lambda: binary.read(BLOCK), b""):
            digest.update(block)
    check(digest.hexdigest() == DENO_SHA, "runtime")
    raw = src.read_file(wheel, 4_409_345)
    check(sha256(raw).hexdigest() == WHEEL_SHA, "wheel")
    from io import BytesIO
    with ZipFile(BytesIO(raw)) as archive:
        script = archive.read("bids_validator_deno/bids-validator.js")
    check(sha256(script).hexdigest() == JS_SHA and
          b'bids_version: "1.11.2", schema_version: "2.0.1"' in script, "bundle")
    js = work/"bids-validator.js"
    with js.open("xb") as out:
        out.write(script)
    check(all("," not in str(p) for p in (work, deno)), "path")
    return [str(deno), "run", "--no-config", "--no-lock", "--cached-only", "--no-prompt", "--allow-env",
            f"--allow-read={work}", "--v8-flags=--max-old-space-size=160", str(js)]


def limits():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_CPU, (90, 95))
    resource.setrlimit(resource.RLIMIT_FSIZE, (8*BLOCK, 8*BLOCK))


def execute(command, work):
    """Private bounded output files, monotonic elapsed time and per-child Linux wait4 high water mark."""
    env = dict(HOME=str(work), LANG="C.UTF-8", TMPDIR=str(work), DENO_NO_UPDATE_CHECK="1",
               DENO_DIR=str(work/"cache"), DENO_JOBS="1", RAYON_NUM_THREADS="1", NO_COLOR="1")
    with TemporaryFile(dir=work) as stdout, TemporaryFile(dir=work) as stderr:
        start = time.monotonic()
        with subprocess.Popen(command, cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=stdout, stderr=stderr,
                              start_new_session=True, preexec_fn=limits) as proc:
            try:
                while True:
                    pid, raw, usage = os.wait4(proc.pid, os.WNOHANG)
                    if pid:
                        break
                    check(time.monotonic() - start < 150, "timeout")
                    time.sleep(.01)
            except BaseException:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.wait()
                raise
            proc.returncode = os.waitstatus_to_exitcode(raw)
            elapsed = round((time.monotonic()-start)*1000, 3)
        check(proc.returncode in (0, 16), "validator-exit")
        check(stderr.tell() == 0 and 0 < stdout.tell() <= 2*BLOCK, "validator-output")
        stdout.seek(0)
        return proc.returncode, stdout.read(2*BLOCK), dict(wallMillis=elapsed, peakKiB=usage.ru_maxrss)


def validate(command, folder):
    status, raw, cost = execute([*command, str(folder), "--format", "json", "--max-rows=-1"], folder.parent)
    result = json.loads(raw)
    check(isinstance(result, dict) and not result.get("derivativesSummary"), "validator-result")
    summary = result["summary"]
    check(summary["schemaVersion"] == "2.0.1", "validator-schema")
    issues = result["issues"]["issues"]
    check(isinstance(issues, list) and len(issues) <= 4096, "validator-issues")
    counts = {"error":Counter(), "warning":Counter()}
    for issue in issues:
        code, level = issue["code"], issue["severity"]
        check(level in counts and re.fullmatch(r"[A-Z][A-Z0-9_]{0,79}", code), "validator-issues")
        counts[level][code] += 1
    check((status == 16) == bool(counts["error"]), "validator-contradiction")
    return summary, dict(exitCode=status, errors=dict(counts["error"]), warnings=dict(counts["warning"])), cost


def control(command, work):
    rc, output, _ = execute([command[0], "--version"], work)
    check(rc == 0 and output.split()[:2] == [b"deno", b"2.5.6"], "runtime-version")
    rc, output, _ = execute([*command, "--version"], work)
    check(rc == 0 and output.strip() == b"bids-validator 3.1.1", "validator-version")
    invalid = work/"control"
    anat = invalid/"sub-test"/"anat"
    anat.mkdir(parents=True)
    (invalid/"dataset_description.json").write_text(json.dumps(
        {"Name":"Generated negative control", "BIDSVersion":"1.11.2", "DatasetType":"raw"}))
    (anat/"sub-test_T2w.nii.gz").write_bytes(gzip.compress(b"not an image"*64, mtime=0))
    summary, result, cost = validate(command, invalid)
    check(summary["totalFiles"] == 2 and result["exitCode"] == 16 and
          result["errors"].get("NIFTI_HEADER_UNREADABLE") == 1, "negative-control")
    return dict(exitCode=16, unreadableHeaderErrors=1, **cost)


def check_scope(summary, subjects):
    check(summary["totalFiles"] == 66 and summary["size"] == src.BYTES and
          len(summary["subjects"]) == len(subjects) == 16 and set(summary["subjects"]) == subjects and
          sorted(summary["sessions"]) == ["1", "2"] and summary["modalities"] == ["MRI"] and
          summary["dataTypes"] == ["anat"] and summary["dataProcessed"] is False, "validator-coverage")


def qualify(root, work, command, negative, regular, images, subjects):
    dataset = work/"dataset"
    hashes = src.stage(root, dataset, regular, images)
    checks = src.examine(dataset, regular, images, hashes, structure=True)
    runs = []
    first = None
    for _ in range(2):
        summary, result, cost = validate(command, dataset)
        check_scope(summary, subjects)
        src.examine(dataset, regular, images, hashes, structure=False)
        check(first is None or first == result, "repeat")
        first = result
        runs.append(dict(exitCode=result["exitCode"], **cost))
    check(src.cache(root, images) == {k:hashes[k] for k in images}, "changed")
    check(src.inventory(root) == (regular, images, subjects), "changed")
    check(sha256(Path(command[-1]).read_bytes()).hexdigest() == JS_SHA, "changed")
    decision = ("validation-failed" if first["errors"] else
                "incomplete-structure" if checks["nifti1"] + checks["nifti2"] != 32 else "complete-no-errors")
    return dict(schema=SCHEMA, planSha256=src.PLAN, decision=decision, scope="nonhuman-release-validation-only",
                processingCleared=False, source=dict(accession="ds002868", tag="1.0.1", commit=src.COMMIT,
                declaredBidsVersion="1.0.1", metadataSha256=src.METADATA, sourceKeys="MD5E", publisherSha256=False),
                coverage=dict(files=66, bytes=src.BYTES, subjectCodes=16, sessionLabels=2, images=32,
                              matchedLegacyKeys=32, controlsOutsideBids=3, inputFilesStable=True,
                              materializedSha256=src.fingerprint(hashes)),
                independentStructure=checks,
                validator=dict(version="3.1.1", schemaVersion="2.0.1", schemaBidsVersion="1.11.2",
                               matchesDeclaredBidsVersion=False, deno="2.5.6", denoSha256=DENO_SHA,
                               wheelSha256=WHEEL_SHA, scriptSha256=JS_SHA, niftiHeaderChecks=True,
                               runs=runs, matchingFindings=True, **first),
                negativeControl=negative)


def main(args=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("root", type=Path)
    parser.add_argument("deno", type=Path)
    parser.add_argument("--control", action="store_true", help="Metadata and generated negative control only.")
    opts = parser.parse_args(args)
    os.umask(0o077)
    stage = "preflight"
    try:
        check(sys.platform == "linux" and len(os.sched_getaffinity(0)) == 1 and
              sys.flags.isolated and sys.dont_write_bytecode, "environment")
        regular, images, subjects = src.inventory(opts.root)
        with TemporaryDirectory(prefix="camri-") as folder:
            work = src.private(Path(folder))
            stage = "runtime"
            command = runtime(opts.deno, opts.root/WHEEL, work)
            stage = "control"
            negative = control(command, work)
            if opts.control:
                report = dict(schema="cerebro-camri-control-v1", control=negative, metadataVerified=True,
                              imageFilesRead=0, validationPerformed=False)
            else:
                stage = "full"
                report = qualify(opts.root, work, command, negative, regular, images, subjects)
        print(json.dumps(report, sort_keys=True, allow_nan=False, indent=2))
        return 0 if opts.control or report["decision"] == "complete-no-errors" else 2
    except Exception as exc:
        causes = {"inventory", "path", "permissions", "private-file", "changed", "runtime", "wheel", "bundle",
                  "timeout", "validator-exit", "validator-output", "validator-result", "validator-schema",
                  "validator-issues", "validator-contradiction", "runtime-version", "validator-version",
                  "negative-control", "environment", "validator-coverage", "pointer-mismatch", "scope", "repeat"}
        reason = str(exc) if type(exc) is ValueError and str(exc) in causes else "unverified"
        print(json.dumps(dict(status="unverified", stage=stage, reason=reason)))
        return 1


if __name__ == "__main__":
    sys.exit(main())
