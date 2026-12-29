"""One fixed slice of the locked CHB-MIT inventory, on a separate Linux tmpfs."""
import argparse
import json
import os
from pathlib import Path
import resource
import shutil
import signal
import subprocess
from tempfile import TemporaryDirectory
from time import monotonic

import chb_extension as study
from chb_signal import require, MAX_EDF

LIMIT = 12
RECEIPT_LIMIT = 4096
DISK_RESERVE = 512 << 20
MEMORY_MINIMUM = 1200 << 20
SCRATCH_MINIMUM = 512 << 20
BASE = Path("/tmp")


class ResourceStop(RuntimeError):
    """Stop the whole batch immediately. Never fall back to the receipt volume."""


def memory():
    for line in Path("/proc/meminfo").read_text().splitlines():
        if line.startswith("MemAvailable:"):
            _, amount, unit = line.split()
            require(unit == "kB", "Unknown memory unit")
            return int(amount) * 1024
    raise ResourceStop("No memory reading")


def check_space(folder, scratch):
    if (scratch.stat().st_dev == folder.stat().st_dev or scratch.is_symlink()
            or scratch.stat().st_uid != os.getuid() or scratch.stat().st_mode & 0o077):
        raise ResourceStop("Private scratch on a separate device required")
    fs = subprocess.check_output(["/usr/bin/stat", "-f", "-c", "%T", str(scratch)], text=True)
    if fs.strip() != "tmpfs":
        raise ResourceStop("Memory-backed scratch required")
    if shutil.disk_usage(folder).free < DISK_RESERVE + (1 << 20):
        raise ResourceStop("Receipt volume reserve")
    if shutil.disk_usage(scratch).free < SCRATCH_MINIMUM or memory() < MEMORY_MINIMUM:
        raise ResourceStop("Temporary space or memory reserve")


def select(records, begin, count):
    require(type(begin) is int and type(count) is int and 0 <= begin < len(records)
            and 1 <= count <= LIMIT and begin + count <= len(records), "Invalid fixed window")
    return tuple(study.order(records))[begin:begin+count]


def store(folder, rec, row, binding):
    format_ = study.original
    payload = dict(binding=binding, receipt=row)
    size = len(format_.canonical(dict(value=payload, sha256=format_.fingerprint(payload))))
    require(size <= RECEIPT_LIMIT, "Receipt limit exceeded")
    format_.save(folder/(rec.digest+".json"), payload)
    directory = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def expired(*_):
    raise ResourceStop("Transfer deadline")


def run(metadata, source, folder, scratch, begin, count, seconds):
    require(type(seconds) is int and 1 <= seconds <= 900, "Invalid batch deadline")
    end = monotonic() + seconds
    records, previous, lock, info, rows = study.snapshot(metadata, source, folder)
    binding = study.original.fingerprint(info)
    attempted = saved = 0
    stopped = None
    failed = []
    positions = select(records, begin, count)
    for offset, rec in enumerate(positions, begin):
        if rec.digest in rows:
            continue
        try:
            check_space(folder, scratch)
            left = end - monotonic()
            if left <= 0:
                expired()
            attempted += 1
            try:
                signal.setitimer(signal.ITIMER_REAL, left)
                row = study.one(rec, lock, scratch)
            except (OSError, ValueError) as ex:
                code = "transfer" if isinstance(ex, OSError) else "input"
                if str(ex) == "Fewer than six distinct selected derivations":
                    code = "derivations"
                failed.append([offset, code])
                continue
            finally:
                signal.setitimer(signal.ITIMER_REAL, 0)
            require(not any(scratch.iterdir()), "Temporary file remained")
            require(info == study.provenance(), "Inputs changed")
            check_space(folder, scratch)
            store(folder, rec, row, binding)
            rows[rec.digest] = row
            saved += 1
            print(json.dumps(dict(offset=offset, **study.aggregate_progress(records, rows))), flush=True)
        except ResourceStop as ex:
            stopped = str(ex)
            break
    require(study.provenance() == info and study.frame(metadata.resolve()) == records, "Study changed")
    require(study.reread(folder, records, previous, lock, binding) == rows, "Replay discrepancy")
    return dict(begin=begin, count=count, attempted=attempted, saved=saved, failures=failed,
                stopped=stopped, **study.aggregate_progress(records, rows))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("metadata", "source", "folder"):
        parser.add_argument(field, type=Path)
    parser.add_argument("--begin", type=int)
    parser.add_argument("--count", type=int)
    parser.add_argument("--seconds", type=int, default=900)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    with study.original.workspace(args.folder) as root:
        if not args.fetch:
            records, *_, rows = study.snapshot(args.metadata, args.source, root)
            print(json.dumps(study.aggregate_progress(records, rows)))
            return 0 if len(rows) == len(records) else 2
        require(args.begin is not None and args.count is not None, "Explicit fixed window required")
        require(not BASE.is_symlink(), "Unsafe temporary path")
        soft, hard = resource.getrlimit(resource.RLIMIT_FSIZE)
        cap = min(v for v in (MAX_EDF, soft, hard) if v != resource.RLIM_INFINITY)
        resource.setrlimit(resource.RLIMIT_FSIZE, (cap, cap))
        signal.signal(signal.SIGALRM, expired)
        with TemporaryDirectory(dir=BASE) as work:
            result = run(args.metadata, args.source, root, Path(work), args.begin, args.count, args.seconds)
            print(json.dumps(result), flush=True)
            return 3 if result["stopped"] else 2 if result["failures"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
