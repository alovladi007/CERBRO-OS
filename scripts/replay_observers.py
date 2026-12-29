"""Restricted offline replay of the published observer-label comparison."""
import json
import os
from pathlib import Path
import resource
import sys
import tempfile


def offline(event, args):
    if event in ("socket.connect", "socket.sendto", "socket.getaddrinfo", "socket.bind",
                 "subprocess.Popen", "os.system", "os.exec", "os.fork", "os.posix_spawn"):
        raise PermissionError("Offline label replay")


def main():
    if not (sys.platform.startswith("linux") and sys.flags.isolated and sys.dont_write_bytecode):
        return 2
    os.umask(0o077)
    kind, path, scope = sys.argv[1:]
    if (kind, scope) != ("neonatal-agreement", "three-observers-v4"):
        return 2
    scripts = Path(__file__).resolve().parent
    root = Path(path)
    if (not root.is_absolute() or root.resolve(strict=True) != root or not root.is_dir()
            or root.stat().st_uid != os.getuid() or root.stat().st_mode & 0o077
            or root.is_relative_to(scripts.parent)):
        return 2
    resource.setrlimit(resource.RLIMIT_CPU, (180, 180))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_AS, (2 * 2**30, 2 * 2**30))
    sys.addaudithook(offline)
    sys.path.insert(0, str(scripts))
    with tempfile.TemporaryDirectory() as scratch:
        os.environ.update(HOME=scratch, XDG_CACHE_HOME=scratch, MPLCONFIGDIR=scratch)
        import numpy
        import scipy
        if (sys.version_info[:2], numpy.__version__, scipy.__version__) != ((3, 12), "2.3.5", "1.17.0"):
            return 2
        from neonatal_agreement import run
        result = run(root)
    usage = resource.getrusage(resource.RUSAGE_SELF)
    print(json.dumps(dict(report=result, peakKiB=usage.ru_maxrss,
                          cpuMillis=round(1000 * (usage.ru_utime + usage.ru_stime)),
                          python=".".join(map(str, sys.version_info[:3]))), allow_nan=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except MemoryError:
        raise SystemExit(3)
    except Exception:
        raise SystemExit(2)
