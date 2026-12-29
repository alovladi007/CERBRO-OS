"""Create a blinded source record and verify two local MRI reports before project review."""
import argparse
from contextlib import contextmanager
import datetime as dt
import fcntl
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import sys
import tempfile
import warnings

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
if __name__ == "__main__":
    os.umask(0o077)
    for key in ("OMP_NUM_THREADS","OPENBLAS_NUM_THREADS","MKL_NUM_THREADS","NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import fmri_run as rigid
import fmri_slice_timing as timing
from fmri_motion_qc import require

SOURCE = "cerebro-mri-source-v1"
QUALITY = "cerebro-mri-qc-v1"
LOCAL = "cerebro-mri-anchor-private-v1"
CODE = ("fmri_run.py", "fmri_realign.py", "fmri_motion_qc.py", "fmri_slice_timing.py", "fmri_receipt.py")


def canonical(obj):
    return json.dumps(obj, allow_nan=False, sort_keys=True, separators=(",", ":")).encode("ascii")


def valid(value):
    return type(value) is str and re.fullmatch("[0-9a-f]{64}", value)


def binding(schema, salt, payload):
    require(valid(salt), "Invalid private key material")
    return sha256(schema.encode()+b"\x00"+bytes.fromhex(salt)+canonical(payload)).hexdigest()


@contextmanager
def workspace(root):
    require(root.is_absolute() and root.resolve(strict=True) == root and root.is_dir()
            and root.stat().st_uid == os.getuid() and not root.stat().st_mode & 0o077 and
            not root.is_relative_to(HERE.parent) and not any((p/".git").exists() for p in (root,*root.parents)),
            "Use an owned, private, canonical directory outside source control")
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def checked(root, name, limit, expected=None, extensions=(".json",)):
    path = rigid._staged(root, name, extensions)
    meta = path.stat()
    require(meta.st_uid == os.getuid() and 0 < meta.st_size <= limit, "Unexpected local input")
    fingerprint = rigid.digest(path)
    require(expected is None or valid(expected) and fingerprint == expected, "Input fingerprint mismatch")
    return path, fingerprint


def check_review(row, review_hash, flags):
    require(set(row) == {"reviewer", "processingCleared", "purpose", "reviewedOn", "expiresOn",
                         "sourceReviewSha256", *flags} and row["purpose"] == "local-research"
            and re.fullmatch(r"[a-zA-Z0-9_.-]{2,80}", row["reviewer"]) and
            row["sourceReviewSha256"] == review_hash and row["processingCleared"] is True and
            all(row[key] is True for key in flags) and dt.date.fromisoformat(row["reviewedOn"]) <=
            dt.date.today() <= dt.date.fromisoformat(row["expiresOn"]), "Current local review required")


def identify(root, motion_plan, motion_sha256, review, sidecar):
    require(valid(motion_sha256), "Expected the reviewed motion protocol digest")
    path, _ = checked(root, motion_plan, 1<<20, motion_sha256)
    spec = timing._json(path, 1<<20)
    require(spec["schema"] == rigid.METHOD and set(spec) == {"inputs","analysis","schema","review"}
            and set(spec["inputs"]) == {"atlas","t1","bold"}, "Invalid motion protocol")
    _, source_sha = checked(root, review, 4<<20, extensions=(".json",".txt",".pdf"))
    check_review(spec["review"], source_sha, ("landmarksIndependent",))
    _, timing_sha = checked(root, sidecar, 1<<20)
    require(len({motion_plan,review,sidecar}) == 3, "Inputs must differ")
    for row in spec["inputs"].values():
        require(set(row) == {"name","sha256"} and valid(row["sha256"]), "Expected exact image bindings")
        checked(root, row["name"], 10<<30, row["sha256"], (".nii",".nii.gz"))
    require(len({v["sha256"] for v in spec["inputs"].values()}) == 3, "Repeated image")
    code = {name:rigid.digest(HERE/name) for name in CODE}
    return dict(motionPlan=motion_plan, motionSha256=motion_sha256, sourceReview=review,
                sourceReviewSha256=source_sha, sidecar=sidecar, sidecarSha256=timing_sha,
                code=code, images=spec["inputs"])


def token(anchor):
    return dict(schema=SOURCE, commitment=binding(SOURCE, anchor["secret"], anchor["record"]))


def bind(root, anchor_name, motion_plan, motion_sha256, review, sidecar):
    with workspace(root):
        require(type(anchor_name) is str and Path(anchor_name).name == anchor_name and
                anchor_name.endswith(".json"), "Expected a private JSON anchor name")
        path = root/anchor_name
        require(not path.exists() and not path.is_symlink(), "Anchor already exists")
        record = identify(root, motion_plan, motion_sha256, review, sidecar)
        anchor = dict(schema=LOCAL, secret=secrets.token_hex(32), record=record)
        with tempfile.NamedTemporaryFile(dir=root) as tmp:
            tmp.write(canonical(anchor))
            tmp.flush()
            os.fsync(tmp.fileno())
            os.link(tmp.name, path)
        return token(anchor)


def open_anchor(root, name):
    path, _ = checked(root, name, 65536)
    require(path.stat().st_mode & 0o077 == 0, "Private anchor permissions required")
    anchor = timing._json(path, 65536)
    require(set(anchor) == {"record","secret","schema"} and anchor["schema"] == LOCAL and
            valid(anchor["secret"]), "Invalid private anchor")
    record = anchor["record"]
    require(identify(root, record["motionPlan"], record["motionSha256"], record["sourceReview"],
                     record["sidecar"]) == record, "Reviewed source or software changed")
    return anchor


def counters(first, second):
    frames = second["attrition"]
    model = second["connectivity"]
    targets = second["targetIndices"]
    shape = first["shape"]
    require(shape == second["shape"] and shape[3] == len(first["keep"]) == frames["inputFrames"]
            and all(type(k) is bool for k in first["keep"]) and
            sum(not k for k in first["keep"]) == frames["sourceRejected"] and
            frames["retained"] == len(targets) and targets == sorted(set(targets)) and
            all(type(i) is int and 0 <= i < shape[3] and first["keep"][i] for i in targets),
            "Acquisition clock mismatch")
    require(set(frames) == {"inputFrames","sourceRejected","extraGuard","edge","unsupported","retained"}
            and all(type(n) is int and n >= 0 for n in frames.values()) and
            sum(frames.values()) == 2*frames["inputFrames"] and
            model["residualDf"]+model["columns"] == len(targets), "Unsupported frame accounting")
    pairs = sum(j == i+1 for i,j in zip(targets,targets[1:]))
    require(pairs == second["qc"]["pairedDifferences"], "Inconsistent adjacent-frame count")
    n = len(first["labels"])
    require(n >= 2 and n == len(set(first["labels"])) and first["labels"] == second["labels"] and
            first["commonVoxels"] == second["commonVoxels"] and
            n == len(first["commonVoxels"]) == len(first["mappedVoxels"]) and
            all(first["policy"]["minVoxels"] <= x <= y and x/y >= first["policy"]["minCoverage"]
                for x,y in zip(first["commonVoxels"], first["mappedVoxels"])) and
            all(first["alignment"][k]["maxMm"] <= first["policy"]["maxErrorMm"] for k in ("fit","check"))
            and len(model["corrected"]) == len(model["unshifted"]) == n*(n-1)//2,
            "Registration, region support or matrix shape mismatch")
    return dict(**frames, regions=n, adjacentPairs=pairs, columns=model["columns"], residualDf=model["residualDf"])


def repeat(root, runner, plan, checksum, target_sha):
    # Use the original exclusive-output writers. Never overwrite either input report.
    name = ".recheck-"+secrets.token_hex(16)+".json"
    result = runner(root/plan, checksum, name)
    require(result == root/name, "Unexpected replay destination")
    ident = result.lstat()
    try:
        require(rigid.digest(result) == target_sha, "Replayed report bytes differ")
    finally:
        if result.lstat() == ident:
            result.unlink()


def verify(root, anchor_name, timing_plan, timing_sha256, report_name, report_sha256):
    with workspace(root):
        anchor = open_anchor(root, anchor_name)
        source = token(anchor)
        rec = anchor["record"]
        require(valid(timing_sha256) and valid(report_sha256), "Expected frozen timing digests")
        plan, _ = checked(root, timing_plan, 65536, timing_sha256)
        spec = timing._json(plan, 65536)
        require(spec["schema"] == timing.SCHEMA and set(spec["inputs"]) == {"bold","atlas","motion","sidecar"},
                "Invalid timing inputs")
        check_review(spec["review"], rec["sourceReviewSha256"], ("timingVerified","nativeUncorrected"))
        require(all(spec["inputs"][k] == rec["images"][k] for k in ("bold","atlas")) and
                spec["inputs"]["sidecar"] == {"name":rec["sidecar"], "sha256":rec["sidecarSha256"]},
                "Unrelated MRI series")
        motion = spec["inputs"]["motion"]
        require(valid(motion["sha256"]), "Missing motion digest")
        first, _ = checked(root, motion["name"], 4<<20, motion["sha256"])
        second, _ = checked(root, report_name, 16<<20, report_sha256)
        a, b = timing._json(first, 4<<20), timing._json(second, 16<<20)
        require(a["protocolSha256"] == b["motionProtocolSha256"] == rec["motionSha256"] and
                b["protocolSha256"] == timing_sha256 and b["sourceReviewSha256"] == rec["sourceReviewSha256"],
                "Reports do not link to the same source")
        counts = counters(a,b)
        require(shutil.disk_usage(root).free >= 96<<20, "Insufficient temporary space")
        repeat(root, rigid.run, rec["motionPlan"], rec["motionSha256"], motion["sha256"])
        repeat(root, timing.run, timing_plan, timing_sha256, report_sha256)
        require(open_anchor(root, anchor_name) == anchor and
                all(checked(root,p.name,n,h)[0] == p for p,n,h in
                    ((plan,65536,timing_sha256),(first,4<<20,motion["sha256"]),(second,16<<20,report_sha256))),
                "Private record changed")
        result = binding(QUALITY, anchor["secret"], [source["commitment"],timing_sha256,report_sha256,counts])
        body = dict(schema=QUALITY, source=source["commitment"], verification=result, counts=counts)
        return dict(body, sha256=sha256(canonical(body)).hexdigest())


def main():
    import resource
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    soft, hard = resource.getrlimit(resource.RLIMIT_AS)
    limit = min(v for v in (390_000_000, soft, hard) if v != resource.RLIM_INFINITY)
    resource.setrlimit(resource.RLIMIT_AS, (limit, hard))
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for label, fields in (("bind", ("motion_plan","motion_sha256","review","sidecar")),
                          ("verify", ("timing_plan","timing_sha256","report_name","report_sha256")),
                          ("source", ())):
        child = commands.add_parser(label)
        child.add_argument("root", type=Path)
        child.add_argument("anchor_name")
        for field in fields:
            child.add_argument(field)
    args = vars(parser.parse_args())
    op = args.pop("command")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            if op == "source":
                with workspace(args["root"]):
                    result = token(open_anchor(args["root"], args["anchor_name"]))
            else:
                result = (bind if op == "bind" else verify)(**args)
        print(canonical(result).decode())
    except Exception:
        raise SystemExit("MRI review stopped. Recheck private permissions, source approval, digests and report consistency.") from None


if __name__ == "__main__":
    main()
