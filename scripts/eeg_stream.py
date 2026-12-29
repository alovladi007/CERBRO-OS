"""Resume the pinned EEGMMIDB reliability analysis without expanding a private EDF cache."""
import argparse
from collections import Counter
from contextlib import contextmanager
import fcntl
from hashlib import sha256
import hmac
import json
import math
import os
from pathlib import Path
import re
import stat
import sys
from tempfile import TemporaryDirectory
from time import sleep
from urllib.error import HTTPError

if __name__ == "__main__":
    os.umask(0o077)
    sys.dont_write_bytecode = True
    for variable in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[variable] = "1"

import mne
import scipy
import eeg_reliability as study
from physionet_fetch import ensure, private

# Pin the original module bytes, including the original versions, replay errors and limitations.
IMAGERY_SHA = "6c128b89a7e377498169936e8c23447d420be7af119ed6bb548d257e4f55670a"
STUDY_SHA = "e3e89fe3118830175249e9ce4828dfe51524df4a6251ade1b6b81d5357bfc5aa"
# Independent release counts, as in web/lib/eeg-reliability.mjs.
COVERAGE = {
    "baseline": (218, 278050848, 136120320),
    "unilateralExecution": (327, 835261248, 411652096),
    "unilateralImagery": (327, 833940288, 410996736),
    "bilateralExecution": (327, 832247808, 410157056),
    "bilateralImagery": (327, 834208608, 411129856),
}
QUALITY = set("""files bytes seconds samples channelSeconds hz128Files hz160Files hz128Seconds
    hz160Seconds clockFailures flatChannelSeconds allFlatSeconds railChannelSeconds railSamples
    outOfRangeSamples largeChannelSeconds flaggedSeconds""".split())
TRIAL = set("""recordings controls swapsDetected swapMisses delaysDetected delayMisses
    exactRecoveries falseAlarms abstentions faultAbstentions""".split())
SCOPES = ("imagery", "all")
ROW_LIMIT = 4096
STAGE = ".eeg-stream.pending"
KEY = ".integrity-key"
BINDING = "binding.json"


def digest(raw):
    return sha256(raw).hexdigest()


def canonical(value):
    return json.dumps(value, allow_nan=False, sort_keys=True, separators=(",", ":")).encode()


def module(report):
    body = json.dumps(report, allow_nan=False, sort_keys=True, indent=2)
    return ("export const evidence = " + body + ";\n").encode()


def present(path):
    return path.exists() or path.is_symlink()


def read_file(path, limit, *, state=False):
    """No follows, no blocking on pipes, no unbounded reads, no linked state."""
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as handle:
        info = os.fstat(handle.fileno())
        ensure(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= limit,
               "Unsafe or oversized file")
        if state:
            ensure(info.st_uid == os.geteuid() and not info.st_mode & 0o077, "Unsafe state permissions")
        raw = handle.read(limit + 1)
        ensure(len(raw) == info.st_size, "File changed while reading")
        return raw


@contextmanager
def lease(cache, state, verify_only):
    cache, state = Path(cache), Path(state)
    ensure(not cache.is_symlink() and not state.is_symlink(), "Use real private directories")
    cache = private(cache)
    target = state.resolve()
    ensure(not target.is_relative_to(cache) and not cache.is_relative_to(target)
           and not target.is_relative_to(Path(__file__).resolve().parents[1]), "Separate private state required")
    if not verify_only:
        state.mkdir(mode=0o700, exist_ok=True)
    state = private(state)
    ensure(state == target and state.stat().st_uid == cache.stat().st_uid == os.geteuid(),
           "Use private directories owned by the operator")
    fd = os.open(state, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        ensure(os.path.samestat(os.fstat(fd), state.lstat()), "State directory changed")
        yield cache, state, fd
    finally:
        os.close(fd)


def put(state, fd, name, raw, verify_only):
    """Immutable artifacts. The state directory lease serializes creation and recovery."""
    path = state / name
    if not present(path):
        ensure(not verify_only, "Missing saved artifact")
        pending = state / STAGE
        with os.fdopen(os.open(pending, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        ensure(not present(path), "State artifact appeared during write")
        os.replace(pending, path)
        os.fsync(fd)
    ensure(read_file(path, len(raw), state=True) == raw, "Saved artifact disagrees with reconstruction")


class MemoryEDF:
    """Supply the two Path operations in check_mne, with a Linux anonymous file as backing."""

    def __init__(self, folder):
        self.link = folder / "verified.edf"

    def __truediv__(self, name):
        ensure(name == self.link.name, "Unexpected second-reader path")
        return self

    def __fspath__(self):
        return str(self.link)

    def open(self, mode):
        ensure(mode == "xb", "Unexpected second-reader mode")
        self.link.symlink_to(f"/proc/self/fd/{self.fd}")
        return os.fdopen(os.dup(self.fd), "wb")

    def unlink(self):
        self.link.unlink()

    def check(self, data, recording):
        self.fd = os.memfd_create("eeg-stream", flags=os.MFD_CLOEXEC)
        try:
            study.check_mne(data, recording, self)
        finally:
            os.close(self.fd)
            self.link.unlink(missing_ok=True)


def binding(checks):
    files = [Path(p) for p in (__file__, study.__file__, study.source.__file__, study.ranges.__file__,
                               study.motor_release.__file__, study.motor_release.eeg.__file__,
                               study.motor_release.eeg.baseline.__file__)]
    scripts = {p.name: digest(p.read_bytes()) for p in files}
    ensure(scripts["eeg_reliability.py"] == STUDY_SHA, "Pinned EEG analysis changed")
    return dict(schema="eeg-stream-binding-v1", indexSha256=study.source.PIN,
                manifestSha256=digest(canonical(list(checks.items()))),
                imageryModuleSha256=IMAGERY_SHA, protocol=study.PROTOCOL,
                scripts=scripts, numpy=study.np.__version__, scipy=scipy.__version__,
                python=sys.version.split()[0], mne=mne.__version__)


def validate_quality(q):
    ensure(type(q) is dict and set(q) == QUALITY
           and all(type(n) is int and n >= 0 for n in q.values()), "Invalid quality fields")
    s, samples = q["seconds"], q["samples"]
    rate = 128 if q["hz128Files"] else 160
    annotation = q["bytes"] - 256 * 66 - 2 * samples
    ensure(q["files"] == q["hz128Files"] + q["hz160Files"] == 1 and 0 < s
           and q["hz128Seconds"] == s * q["hz128Files"] and q["hz160Seconds"] == s * q["hz160Files"]
           and q["channelSeconds"] == s * 64 and samples == s * 64 * rate
           and annotation >= s * 8 and annotation % (2 * s) == 0 and q["bytes"] <= study.source.LIMIT,
           "Inconsistent file inventory")
    flagged = q["flaggedSeconds"]
    flat, large, rail = q["flatChannelSeconds"], q["largeChannelSeconds"], q["railChannelSeconds"]
    ensure(q["clockFailures"] <= 1 and flagged <= s and flat >= 64 * q["allFlatSeconds"]
           and flat + large <= flagged * 64 and rail <= flagged * 64 and flagged <= flat + large + rail
           and rail <= q["railSamples"] + q["outOfRangeSamples"] <= rail * rate, "Inconsistent quality flags")


def validate_replay(q, row, run):
    if run not in (4, 12):
        ensure(row is None, "Unexpected replay")
    elif q["clockFailures"] or q["seconds"] < 36:
        ensure(type(row) is dict and canonical(row) == b'{"skipped":1}', "Invalid replay exclusion")
    else:
        ensure(type(row) is dict and TRIAL <= set(row)
               and all(type(row[k]) is int and row[k] in (0, 1) for k in TRIAL), "Invalid trial")
        corrected = 1 - row["faultAbstentions"]
        errors = {"rawError", "correctedError"}
        extra = {"correctedRecordings"} | errors if corrected else set()
        ensure(set(row) == TRIAL | extra and row["recordings"] == row["controls"] == 1
               and row["swapsDetected"] + row["swapMisses"] == row["delaysDetected"] + row["delayMisses"] == 1
               and row["exactRecoveries"] <= min(corrected, row["swapsDetected"], row["delaysDetected"]),
               "Inconsistent replay outcomes")
        if corrected:
            ensure(type(row["correctedRecordings"]) is int and row["correctedRecordings"] == 1
                   and all(type(row[k]) is float and math.isfinite(row[k]) and row[k] >= 0 for k in errors),
                   "Invalid paired errors")


def signed(row, key):
    tag = hmac.digest(key, canonical(row), "sha256").hex()
    return canonical(dict(hmacSha256=tag, payload=row)) + b"\n"


def load(state, name, expected, method, key):
    raw = read_file(state / (name + ".json"), ROW_LIMIT, state=True)
    envelope = json.loads(raw)
    ensure(type(envelope) is dict and "payload" in envelope
           and hmac.compare_digest(raw, signed(envelope["payload"], key)), "Counter integrity failure")
    row = envelope["payload"]
    ensure(type(row) is dict and set(row) == {"file", "source", "method", "origin", "quality", "replay"}
           and row["file"] == name and row["source"] == expected
           and row["method"] == method and row["origin"] in ("cache", "stream"), "Counter binding mismatch")
    validate_quality(row["quality"])
    validate_replay(row["quality"], row["replay"], int(name[5:7]))
    return row


def initialize(state, fd, checks, metadata, verify_only):
    allowed = {name + ".json" for name in checks} | {KEY, BINDING, STAGE}
    allowed.update(scope + ext for scope in SCOPES for ext in (".mjs", ".audit.json"))
    names = {p.name for p in state.iterdir()}
    ensure(names <= allowed, "Unrecognized file in dedicated state directory")
    if STAGE in names:
        ensure(not verify_only, "Interrupted write needs recovery")
        read_file(state / STAGE, 65536, state=True)
        (state / STAGE).unlink()
        os.fsync(fd)
        names.remove(STAGE)
    ensure(not names or KEY in names, "Missing original integrity key")
    if KEY not in names:
        put(state, fd, KEY, os.urandom(32), verify_only)
    key = read_file(state / KEY, 32, state=True)
    ensure(len(key) == 32, "Invalid integrity key")
    ensure(names <= {KEY} or BINDING in names, "Missing original method binding")
    put(state, fd, BINDING, signed(metadata, key), verify_only)
    return key


def aggregate(scope, names, rows, metadata):
    """Use canonical study order even if transfers completed in a different order."""
    groups, totals, outcomes = {}, Counter(), {4: Counter(), 12: Counter()}
    people = len({name[:4] for name in names})
    for name in names:
        run = int(name[5:7])
        label = next(label for label, runs in study.GROUPS.items() if run in runs)
        row = rows[name]
        groups.setdefault(label, Counter()).update(row["quality"])
        totals.update(row["quality"])
        if run in outcomes:
            outcomes[run].update(row["replay"])
    ensure(set(groups) == (set(COVERAGE) if scope == "all" else {"unilateralImagery"}), "Missing run group")
    for label, summary in groups.items():
        ensure(summary["files"] == people * len(study.GROUPS[label])
               and tuple(summary[k] for k in ("files", "bytes", "samples")) == COVERAGE[label],
               "Independent group inventory mismatch")
        summary["participants"] = people
    for trial in outcomes.values():
        ensure(trial["recordings"] + trial["skipped"] == people, "Incomplete replay")
    totals["participants"] = people
    return dict(
        schema="eeg-reliability-v1", scope=scope,
        source=dict(title="Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet",
                    doi="https://doi.org/10.13026/C28G6P", license="ODC-By 1.0", indexSha256=study.source.PIN),
        protocol=study.PROTOCOL, scriptSha256=STUDY_SHA, numpyVersion=metadata["numpy"],
        totals=totals, groups=groups,
        crossCheck=dict(method="MNE " + metadata["mne"], files=totals["files"], samples=totals["samples"]),
        replay={f"r{run:02}": study.summarize_replays(value) for run, value in outcomes.items()},
        limitations=[
            "Samples are scalar EEG measurements. Multiple recordings come from the same 109 people.",
            "Flat, rail and large-range flags can overlap. They do not establish signal loss or pathology.",
            "The channel swap and delay are simulated on real EEG with a synchronized reference.",
            "Both replays use the same cohort. Hardware performance and external validity remain untested.",
        ],
    )


def reconcile(state, fd, checks, metadata, key, verify_only, *, cache=None):
    """Read back authenticated counters and reconstruct every saved scope, independent of process state."""
    method = digest(canonical(metadata))
    rows = {name: load(state, name, expected, method, key) for name, expected in checks.items()
            if present(state / (name + ".json"))}
    if cache is not None:
        # Existing counters must never hide a damaged copy in the source cache.
        for name in rows:
            if present(cache / name):
                checked(read_file(cache / name, study.source.LIMIT), checks[name])
    results = {}
    for scope, names in (("imagery", study.source.IMAGERY), ("all", tuple(checks))):
        evidence, audit = scope + ".mjs", scope + ".audit.json"
        if not rows.keys() >= set(names):
            ensure(not any(present(state / n) for n in (evidence, audit)), "Report without complete counters")
            continue
        report = aggregate(scope, names, rows, metadata)
        raw = module(report)
        if scope == "imagery":
            ensure(digest(raw) == IMAGERY_SHA, "Complete imagery report differs from pinned evidence")
        counts = Counter(rows[name]["origin"] for name in names)
        provenance = dict(schema="eeg-stream-audit-v1", scope=scope, binding=metadata, bindingSha256=method,
                          countersSha256=digest(b"".join(canonical(rows[name]) + b"\n" for name in names)),
                          evidenceSha256=digest(raw), cacheFiles=counts["cache"], streamedFiles=counts["stream"],
                          files=len(names), bytes=report["totals"]["bytes"], samples=report["totals"]["samples"])
        put(state, fd, evidence, raw, verify_only)
        put(state, fd, audit, canonical(provenance) + b"\n", verify_only)
        results[scope] = provenance
    return set(rows), results


def transfer(name, expected):
    for attempt in range(3):
        try:
            return study.download(name, expected)
        except (OSError, ValueError) as exc:
            if isinstance(exc, HTTPError) and exc.code not in (408, 429, 500, 502, 503, 504):
                raise
            if isinstance(exc, ValueError) and str(exc) not in ("Repeated empty responses", "Incomplete download"):
                raise
            if attempt == 2:
                raise
            sleep(15 * (attempt + 1))


def checked(data, expected):
    ensure(0 < len(data) <= study.source.LIMIT and digest(data) == expected, "Unexpected EDF digest or size")
    return data


def analyze(cache, name, expected, method, memory, fetch):
    path = cache / name
    if present(path):
        origin, raw = "cache", read_file(path, study.source.LIMIT)
    else:
        ensure(fetch, "Missing recording while offline")
        origin, raw = "stream", transfer(name, expected)
    recording = study.parse(checked(raw, expected))
    memory.check(raw, recording)
    quality = dict(study.quality(recording), bytes=len(raw))
    outcome = study.replay(recording, expected) if int(name[5:7]) in (4, 12) else None
    return dict(file=name, source=expected, method=method, origin=origin, quality=quality, replay=outcome)


def run(cache, state, *, scope="all", fetch=False, verify_only=False, limit=None):
    ensure(scope in SCOPES and (limit is None or type(limit) is int and limit > 0)
           and not (verify_only and (fetch or limit is not None)), "Incompatible stream options")
    with lease(cache, state, verify_only) as (cache, state, fd):
        checks = study.selected(cache, "all")
        ensure(all(re.fullmatch(r"S\d{3}R\d{2}\.edf", name) and re.fullmatch("[0-9a-f]{64}", value)
                   for name, value in checks.items()), "Invalid release manifest")
        metadata = binding(checks)
        method = digest(canonical(metadata))
        key = initialize(state, fd, checks, metadata, verify_only)
        saved, reports = reconcile(state, fd, checks, metadata, key, verify_only, cache=cache)
        if verify_only or scope in reports:
            ensure(scope in reports, "Requested scope incomplete")
            return reports[scope]
        wanted = study.source.IMAGERY if scope == "imagery" else tuple(checks)
        imagery = set(study.source.IMAGERY)
        # Complete the reference comparison first. Within a phase, exhaust local work before network work.
        remaining = sorted((n for n in wanted if n not in saved and (fetch or present(cache / n))),
                           key=lambda n: (n not in imagery, not present(cache / n)))[:limit]
        done = len(saved.intersection(wanted))
        print(f"Verified {done}/{len(wanted)} saved counters", file=sys.stderr, flush=True)
        with TemporaryDirectory(dir="/dev/shm") as folder:
            memory = MemoryEDF(Path(folder))
            for i, name in enumerate(remaining, 1):
                if name not in imagery and "imagery" not in reports and fetch:
                    _, reports = reconcile(state, fd, checks, metadata, key, False)
                    ensure("imagery" in reports, "Imagery comparison incomplete")
                row = analyze(cache, name, checks[name], method, memory, fetch)
                raw = signed(row, key)
                ensure(len(raw) <= ROW_LIMIT, "Oversized recording counters")
                put(state, fd, name + ".json", raw, False)
                load(state, name, checks[name], method, key)
                if i % 10 == 0 or i == len(remaining):
                    print(f"Verified {done + i}/{len(wanted)} counters", file=sys.stderr, flush=True)
        ensure(metadata == binding(study.selected(cache, "all")), "Source manifest or method changed during run")
        _, reports = reconcile(state, fd, checks, metadata, key, False)
        ensure(scope in reports, "Requested scope incomplete. Verified counters retained for resume.")
        return reports[scope]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, help="Existing private flat cache with the pinned SHA256SUMS.txt")
    parser.add_argument("state", type=Path, help="Separate dedicated private counter directory")
    parser.add_argument("--scope", choices=SCOPES, default="all")
    parser.add_argument("--fetch", action="store_true", help="Read verified missing EDFs from the public archive")
    parser.add_argument("--verify-only", action="store_true", help="Check saved counters and artifacts offline")
    parser.add_argument("--limit", type=int, help="Maximum new recordings. Incomplete runs exit nonzero.")
    args = parser.parse_args()
    try:
        print(json.dumps(run(**vars(args)), sort_keys=True))
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Stream stopped ({type(exc).__name__}): {exc}\n")
