"""Run or resume verified EEG studies in a private directory. No network access by default."""
import argparse
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from physionet_fetch import private, ensure

HERE = Path(__file__).resolve().parent
GROUPS = {
    "position-refits": {"position-unilateral": ["run_refits.py", "unilateral"],
                        "position-bilateral": ["run_refits.py", "bilateral"]},
    "position": {"position": ["run_transfer.py"]},
    "graz": {"calibration": ["graz_b.py"], "matched": ["graz_b_matched.py"]},
    "imagery": {"pca": ["covariance_pca.py"]},
    "refits": {"unilateral": ["cross_task_stability.py", "unilateral"],
               "bilateral": ["cross_task_stability.py", "bilateral"],
               "balance-unilateral": ["history_transfer.py", "unilateral"],
               "balance-bilateral": ["history_transfer.py", "bilateral"]},
    "motor": {"pca": ["covariance_pca.py"], "movement": ["cross_task.py"],
              "history": ["history_balance.py", "--full"]}
}


@contextmanager
def lock(folder):
    fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def verify(key, path):
    ensure(not path.is_symlink() and path.is_file() and path.stat().st_size <= 262144, "Unsafe report")
    subprocess.run(["node", HERE/"check-eeg-replay.mjs", key, path], check=True, stdout=sys.stderr)


def checkpoint(key, command, source, output):
    target = output/(key+".json")
    if target.exists() or target.is_symlink():
        verify(key, target)
        return "verified"
    with TemporaryDirectory(dir=output) as temp:
        path = Path(temp)/target.name
        with path.open("xb") as out:
            subprocess.run([sys.executable, HERE/command[0], source, *command[1:]], check=True, stdout=out)
        verify(key, path)
        os.link(path, target)
    return "created"


def motor_state(source, group, fetch, limit, workers):
    # Release the scientific stack and acquisition buffers before starting a fit.
    args = [sys.executable, HERE/"motor_resume.py", source, "--workers", str(workers),
            "--limit", str(limit)]
    if not fetch:
        args.extend(["--offline", "--status"])
    if group == "imagery":
        args.append("--imagery-only")
    result = subprocess.run(args, stdout=subprocess.PIPE, check=False)
    ensure(result.returncode == 0, "Motor cache check failed. See diagnostic above.")
    return json.loads(result.stdout)


def run(group, source, output, fetch=False, limit=20, workers=2, status=False):
    ensure(group in GROUPS and type(limit) is int and limit > 0 and type(workers) is int and
           1 <= workers <= 8 and not (status and fetch), "Invalid acquisition settings")
    source.mkdir(mode=0o700, exist_ok=True)
    output.mkdir(mode=0o700, exist_ok=True)
    source, output = private(source), private(output)
    ensure(source != output, "Keep source and verified reports separate")
    with lock(output):
        if group == "graz":
            from graz_b_input import stage
            state = stage(source, fetch=fetch, limit=min(18, limit), status=status or not fetch)
            ready = state["complete"]
        else:
            state = motor_state(source, group, fetch, limit, workers)
            ready = state["imageryRemaining"] == 0 if group == "imagery" else state["complete"]
        reports = {}
        for key, command in GROUPS[group].items():
            path = output/(key+".json")
            if status or not ready:
                if path.exists() or path.is_symlink():
                    verify(key, path)
                    reports[key] = "verified"
                else:
                    reports[key] = "absent"
            else:
                reports[key] = checkpoint(key, command, source, output)
        return dict(group=group, cache=state, reports=reports,
                    complete=ready and "absent" not in reports.values())


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("group", choices=GROUPS)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--fetch", action="store_true", help="Allow a bounded batch of publisher downloads")
    parser.add_argument("--limit", type=int, default=20)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--status", action="store_true", help="Check saved work without starting a fit")
    args = parser.parse_args()
    os.environ.update(OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
    print(json.dumps(run(**vars(args)), sort_keys=True))
