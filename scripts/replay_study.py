"""One isolated pass of a fixed public study. Only the parent can confirm a repeated result."""
import json
import os
from pathlib import Path
import resource
import sys
import tempfile

SCOPES = {
    "state-donors": "desikan-budget-v1",
    "epi-motion": "water-motion-v1",
    "neonatal-intervals": "interval-overlap-v1",
}


def calculate(kind, cache):
    if kind == "neonatal-intervals":
        from neonatal_intervals import evaluate, encode
        return encode(evaluate(cache)).decode("utf-8")
    if kind == "epi-motion":
        from epi_motion_recovery import run, memory
    elif kind == "state-donors":
        from state_donors import run, memory
    else:
        raise ValueError("Unsupported study")
    text = json.dumps(run(cache), sort_keys=True, indent=2, allow_nan=False)+"\n"
    memory()
    return text


def over_budget(kind, peak):
    return peak >= 260*1024 or (kind == "epi-motion" and peak*1024 >= 200_000_000)


def main(args):
    if not (sys.platform == "linux" and sys.flags.isolated and sys.dont_write_bytecode and
            sys.version_info[:3] == (3, 12, 16) and len(args) == 3 and SCOPES.get(args[0]) == args[2]):
        return 2
    os.umask(0o077)
    script = Path(__file__).resolve().parent
    kind, path, _ = args
    root = Path(path)
    if (not root.is_absolute() or root.resolve(strict=True) != root or not root.is_dir() or
            root.stat().st_uid != os.getuid() or root.stat().st_mode & 0o077 or
            root.is_relative_to(script.parent) or script.parent.is_relative_to(root)):
        return 2
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_CPU, (180, 180))
    resource.setrlimit(resource.RLIMIT_AS, (2 * 2**30, 2 * 2**30))
    for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                 "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[name] = "1"
    blocked = []

    def audit(event, args):
        if event in ("socket.connect", "socket.sendto", "socket.getaddrinfo", "socket.bind",
                     "os.system", "os.exec", "os.fork", "os.posix_spawn", "subprocess.Popen"):
            blocked.append(True)
            raise PermissionError("Offline calculation required")

    sys.addaudithook(audit)
    sys.path.insert(0, str(script))
    with tempfile.TemporaryDirectory() as scratch:
        os.environ.update(HOME=scratch, XDG_CACHE_HOME=scratch, MPLCONFIGDIR=scratch)
        text = calculate(kind, root)
    usage = resource.getrusage(resource.RUSAGE_SELF)
    if blocked or not 0 < len(text.encode("utf-8")) <= 32768:
        return 2
    if over_budget(kind, usage.ru_maxrss):
        return 3
    print(json.dumps(dict(serialized=text, peakKiB=usage.ru_maxrss,
                          cpuMillis=round(1000 * (usage.ru_utime + usage.ru_stime)),
                          python=".".join(map(str, sys.version_info[:3]))), allow_nan=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv[1:]))
    except MemoryError:
        raise SystemExit(3)
    except Exception:
        # The locked studies can also signal their own peak-memory limit before returning.
        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        kind = sys.argv[1] if len(sys.argv) > 1 else ""
        raise SystemExit(3 if over_budget(kind, peak) else 2)
