"""Check one pinned local object version against current custody. Only --restore publishes missing bytes."""
import argparse
from dataclasses import dataclass
import datetime as dt
import fcntl
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parent))
import corpus_lifecycle as custody


PLAN = "cerebro-version-plan-v1"
CAPTURE = "cerebro-version-capture-v1"
RESULT = "cerebro-custody-restore-v1"
VERSION = re.compile(r"[A-Za-z0-9._~+/=-]{1,256}")


class Refused(ValueError):
    pass


def check(condition, reason):
    if not condition:
        raise Refused(reason)


@dataclass(frozen=True)
class Pins:
    policy: str
    head: str
    plan: str
    capture: str


def evidence(replica, pins, today):
    """The private operator obtained and pinned these records separately. Never interpret IDs as paths."""
    def load(key):
        return custody.decode(custody.read_private(replica, key, 32768, expected=key))

    plan, capture = load(pins.plan), load(pins.capture)
    custody.exact(plan, {"schema", "policySha256", "storeEventSha256", "locatorSha256", "objectSha256",
                         "versionId", "expectedLatestVersionId", "validFrom", "expiresOn"})
    custody.exact(capture, {"schema", "planSha256", "locatorSha256", "requestedVersionId", "returnedVersionId",
                            "latestVersionId", "deleteMarker", "latestDeleteMarker", "objectSha256", "bytes",
                            "observedOn"})
    check(plan["schema"] == PLAN and plan["policySha256"] == pins.policy and
          capture["schema"] == CAPTURE and capture["planSha256"] == pins.plan and
          all(custody.digest(plan[k]) for k in ("storeEventSha256", "locatorSha256", "objectSha256")) and
          custody.day(plan["validFrom"]) <= custody.day(capture["observedOn"]) <= today <=
          custody.day(plan["expiresOn"]), "invalid-evidence")
    for version in (plan["versionId"], plan["expectedLatestVersionId"]):
        check(type(version) is str and VERSION.fullmatch(version) and
              version.casefold() not in {"null", "none", "latest"}, "missing-version")
    check(plan["locatorSha256"] == capture["locatorSha256"] and
          plan["versionId"] == capture["requestedVersionId"] == capture["returnedVersionId"] and
          plan["expectedLatestVersionId"] == capture["latestVersionId"] and
          capture["deleteMarker"] is False and capture["latestDeleteMarker"] is False, "version-drift")
    check(plan["objectSha256"] == capture["objectSha256"] and
          type(capture["bytes"]) is int and 0 < capture["bytes"] <= custody.MAX_BYTES, "object-mismatch")
    return plan, capture


def present(folder, name):
    try:
        os.stat(name, dir_fd=folder, follow_symlinks=False)
        return True
    except FileNotFoundError:
        return False


def audit(path, pins, key, missing, today):
    result = custody.inspect(path, pins.policy, pins.head, target=key)
    expected = ({"decision":"hold", "reasons":["artifact-check-failed"]} if missing
                else {"decision":"consistent", "reasons":[]})
    # The sole allowed target hold is this absent object's byte check. All ancestors must pass.
    check(result["schema"] == custody.RESULT and result["target"] == expected and
          result["date"] == today.isoformat(), "custody-blocked")
    return result


def identity(info):
    check(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.geteuid()
          and stat.S_IMODE(info.st_mode) == 0o600, "unsafe-storage")
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def file_id(folder, name):
    return identity(os.stat(name, dir_fd=folder, follow_symlinks=False))


def stage(replica, scratch, key, size):
    """Copy only opaque bytes, checking the source and destination separately."""
    source = os.open(key, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=replica)
    with os.fdopen(source, "rb") as incoming:
        original = identity(os.fstat(source))
        check(original[2] == size, "object-mismatch")
        output = os.open(key, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=scratch)
        with os.fdopen(output, "wb") as destination:
            remaining, content = size, sha256()
            while remaining:
                chunk = incoming.read(min(remaining, 1024**2))
                check(chunk, "object-mismatch")
                content.update(chunk)
                destination.write(chunk)
                remaining -= len(chunk)
            check(not incoming.read(1) and content.hexdigest() == key, "object-mismatch")
            check(identity(os.fstat(source)) == original == file_id(replica,key), "source-changed")
            destination.flush()
            os.fsync(output)
        return original


def publish(scratch, vault, key, state):
    # Atomic create-if-absent. No rename, replacement or later deletion in the destination.
    # An interrupt can arrive after the kernel links the file but before Python returns.
    state["publishedObjects"] = None
    try:
        os.link(key, key, src_dir_fd=scratch, dst_dir_fd=vault, follow_symlinks=False)
    except FileExistsError:
        state["publishedObjects"] = 0
        raise Refused("destination-present") from None
    state["publishedObjects"] = 1
    os.unlink(key, dir_fd=scratch)
    os.fsync(vault)


def operate(directory, replica_path, pins, restore, state):
    check(all(custody.digest(v) for v in (pins.policy,pins.head,pins.plan,pins.capture)), "invalid-pins")
    today = dt.date.today()
    directory, replica_path = Path(directory).absolute(), Path(replica_path).absolute()
    check(not directory.is_relative_to(replica_path) and not replica_path.is_relative_to(directory), "unsafe-storage")
    with custody.vault(directory) as vault, custody.vault(replica_path) as replica:
        for fd in (vault, replica):
            fcntl.flock(fd, (fcntl.LOCK_EX if restore else fcntl.LOCK_SH) | fcntl.LOCK_NB)
        if restore:
            check(os.fstat(vault).st_dev == os.fstat(replica).st_dev, "separate-filesystems")
        plan, capture = evidence(replica, pins, today)
        key = plan["objectSha256"]
        check(len({pins.plan, pins.capture, key}) == 3, "invalid-pins")
        raw = custody.read_private(vault, "journal.json", 4*1024**2)
        log_sha = sha256(raw).hexdigest()
        policy = custody.decode(custody.read_private(vault, "policy.json", 32768, expected=pins.policy))
        entries = custody.decode(raw)
        nodes, _, _, _ = custody.journal(policy,pins.policy,entries,pins.head,today)
        entry = nodes.get(key)
        check(entry and entry["action"] == "store" and entry["bytes"] == capture["bytes"] and
              custody.fingerprint(entries[entry["seq"]-1]) == plan["storeEventSha256"] and
              custody.day(entry["on"]) <= custody.day(plan["validFrom"]), "registration-mismatch")
        del raw, entries
        missing = not present(vault,key)
        check(not restore or missing, "destination-present")

        def controls():
            for path, original in ((directory,vault),(replica_path,replica)):
                with custody.vault(path) as current:
                    check(os.path.samestat(os.fstat(current),os.fstat(original)), "source-changed")
            for folder, name, limit, pin in ((replica,pins.plan,32768,pins.plan),
                                             (replica,pins.capture,32768,pins.capture),
                                             (vault,"policy.json",32768,pins.policy),
                                             (vault,"journal.json",4*1024**2,log_sha)):
                custody.read_private(folder,name,limit,expected=pin,retain=False)
            check(dt.date.today() == today, "date-changed")

        def recheck(absent):
            controls()
            check(present(vault,key) != absent, "destination-changed")
            result = audit(directory,pins,key,absent,today)
            controls()
            check(present(vault,key) != absent, "destination-changed")
            return result

        # Holds, withdrawals, review, retention and upstream failures precede any payload read.
        recheck(missing)
        sources = {}
        if entry["media"] == "bids-report":
            parent = entry["parents"][0]
            sources[parent] = custody.source(vault,nodes[parent])
        if not restore:
            original = file_id(replica,key)
            custody.stored(replica,entry,sources,policy)
            result = recheck(missing)
            check(file_id(replica,key) == original, "source-changed")
        else:
            with TemporaryDirectory(dir=replica_path, prefix=".pending-") as tmp, custody.vault(tmp) as scratch:
                original = stage(replica,scratch,key,entry["bytes"])
                staged = file_id(scratch,key)
                custody.stored(scratch,entry,sources,policy)
                recheck(True)
                check(file_id(replica,key) == original and file_id(scratch,key) == staged, "source-changed")
                publish(scratch,vault,key,state)
            result = recheck(False)
            check(file_id(vault,key)[:3] == staged[:3] and file_id(replica,key) == original, "source-changed")
        state.update(status="restored" if restore else "verified", checkedObjects=1,
                     historicalVersion=plan["versionId"] != plan["expectedLatestVersionId"],
                     targetMissing=missing and not restore, vaultHoldsRemain=bool(result["held"]))


def check_version(directory, replica, pins, *, restore=False):
    state = {"schema":RESULT, "status":"refused", "checkedObjects":0, "publishedObjects":0,
             "authorized":False, "liveVerified":False, "independentReviewRequired":True}
    try:
        check(type(restore) is bool, "invalid-arguments")
        operate(directory,replica,pins,restore,state)
    except (Exception, KeyboardInterrupt) as exc:
        state["status"] = "refused"
        state["reason"] = str(exc) if type(exc) is Refused else "verification-failed"
        if state["publishedObjects"] != 0:
            state["status"] = "isolate"
    return state


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise Refused("invalid-arguments")


def main(argv=None):
    cli = Parser(description=__doc__, allow_abbrev=False)
    cli.add_argument("vault")
    cli.add_argument("replica")
    for name in ("policy","head","plan","capture"):
        cli.add_argument("--"+name+"-sha256", required=True)
    cli.add_argument("--restore", action="store_true", help="Publish a missing derivative only after revalidation.")
    try:
        args = cli.parse_args(argv)
    except Refused:
        print(json.dumps(dict(schema=RESULT,status="refused",reason="invalid-arguments",authorized=False,
                              liveVerified=False,publishedObjects=0,checkedObjects=0,independentReviewRequired=True)))
        return 1
    pins = Pins(args.policy_sha256,args.head_sha256,args.plan_sha256,args.capture_sha256)
    result = check_version(args.vault,args.replica,pins,restore=args.restore)
    print(json.dumps(result,sort_keys=True))
    return {"verified":0,"restored":0,"refused":1,"isolate":2}[result["status"]]


if __name__ == "__main__":
    sys.exit(main())
