"""Bounded, offline replay of a fixed public analysis. Only the parent sees stdout."""
import json
import os
from pathlib import Path
import resource
import sys
import tempfile


def replay(kind, source, scope):
    if kind == "chb-annotations" and scope == "text-summaries-only":
        from chb_annotations import audit
        return audit(source, fetch=False)
    if kind == "eeg-integrity" and scope in ("all", "imagery"):
        from eeg_reliability import audit
        return audit(source, scope, cross_check=True)
    raise ValueError("Unknown method")


def main():
    if not sys.flags.isolated or not sys.platform.startswith("linux"):
        raise SystemExit(2)
    os.umask(0o077)
    kind, path, scope = sys.argv[1:]
    source = Path(path)
    scripts = Path(__file__).resolve().parent
    if not source.is_absolute() or source.resolve(strict=True) != source or not source.is_dir() or (
        source.stat().st_mode & 0o077 or source.is_relative_to(scripts.parent)
    ):
        raise ValueError("Private source directory required")
    sys.path.insert(0, str(scripts))
    # The two reviewed paths explicitly use local reads only. Deny accidental
    # outbound sockets as an extra guard, not a general-purpose sandbox.
    def offline(event, args):
        if event in ("socket.connect", "socket.sendto", "socket.getaddrinfo", "socket.bind"):
            raise PermissionError("Offline analysis")
    sys.addaudithook(offline)
    seconds = 90 if kind == "chb-annotations" else 3600
    resource.setrlimit(resource.RLIMIT_CPU, (seconds, seconds))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    limit = 512 * 2**20 if kind == "chb-annotations" else 4 * 2**30
    resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
    with tempfile.TemporaryDirectory() as scratch:
        os.environ.update(HOME=scratch, XDG_CACHE_HOME=scratch, MPLCONFIGDIR=scratch,
                          MNE_DONTWRITE_HOME="true")
        report = replay(kind, source, scope)
    usage = resource.getrusage(resource.RUSAGE_SELF)
    print(json.dumps(dict(report=report, peakKiB=usage.ru_maxrss,
                          cpuMillis=round(1000 * (usage.ru_utime + usage.ru_stime)),
                          python=".".join(map(str, sys.version_info[:3]))), allow_nan=False))


if __name__ == "__main__":
    try:
        main()
    except MemoryError:
        sys.exit(3)
    except Exception:
        sys.exit(2)
