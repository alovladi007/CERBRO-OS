"""Check a queued, public OpenNeuro descriptive job offline. Never execute a validator or grant access."""
import argparse
from dataclasses import dataclass
import datetime as dt
from hashlib import sha256
import json
import os
from pathlib import Path
import resource
import stat
import sys
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import bids_intake_manifest as intake
import bids_release_gate as release
import corpus_lifecycle as custody

REQUEST = "cerebro-bids-job-v1"
RECEIPT = "cerebro-bids-preflight-attempt-v1"
RESULT = "cerebro-bids-preflight-v1"
FILES = ("bids_job_preflight.py", "bids_intake_manifest.py", "bids_release_gate.py",
         "bids_pipelines.py", "bids_subject_split.py", "corpus_lifecycle.py", "research_registry.py")
MAX_BYTES = 512 * 1024**2
RETRYABLE = {"validator-mismatch", "inventory-failed"}
METRICS = {"wallMs", "processCpuMs", "childrenCpuMs", "processPeakRssKiB", "largestChildPeakRssKiB", "actualCost"}
ZERO = custody.ZERO


@dataclass(frozen=True)
class Pins:
    policy: str
    head: str
    request: str
    previous: str = ZERO


def method_sha256():
    """A compact identity for reviewed source files, separate from runtime and validator checks."""
    custody.require(all(not (HERE/name).is_symlink() for name in FILES))
    return custody.fingerprint({name: release.digest_file(HERE/name) for name in FILES})


def utc():
    return dt.datetime.now(dt.timezone.utc)


def timestamp(value):
    return value.isoformat(timespec="microseconds").replace("+00:00", "Z")


def parse_time(value):
    instant = dt.datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    custody.require(value == instant.strftime("%Y-%m-%dT%H:%M:%SZ"))
    return instant


def request(queue, pins, attempt):
    job = custody.decode(custody.read_private(queue, pins.request, 32768, expected=pins.request))
    custody.exact(job, {"schema", "plane", "purpose", "partition", "method", "custodian", "maxAttempts",
                        "queuedUTC", "expiresUTC", "policySha256", "journalHeadSha256", "sourceEventSha256",
                        "manifestSha256", "validatorExecutableSha256", "methodSha256", "maxFiles", "maxBytes"})
    custody.require(job["schema"] == REQUEST and job["plane"] == "commercial" and
                    job["purpose"] == "local-processing" and job["partition"] == "all" and
                    job["method"] == release.METHOD_VERSION and custody.TOKEN.fullmatch(job["custodian"]))
    custody.require(all(custody.digest(job[k]) for k in job if k.endswith("Sha256")))
    custody.require(type(job["maxAttempts"]) is int and 1 <= attempt <= job["maxAttempts"] <= 4 and
                    type(job["maxFiles"]) is int and 1 <= job["maxFiles"] <= 16 and
                    type(job["maxBytes"]) is int and 1024 <= job["maxBytes"] <= MAX_BYTES)
    start, end = parse_time(job["queuedUTC"]), parse_time(job["expiresUTC"])
    custody.require(dt.timedelta() < end - start <= dt.timedelta(hours=24))
    return job


def name_for(key, attempt):
    # A deterministic lookup key for create-only receipts. Their bytes are pinned separately.
    return custody.fingerprint({"schema": RECEIPT, "requestSha256": key, "attempt": attempt})


def prior_receipts(queue, pins, attempt):
    """A retry must name the externally verified tip of an uninterrupted chain of failed attempts."""
    previous = pins.previous
    for number in range(attempt - 1, 0, -1):
        custody.require(custody.digest(previous))
        raw = custody.read_private(queue, name_for(pins.request, number), 16384, expected=previous)
        rows = [custody.decode(line) for line in raw.splitlines()]
        custody.require(raw.endswith(b"\n") and len(rows) in (2, 3))
        start, finish = rows[0], rows[-1]
        custody.exact(start, {"schema", "event", "requestSha256", "attempt", "previousSha256", "at"})
        custody.exact(finish, METRICS | {"event", "at", "status", "reason", "checkoutAccessPossible", "queueWaitMs"})
        custody.require(start["schema"] == RECEIPT and start["event"] == "start" and
                        start["requestSha256"] == pins.request and type(start["attempt"]) is int and
                        start["attempt"] == number and finish["event"] == "finish" and
                        finish["status"] == "refused" and finish["reason"] in RETRYABLE)
        reading = finish["reason"] == "inventory-failed"
        custody.require(finish["checkoutAccessPossible"] is reading and len(rows) == (3 if reading else 2))
        if reading:
            custody.exact(rows[1], {"event", "at"})
            custody.require(rows[1]["event"] == "checkout")
        previous = start["previousSha256"]
    custody.require(previous == ZERO)


def cancelled(queue, key):
    # Any object here is a cancellation, including a dangling link. Never read it.
    try:
        os.stat(key + ".cancel", dir_fd=queue, follow_symlinks=False)
        return True
    except FileNotFoundError:
        return False


def verified_source(vault, job, pins, today):
    """Check only the registered source. Do not open other datasets or any derivative artifacts."""
    custody.require(job["policySha256"] == pins.policy and job["journalHeadSha256"] == pins.head)
    policy = custody.decode(custody.read_private(vault, "policy.json", 32768, expected=pins.policy))
    raw = custody.read_private(vault, "journal.json", 4 * 1024**2)
    events = custody.decode(raw)
    nodes, _, holds, withdrawn = custody.journal(policy, pins.policy, events, pins.head, today)
    custody.check_inventory(vault, nodes)
    entry = nodes[job["manifestSha256"]]
    custody.require(entry["action"] == "source" and
                    custody.fingerprint(events[entry["seq"] - 1]) == job["sourceEventSha256"] and
                    job["custodian"] in policy["custodians"] and
                    job["validatorExecutableSha256"] == policy["validatorSha256"] and
                    today <= min(custody.day(policy["expiresOn"]), custody.day(entry["retainThrough"])) and
                    job["manifestSha256"] not in holds and entry["accession"] not in withdrawn)
    manifest, review = custody.source(vault, entry)
    release.validate_review(review, entry["modality"], today=today)
    custody.require(manifest["files"] <= job["maxFiles"] and manifest["bytes"] <= job["maxBytes"])
    return manifest, review, sha256(raw).hexdigest(), entry["reviewSha256"]


def executable(path, expected):
    """Read this one approved executable as bytes. Do not run it."""
    def identity(info):
        custody.require(stat.S_ISREG(info.st_mode) and info.st_uid in (0, os.geteuid()) and
                        not info.st_mode & 0o022 and info.st_nlink == 1 and 0 < info.st_size <= MAX_BYTES)
        return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns

    custody.require(path.resolve(strict=True) == path and os.access(path, os.X_OK))
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as stream:
        before = identity(os.fstat(fd))
        total, hasher = 0, sha256()
        for chunk in iter(lambda: stream.read(1024**2), b""):
            total += len(chunk)
            custody.require(total <= before[2])
            hasher.update(chunk)
        custody.require(total == before[2] and hasher.hexdigest() == expected and
                        identity(os.fstat(fd)) == before == identity(path.lstat()))
        return before


def same_directory(path, original):
    with custody.vault(path) as current:
        custody.require(os.path.samestat(os.fstat(original), os.fstat(current)))


def write_event(queue, name, stream, event):
    """Persist a complete private line before proceeding. Partial files remain blocked."""
    raw = (custody.canonical(event) + "\n").encode("ascii")
    custody.require(len(raw) <= 4096 and stream.write(raw) == len(raw))
    stream.flush()
    os.fsync(stream.fileno())
    os.fsync(queue)
    info = os.fstat(stream.fileno())
    custody.require(stat.S_IMODE(info.st_mode) == 0o600 and info.st_nlink == 1 and
                    os.path.samestat(info, os.stat(name, dir_fd=queue, follow_symlinks=False)))
    return raw


def measurements(start, cpu, children):
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    linux = sys.platform == "linux"
    return {"wallMs": (time.monotonic_ns() - start) // 1_000_000,
            "processCpuMs": (time.process_time_ns() - cpu) // 1_000_000,
            "childrenCpuMs": max(0, round(1000 * (usage.ru_utime + usage.ru_stime - children))),
            "processPeakRssKiB": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss if linux else None,
            "largestChildPeakRssKiB": usage.ru_maxrss if linux and usage.ru_maxrss else None,
            "actualCost": None}


def verify_attempt(vault_path, queue_path, queue, dataset, validator, pins, attempt, job, now, today, state, log):
    """Recheck externally pinned records before and after opening the checkout."""
    def current():
        state["reason"] = "controls-changed"
        same_directory(queue_path, queue)
        if cancelled(queue, pins.request):
            state.update(status="cancelled", reason="cancelled")
            raise ValueError()
        custody.read_private(queue, pins.request, 32768, expected=pins.request, retain=False)
        prior_receipts(queue, pins, attempt)
        state["reason"] = "outside-window"
        custody.require(dt.date.today() == today and
                        parse_time(job["queuedUTC"]) <= now <= utc() < parse_time(job["expiresUTC"]))

    current()
    if attempt == 1:
        state["queueWaitMs"] = int((now - parse_time(job["queuedUTC"])).total_seconds() * 1000)
    state["reason"] = "custody-blocked"
    custody.require(os.environ.get("CEREBRO_DEPLOYMENT_PLANE") == job["plane"])
    with custody.vault(vault_path) as vault:
        manifest, review, journal_hash, review_sha = verified_source(vault, job, pins, today)
        state["reason"] = "method-changed"
        custody.require(method_sha256() == job["methodSha256"])
        state["reason"] = "validator-mismatch"
        binary = executable(validator, job["validatorExecutableSha256"])

        def controls():
            current()
            state["reason"] = "controls-changed"
            same_directory(vault_path, vault)
            custody.read_private(vault, "policy.json", 32768, expected=pins.policy, retain=False)
            custody.read_private(vault, "journal.json", 4 * 1024**2, expected=journal_hash, retain=False)
            for key in (job["manifestSha256"], review_sha):
                custody.read_private(vault, key, 32768, expected=key, retain=False)

        controls()
        state["reason"] = "receipt-failed"
        log("checkout")
        controls()
        custody.require(os.environ.get("GIT_OPTIONAL_LOCKS") == "0")
        state["reason"] = "inventory-failed"
        state["checkoutAccessPossible"] = True
        with custody.vault(dataset) as root:
            custody.require((dataset/".git").is_dir() and not (dataset/".git").is_symlink())
            observed = intake.build_manifest(dataset, review, manifest["modality"],
                max_files=manifest["files"], max_bytes=max(1024, manifest["bytes"]))
            same_directory(dataset, root)
        state["reason"] = "inventory-mismatch"
        custody.require(observed == manifest)
        state["reason"] = "controls-changed"
        custody.require(method_sha256() == job["methodSha256"] and
                        binary == executable(validator, job["validatorExecutableSha256"]))
        controls()


def preflight(vault_path, queue_path, dataset, validator, pins, attempt=1):
    """Single-purpose CLI entry. Only bounded aggregate state escapes the private job directory."""
    start, cpu = time.monotonic_ns(), time.process_time_ns()
    prior = resource.getrusage(resource.RUSAGE_CHILDREN)
    children = prior.ru_utime + prior.ru_stime
    now, today = utc(), dt.date.today()
    state = {"schema": RESULT, "status": "refused", "reason": "invalid-request", "attemptStarted": False,
             "receiptComplete": False, "retry": None, "checkoutAccessPossible": False, "queueWaitMs": None,
             "processingStarted": False, "accessGranted": False}
    try:
        custody.require(type(attempt) is int and 1 <= attempt <= 4 and
                        all(custody.digest(x) for x in (pins.request, pins.policy, pins.head)))
        vault_path, queue_path, dataset, validator = (
            Path(p).absolute() for p in (vault_path, queue_path, dataset, validator))
        paths = (vault_path, queue_path, dataset, validator)
        custody.require(all(not a.is_relative_to(b) for i, a in enumerate(paths)
                            for j, b in enumerate(paths) if i != j))
        with custody.vault(queue_path) as queue:
            job = request(queue, pins, attempt)
            state["reason"] = "attempt-conflict"
            prior_receipts(queue, pins, attempt)
            name = name_for(pins.request, attempt)
            fd = os.open(name, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=queue)
            with os.fdopen(fd, "ab") as receipt:
                state.update(attemptStarted=True, retry=attempt > 1, reason="receipt-failed")
                transcript = sha256()

                def log(event, **fields):
                    transcript.update(write_event(queue, name, receipt, {"event": event, "at": timestamp(utc()), **fields}))
                    custody.read_private(queue, name, 16384, expected=transcript.hexdigest(), retain=False)

                log("start", schema=RECEIPT, requestSha256=pins.request, attempt=attempt, previousSha256=pins.previous)
                try:
                    verify_attempt(vault_path, queue_path, queue, dataset, validator, pins, attempt,
                                   job, now, today, state, log)
                except KeyboardInterrupt:
                    state.update(status="interrupted", reason="operator-interrupt")
                except Exception:
                    # Report only the current bounded reason. No child output, job content or paths.
                    if state["status"] != "cancelled":
                        state["status"] = "refused"
                else:
                    state.update(status="matched", reason=None)
                if cancelled(queue, pins.request):
                    state.update(status="cancelled", reason="cancelled")
                state.update(measurements(start, cpu, children))
                log("finish", status=state["status"], reason=state["reason"],
                    checkoutAccessPossible=state["checkoutAccessPossible"], queueWaitMs=state["queueWaitMs"],
                    **{k: state[k] for k in METRICS})
                same_directory(queue_path, queue)
            state["receiptComplete"] = True
    except (Exception, KeyboardInterrupt):
        if state["attemptStarted"]:
            state.update(status="refused", reason="receipt-failed", receiptComplete=False)
    if "wallMs" not in state:
        state.update(measurements(start, cpu, children))
    return state


class Parser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, "Invalid preflight arguments. Use --help.\n")


def main(argv=None):
    parser = Parser(description=__doc__)
    for item in ("vault", "queue", "dataset", "validator"):
        parser.add_argument(item, type=Path)
    for key in ("policy", "head", "request"):
        parser.add_argument("--" + key + "-sha256", required=True)
    parser.add_argument("--previous-sha256", default=ZERO)
    parser.add_argument("--attempt", type=int, default=1)
    args = parser.parse_args(argv)
    pins = Pins(args.policy_sha256, args.head_sha256, args.request_sha256, args.previous_sha256)
    state = preflight(args.vault, args.queue, args.dataset, args.validator, pins, args.attempt)
    print(json.dumps(state, sort_keys=True))
    return 0 if state["status"] == "matched" and state["receiptComplete"] else 1


if __name__ == "__main__":
    # Never pass ambient credentials or optional index writes to Git.
    deployment_plane = os.environ.get("CEREBRO_DEPLOYMENT_PLANE", "")
    os.environ.clear()
    os.environ.update(PATH=os.defpath, GIT_OPTIONAL_LOCKS="0", CEREBRO_DEPLOYMENT_PLANE=deployment_plane)
    sys.exit(main())
