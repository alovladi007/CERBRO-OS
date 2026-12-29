"""Bounded, serial continuation of the frozen five-fold CPU rebuild from an exact checkpoint."""
from hashlib import sha256
from pathlib import Path
import argparse
import fcntl
import json
import os
import re
import resource
import shutil
import signal
import stat
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
INSPECTOR = "ec5ac5506f6062bc3613c8c576be5e5c6ce25a240f8fbc6ae6b7de7a75376ecd"
DRIVER = "89444a82e30491156a64c83c8813d55b1422b18946e60e3e98b4e2ec0498bb94"
PLAN = "c106407ed58eebcc00c74fbeb8e183c330597aff"
TOOLS = {"inspect": ("eeg_development_progress.py", INSPECTOR), "train": ("eeg_development_block.py", DRIVER)}
MIB = 2 ** 20
CANCEL = False


def require(ok):
    if not ok:
        raise ValueError("The recorded state did not verify")


def number(v, low=0, high=10**10):
    return type(v) is int and low <= v <= high


def fingerprint(data):
    return sha256(data).hexdigest()


def raw(obj):
    return json.dumps(obj, sort_keys=True, allow_nan=False, separators=(",", ":")).encode()


def save(folder, name, data):
    """Never insert an operator file into the frozen training inventory."""
    with (folder/name).open("xb") as f:
        f.write(data if isinstance(data, bytes) else raw(data)+b"\n")
        f.flush()
        os.fsync(f.fileno())
    fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def tool(kind):
    name, pin = TOOLS[kind]
    path = HERE/name
    require(path.resolve(strict=True) == path and path.is_file() and fingerprint(path.read_bytes()) == pin)
    return path


def private(paths):
    training, work, history = paths
    for p in (training.parent, training, work, history):
        require(p.is_absolute() and p.resolve(strict=True) == p and not p.is_relative_to(ROOT))
        s = p.stat()
        require(s.st_uid == os.getuid() and not s.st_mode & 0o077)
    require(training.is_file() and training.stat().st_nlink == 1 and work.is_dir() and history.is_dir())
    for location in (training.parent, work, history):
        require(not any((p/".git").exists() for p in (location, *location.parents)))
    for p in paths:
        require(all(not p.is_relative_to(q) for q in paths if p != q))
    require(len(set(paths)) == 3 and not any(history.iterdir()))


def stamps(args):
    """Detect changes during admission waits. Frozen readers still validate all file contents."""
    state = {}
    def stamp(path, directory):
        info = path.lstat()
        require((stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)) and
                info.st_uid == os.getuid() and not info.st_mode & 0o077)
        state[path] = info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns
        require(len(state) <= 5250)
    require(args.training.resolve(strict=True) == args.training and args.work.resolve(strict=True) == args.work)
    stamp(args.training, False)
    stamp(args.work, True)
    for i in range(1,6):
        fold = args.work/f"fold-{i}"
        stamp(fold, True)
        for file in fold.iterdir():
            stamp(file, file.name == "checkpoints")
        for file in (fold/"checkpoints").iterdir():
            stamp(file, False)
    return state


def headroom(work, history):
    with open("/proc/meminfo", encoding="ascii") as f:
        memory = next(int(l.split()[1]) * 1024 for l in f if l.startswith("MemAvailable:"))
    with open("/proc/vmstat", encoding="ascii") as f:
        kills = next(int(l.split()[1]) for l in f if l.startswith("oom_kill "))
    return memory//MIB, min(shutil.disk_usage(p).free for p in (work, history))//MIB, kills


def admission(samples, required_memory, required_space):
    return len(samples) >= 6 and all(m >= required_memory and d >= required_space and k == samples[-1][2]
                                     for m, d, k in samples[-6:])


def wait_for_room(args, kind):
    samples = []
    stop = time.monotonic()+args.wait
    while not CANCEL and time.monotonic() <= stop:
        samples.append(headroom(args.work, args.history))
        if admission(samples, args.memory_mib if kind == "train" else 1280, args.free_mib):
            return samples[-1]
        time.sleep(2)
    return None


def decode_progress(data, status):
    require(0 < len(data) <= 16384 and status in (0, 2))
    doc = json.loads(data)
    require(raw(doc)+b"\n" == data and doc.pop("sha256") == fingerprint(raw(doc)))
    require(doc["schema"] == "cerebro-development-progress-v1" and doc["inspectorSha256"] == INSPECTOR
            and doc["binding"]["blockSha256"] == DRIVER and doc["binding"]["plan"] == PLAN)
    require([r["fold"] for r in doc["folds"]] == list(range(1, 6)))
    total = doc["totals"]
    require(total["candidateForJoin"] is (status == 0) and total["sameEpochGaps"] == 0)
    for r in doc["folds"]:
        timing = r["timing"]
        require(timing["finalReceipt"] is (r["fits"] == 20) and timing["sameEpochGaps"] == 0)
        require(number(r["fits"],0,20) and number(r["checkpointEpochs"],0,40))
        require(r["completedEpochs"] == r["fits"]*40+r["checkpointEpochs"] ==
                timing["epochsWithTiming"]+timing["epochsWithoutTiming"])
        require(r["pairs"] == r["fits"]//2 and
                r["missingFits"] == len(r["missing"]) == 20-r["fits"]-int(r["checkpointEpochs"]>0) and
                (r["checkpoint"] is None) == (r["checkpointEpochs"] == 0))
    require(total["remainingEpochs"] == 4000-sum(r["completedEpochs"] for r in doc["folds"]))
    require(total["remainingFits"] == 100-sum(r["fits"] for r in doc["folds"]))
    require((total["remainingFits"] == 0) == (status == 0))
    return doc


def select_fold(doc):
    # Finish any terminal checkpoints, then the fold with the least work
    # remaining. Never change the order of starts/windows inside a fold.
    remaining = [r for r in doc["folds"] if r["fits"] < 20]
    require(bool(remaining) is not doc["totals"]["candidateForJoin"])
    if not remaining:
        return None
    return min(remaining, key=lambda r: (r["checkpointEpochs"] != 40, 800-r["completedEpochs"], r["fold"]))["fold"]


def counters(row):
    return {k: row[k] for k in ("fits", "pairs", "checkpointEpochs", "completedEpochs", "missingFits")}


def reconcile(before, after, number_fold, output, status):
    """Accept exactly one new timing record in the selected fold."""
    require(status in (0, 1) and number(number_fold, 1, 5) and before["binding"] == after["binding"])
    require(all(raw(a) == raw(b) for i,(a,b) in enumerate(zip(before["folds"],after["folds"],strict=True),1)
                if i != number_fold))
    a = before["folds"][number_fold-1]
    b = after["folds"][number_fold-1]
    require(a["fits"] < 20 and b["fits"] >= a["fits"] and (b["fits"] == 20) == (status == 0))
    prior, latest = a["timing"], b["timing"]
    r = json.loads(output)
    gained = b["completedEpochs"]-a["completedEpochs"]
    require(gained > 0 or (gained == 0 and a["checkpointEpochs"] == 40 and b["fits"] == a["fits"]+1))
    costs = {k:r[k] for k in ("elapsedMillis", "peakKiB", "processCpuMillis")}
    require(all(number(c,1) for c in costs.values()))
    expected = dict(fold=number_fold, prior=counters(a), current=counters(b),
                    complete=status == 0, newEpochs=gained, **costs)
    require(output == json.dumps(expected, allow_nan=False, sort_keys=True).encode()+b"\n")
    require(latest["blocks"] == prior["blocks"]+1 and latest["tailGapEpochs"] == 0 and
            latest["epochsWithTiming"] == prior["epochsWithTiming"]+gained and
            latest["epochsWithoutTiming"] == prior["epochsWithoutTiming"])
    require(latest["largestRecordedProcessKiB"] == max(prior["largestRecordedProcessKiB"] or 0,r["peakKiB"]))
    for counter, key in (("summedBlockMillis","elapsedMillis"), ("recordedCpuMillis","processCpuMillis")):
        require(latest[counter] == (prior[counter] or 0)+r[key])
    return expected


def stop_child(child):
    if child.poll() is None:
        child.terminate()
        try:
            child.wait(timeout=10)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


def execute(args, phase, sequence, fold=None, approved=None):
    label = f"{sequence:03d}-{phase}"
    room = wait_for_room(args, phase)
    if room is None:
        return None
    path = tool(phase)
    require(phase == "train" or (phase == "inspect" and fold is None))
    cmd = [sys.executable,"-I","-B",str(path),str(args.training),str(args.work)]
    if phase == "train":
        require(number(fold, 1, 5) and approved == stamps(args))
        cmd += [str(fold),"--seconds",str(args.seconds)]
    announce = dict(fold=fold, phase=phase, ordinal=sequence,
                    budgetSeconds=args.seconds if phase == "train" else None)
    save(args.history,label+"-launch.json",announce)
    start = time.monotonic()
    limit = (args.seconds if phase == "train" else 0)+240
    filename = args.history/(label+".out")
    reason = None
    with filename.open("xb") as out, (args.history/(label+".err")).open("xb") as err:
        require(not CANCEL)
        child = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=out, stderr=err)
        try:
            while child.poll() is None:
                memory, disk, kills = headroom(args.work,args.history)
                if CANCEL:
                    reason = "cancelled"
                elif memory < 1024 or disk < 120 or (kills != room[2] and memory < 1408):
                    reason = "resource-stop"
                elif time.monotonic()-start > limit:
                    reason = "overrun"
                if reason:
                    break
                time.sleep(.5)
        finally:
            stop_child(child)
        out.flush()
        os.fsync(out.fileno())
    status = child.returncode
    if reason is None and status not in ((0,2) if phase=="inspect" else (0,1)):
        reason = "process-stop"
    observation = dict(**announce, processExit=status, supervisedMillis=round(1000*(time.monotonic()-start)),
                       stopReason=reason)
    save(args.history,label+"-exit.json",observation)
    require(reason is None and filename.stat().st_size <= 16384 and tool(phase)==path)
    return filename.read_bytes(), status


def session(args):
    history = args.history
    report = dict(schema="cerebro-development-session-v1", plan=PLAN, progressOperator=INSPECTOR,
                  trainingOperator=DRIVER, approvedProgressSha256=args.progress_sha256,
                  requestedBlocks=args.blocks, secondsPerBlock=args.seconds if args.blocks else None,
                  latestProgressSha256=None, plannedFold=None, blocks=[], candidateForJoin=False,
                  scoredPeople=0, independentValidation=False)

    def finish(reason):
        report["stoppedAt"] = reason
        save(history,"summary.json",report)
        return report

    def inventory(ordinal):
        initial = stamps(args)
        output = execute(args,"inspect",ordinal)
        if output is None:
            return None, None, None
        doc = decode_progress(*output)
        require(initial == stamps(args))
        return doc, fingerprint(output[0]), initial

    current, expected, approved = inventory(0)
    if current is None:
        return finish("cancelled" if CANCEL else "no-admission")
    require(expected == args.progress_sha256)
    for index in range(args.blocks+1):
        next_fold = select_fold(current)
        report.update(latestProgressSha256=expected, plannedFold=next_fold,
                      candidateForJoin=current["totals"]["candidateForJoin"],
                      remainingEpochs=current["totals"]["remainingEpochs"],
                      remainingFits=current["totals"]["remainingFits"])
        if next_fold is None:
            return finish("join-review")
        if CANCEL or index == args.blocks:
            return finish("cancelled" if CANCEL else "block-budget" if index else "inspection-only")
        event = execute(args,"train",index+1,next_fold,approved)
        if event is None:
            return finish("cancelled" if CANCEL else "no-admission")
        following, observed, approved = inventory(index+1)
        # A completed training process can precede an interrupted inspection.
        # Preserve its receipts, withhold the whole summary and require review.
        require(following is not None)
        receipt = reconcile(current, following, next_fold, *event)
        row = dict(before=expected, after=observed, receipt=receipt)
        save(history,f"{index+1:03d}-verified.json",row)
        report["blocks"].append(row)
        current, expected = following, observed
    raise ValueError("Unreachable")


def cancel(*_):
    global CANCEL
    CANCEL = True


def parse(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    for path in ("training","work","history"):
        parser.add_argument(path, type=Path)
    parser.add_argument("--progress-sha256", required=True, help="Expected original progress file, including LF")
    parser.add_argument("--blocks", type=int, default=0, help="0 only inspects. At most 24 serial training blocks.")
    parser.add_argument("--seconds", type=int, help="Budget per training block, 60 to 1800 seconds")
    parser.add_argument("--wait", type=int, default=120, help="Admission wait per invocation in seconds")
    parser.add_argument("--memory-mib", type=int, default=2048, help="Minimum host memory available before training")
    parser.add_argument("--free-mib", type=int, default=512, help="Minimum free space on both filesystems")
    args = parser.parse_args(argv)
    require(re.fullmatch("[0-9a-f]{64}",args.progress_sha256) and number(args.blocks,0,24)
            and (number(args.seconds,60,1800) if args.blocks else args.seconds is None)
            and number(args.wait,12,3600) and number(args.memory_mib,1792,10**8)
            and number(args.free_mib,192,10**8))
    return args


def main(argv):
    args = parse(argv)
    require(sys.platform=="linux" and sys.flags.isolated and sys.dont_write_bytecode and
            len(os.sched_getaffinity(0)) == 1)
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    os.environ.update(MALLOC_ARENA_MAX="2")
    private([args.training,args.work,args.history])
    for kind in TOOLS:
        tool(kind)
    signal.signal(signal.SIGTERM,cancel)
    signal.signal(signal.SIGINT,cancel)
    # Separate supervisors for the same root must not compete between tasks.
    # The frozen operators still exclusively lock actual fold data.
    with args.training.open("rb") as guard:
        fcntl.flock(guard,fcntl.LOCK_EX | fcntl.LOCK_NB)
        result = session(args)
    sys.stdout.buffer.write(raw(result)+b"\n")
    return 0 if result["candidateForJoin"] else 2


if __name__ == "__main__":
    try:
        code = main(sys.argv[1:])
    except Exception:
        sys.exit("No session summary. Preserve all evidence and recheck the paused workspace before retrying.")
    raise SystemExit(code)
