"""Recoverable, offline-first acquisition for the unchanged CHB-MIT detector."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import time, sleep

import chb_signal as original
from chb_signal import require
from chb_signal_source import Record
from chb_signal_report import report as enriched_report
import chb_enrichment as sampling


PLAN = "1e8622a03f89f05bc1a4d653814cd57bc57a0686"
METHOD = "95bec1c6fc7fc979931d39e0f9184dfc3045d38ee8c4bcd62f0ffe6a26ad40e6"
THRESHOLD = 4.916757947135587
PINS = {
    "docs/CHB-EXTENSION-PLAN.md": "9d87a79d5edad54d18cf97a544ccd5467bb1e2cfaac32a4a9f01c017a3c171d7",
    "scripts/chb_enrichment.py": "431b30342c6b86dd94765baad912ac71b3558e25eb62182b59306642411b58f0",
    "scripts/chb_signal_fetch.py": "94873fe3a2d727e62b708547634f122d7b68a0dacf39856b8ed119def0afcc41",
    "scripts/chb_signal_report.py": "5ac7c1de4bc90c88d5ece8d50866998a4c44e50b63487534be67c41a6a9aafcf",
    "docs/CHB-SIGNAL-RESULTS.json": sampling.AGGREGATE,
}
S = original.source


def provenance():
    for name, digest in PINS.items():
        require(sha256((S.ROOT/name).read_bytes()).hexdigest() == digest, "Frozen input has changed")
    require(original.np.__version__ == "2.3.5", "Use the frozen NumPy 2.3.5 environment")
    method = original.identity()
    require(method["methodSha256"] == METHOD, "Detector changed")
    return dict(protocol=PLAN, inputs=PINS, driver=sha256(Path(__file__).read_bytes()).hexdigest(), method=method)


def frame(metadata):
    # Eligibility and case linkage come from the published design audit.
    population = sampling.inventory(metadata)
    manifest = S.checked(metadata, "SHA256SUMS.txt", S.MANIFEST, False)
    paths = {path: digest for digest, path in (line.split() for line in manifest.decode("ascii").splitlines() if line)}
    summaries = {}
    for item in S.FILES[2:]:
        for name, duration, events, _ in S.rows(S.checked(metadata, item, paths[item], False)):
            path = item[:5] + "/" + name
            digest = paths.get(path)
            if digest is not None:
                summaries[digest] = path, duration, tuple(events)
    records = []
    for person, group in enumerate(population, 7):
        for row in group:
            path, duration, events = summaries[row.digest]
            require(duration == row.seconds and len(events) == row.events, "Source discrepancy")
            records.append(Record(path, row.digest, paths.get(path+".seizures"), duration, events, person, False))
    require((len(records), sum(bool(r.events) for r in records), sum(r.seconds for r in records),
             sum(len(r.events) for r in records)) == (473, 92, 2083599, 128), "Frame totals changed")
    require(len({r.digest for r in records}) == len(records), "Nonunique files")
    return tuple(records)


def order(records):
    def rank(record):
        return sha256(("cerebro-chb-extend-1|" + record.digest).encode("ascii")).digest()
    for positive in (True, False):
        groups = [sorted([r for r in records if r.person == person and bool(r.events) == positive], key=rank)
                  for person in range(7, 22)]
        for slot in range(max(map(len, groups))):
            for group in groups:
                if slot < len(group):
                    yield group[slot]


def key_for(rec, lock):
    return dict(method=lock["method"], edf=rec.digest, annotation=rec.annotation, lock=original.fingerprint(lock))


def check_row(row, rec, lock):
    original.validate(row, key_for(rec, lock), rec)
    require(set(row) == {"key", "calibration", "summary", "timing", "metrics"} and
            set(row["metrics"]) == {"alarms","events","matched","missed","falseAlarms","latencies"} and
            set(row["timing"]) == {"markerDifferences","maximumMarkerShiftSamples"} and
            set(row["summary"]) == {"bytes","seconds","channels","samples","summarySeconds","clockShiftSeconds",
                                    "qualitySeconds","readySeconds","warmupSeconds","unreadyAfterWarmup",
                                    "checkedChannelSeconds"}, "Unexpected receipt fields")


def prior_data(metadata, source, records):
    with original.workspace(source) as root:
        saved, values, lock = original.study(metadata, root)
    require(lock["threshold"] == THRESHOLD and lock["method"]["methodSha256"] == METHOD,
            "Original calibration or source mismatch")
    stored = sampling.checked(S.ROOT/"docs/CHB-SIGNAL-RESULTS.json", sampling.AGGREGATE)
    require(original.canonical(enriched_report(saved, values, lock)) == original.canonical(json.loads(stored)),
            "Previous report did not reproduce")
    present = {r.digest: row for r, row in zip(saved, values) if not r.development}
    require(len(present) == 30 and {r for r in saved if not r.development} <= set(records),
            "Files missing from the published evaluation")
    for rec in records:
        if rec.digest in present:
            check_row(present[rec.digest], rec, lock)
    return present, lock


def reread(folder, records, previous, lock, binding):
    expected = {r.digest+".json": r for r in records if r.digest not in previous}
    rows = dict(previous)
    for path in folder.iterdir():
        require(path.name in expected and not path.is_symlink() and path.is_file()
                and path.stat().st_uid == os.getuid() and not path.stat().st_mode & 0o077,
                "Unexpected or nonprivate file in receipt directory")
        rec = expected[path.name]
        wrapped = original.load(path)
        require(set(wrapped) == {"binding", "receipt"} and wrapped["binding"] == binding, "Study lock changed")
        row = wrapped["receipt"]
        check_row(row, rec, lock)
        rows[rec.digest] = row
    return rows


def distinct(*roots):
    for i, a in enumerate(roots):
        for b in roots[:i]:
            require(not a.resolve().is_relative_to(b.resolve()) and not b.resolve().is_relative_to(a.resolve()),
                    "Use distinct, non-nested private folders")


def snapshot(metadata, source, folder):
    distinct(metadata, source, folder)
    meta = metadata.resolve()
    info = provenance()
    records = frame(meta)
    previous, lock = prior_data(meta, source, records)
    binding = original.fingerprint(info)
    require(info == provenance(), "Study inputs changed")
    rows = reread(folder, records, previous, lock, binding)
    return records, previous, lock, info, rows


def one(rec, lock, scratch):
    # Never name the temporary waveform. The existing process closes it before returning.
    result = original.process(scratch, rec, lock["threshold"], None)
    row = dict(result, key=key_for(rec, lock))
    check_row(row, rec, lock)
    return row


def aggregate_progress(records, rows):
    return dict(verified=len(rows), total=len(records), positive=sum(bool(r.events) for r in records if r.digest in rows),
                samples=sum(row["summary"]["samples"] for row in rows.values()),
                bytes=sum(row["summary"]["bytes"] for row in rows.values()))


def acquire(metadata, source, folder, scratch, workers, limit, deadline):
    require(workers in (1, 2) and (limit is None or type(limit) is int and limit > 0), "Invalid operator limits")
    records, previous, lock, info, rows = snapshot(metadata, source, folder)
    binding = original.fingerprint(info)
    pending = [r for r in order(records) if r.digest not in rows][:limit]
    failures = Counter()

    def update():
        print(json.dumps(dict(at=datetime.now(timezone.utc).isoformat(),
                              failures=dict(failures), **aggregate_progress(records, rows))), flush=True)

    update()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        active = {}
        while active or pending:
            while pending and len(active) < workers and time() < deadline:
                # Memory-backed temporary files still consume memory. Respect other local research jobs.
                mem = Path("/proc/meminfo")
                if mem.exists():
                    available = int(mem.read_text().split("MemAvailable:")[1].split()[0])
                    if available < 900000 + len(active) * 240000:
                        break
                rec = pending.pop(0)
                active[pool.submit(one, rec, lock, scratch)] = rec
            if not active:
                if time() >= deadline:
                    break
                sleep(10)
                continue
            finished, _ = wait(active, return_when=FIRST_COMPLETED)
            for job in finished:
                rec = active.pop(job)
                try:
                    row = job.result()
                except (OSError, ValueError) as exc:
                    # A failed object may be retried on the next invocation. No imputed row is created.
                    reason = "transfer" if isinstance(exc, OSError) else "input-check"
                    known = {"Binary timing discrepancy", "Binary and summary markers disagree",
                             "Fewer than six distinct selected derivations", "Unresolved file duration discrepancy",
                             "Unexpected EEG units", "Unexpected EDF dimensions or record interval",
                             "Inconsistent object length", "Source object digest changed",
                             "Unexpected byte range", "No transfer progress", "Insufficient temporary space"}
                    if str(exc) in known:
                        reason = str(exc)
                    failures[reason] += 1
                    print(f"Unresolved {reason} at frame position {records.index(rec)+1}", file=sys.stderr, flush=True)
                    update()
                    continue
                require(provenance() == info, "Source or runtime changed during acquisition")
                original.save(folder/(rec.digest+".json"), dict(binding=binding, receipt=row))
                directory = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
                try:
                    os.fsync(directory)
                finally:
                    os.close(directory)
                rows[rec.digest] = row
                update()
    require(info == provenance() and records == frame(metadata.resolve()), "Study changed")
    require(reread(folder, records, previous, lock, binding) == rows, "Receipt replay discrepancy")
    return len(records) == len(rows)


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("metadata", type=Path)
    p.add_argument("prior", type=Path)
    p.add_argument("folder", type=Path)
    p.add_argument("--fetch", action="store_true")
    p.add_argument("--workers", type=int, choices=(1, 2), default=1)
    p.add_argument("--limit", type=int)
    p.add_argument("--stop-utc", help="Stop starting new objects by this UTC time, YYYY-MM-DDTHH:MM:SSZ")
    args = p.parse_args()
    deadline = (datetime.strptime(args.stop_utc, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()
                if args.stop_utc else float("inf"))
    with original.workspace(args.folder) as folder:
        if args.fetch:
            with TemporaryDirectory() as temp:
                complete = acquire(args.metadata, args.prior, folder, Path(temp), args.workers,
                                   args.limit, deadline)
        else:
            records, _, _, _, rows = snapshot(args.metadata, args.prior, folder)
            print(json.dumps(aggregate_progress(records, rows), sort_keys=True))
            complete = len(rows) == len(records)
    return 0 if complete else 2


if __name__ == "__main__":
    raise SystemExit(main())
