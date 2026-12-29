"""Linux resource accounting for one fixed replay invocation. No user command."""
import json
import os
from pathlib import Path
import resource
import select
import signal
import sys


def main():
    if not (sys.platform.startswith("linux") and sys.flags.isolated and sys.dont_write_bytecode):
        return 4
    if len(sys.argv) != 4 or (sys.argv[1], sys.argv[3]) not in {
            ("epi-motion", "water-motion-v1"), ("state-donors", "desikan-budget-v1"),
            ("neonatal-intervals", "interval-overlap-v1"), ("neonatal-agreement", "three-observers-v4"),
            ("chb-annotations", "text-summaries-only"), ("eeg-integrity", "imagery"), ("eeg-integrity", "all")}:
        return 4
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    runner = str(Path(__file__).resolve().with_name(
        "replay_study.py" if sys.argv[1] in {"epi-motion", "state-donors", "neonatal-intervals"} else
        "replay_observers.py" if sys.argv[1] == "neonatal-agreement" else "replay_cpu.py"))
    # FD 3 connects only this monitor and the Node parent. Never give it to the analysis.
    os.set_inheritable(3, False)
    child = os.fork()
    if child == 0:
        try:
            os.close(3)
            os.execv(sys.executable, [sys.executable, "-I", "-B", runner, *sys.argv[1:]])
        finally:
            os._exit(4)
    pid = 0
    try:
        while True:
            pid, status, usage = os.wait4(child, os.WNOHANG)
            if pid:
                break
            # A cancellation byte or parent exit stops the unreaped child we own.
            if select.select([3], [], [], .05)[0]:
                os.read(3, 1)
                break
    finally:
        if not pid:
            os.kill(child, signal.SIGKILL)
            pid, status, usage = os.wait4(child, 0)
    row = dict(cpuMicros=round(1_000_000*(usage.ru_utime + usage.ru_stime)), peakKiB=usage.ru_maxrss)
    try:
        os.write(3, json.dumps(row, separators=(",", ":")).encode())
    except OSError:
        pass  # The worker can still publish a valid result without a resource measurement.
    code = os.waitstatus_to_exitcode(status)
    return code if code in (0, 2, 3) else 4


if __name__ == "__main__":
    raise SystemExit(main())
