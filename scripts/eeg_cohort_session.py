"""Supervise both offline passes of one frozen EEG cohort. Review one or more complete pairs."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import resource
import signal
import subprocess
import sys
from time import monotonic_ns

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import eeg_cohort_audit as audit
import eeg_development_block as block
import eeg_development_join as development
import eeg_run_restore as files

require = audit.require
digest = audit.digest
raw = audit.refs.canonical
WORKER = HERE/"eeg_cohort_score.py"
PHASES = ("first", "verify")
ARTIFACTS = {"plan.json"} | {phase+suffix for phase in PHASES
                             for suffix in ("-launch.json", "-exit.json", ".json", ".log")}


def read(path):
    with files.reader(path, 32768) as stream:
        return stream.read()


def save(path, data):
    with files.new_file(path) as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def private(path, directory=False):
    info = files.owner(path, directory)
    folder = path if directory else path.parent
    require(not any(os.path.lexists(d/".git") for d in (folder, *folder.parents)))
    return info


def joins(args):
    for path in (args.first_join, args.second_join):
        private(path.parent, True)
        private(path)
    require(not args.first_join.samefile(args.second_join))
    first = read(args.first_join)
    require(digest(first) == args.join_sha256 and first == read(args.second_join),
            "Development reports differ from the reviewed digest")
    return first


def plan(cohort, join, seconds):
    require(cohort in audit.score.DESIGN and type(seconds) is int and 1 <= seconds <= 86400)
    signature = audit.score.locked()
    require(signature["supervisor"] == audit.SCORER)
    return dict(schema="cerebro-cohort-session-v1", cohort=cohort, timeoutSeconds=seconds,
                developmentReportSha256=digest(join), archiveSetSha256=audit.canonical(join)["archiveSetSha256"],
                scorerSha256=audit.SCORER, supervisorSha256=audit.score.digest(Path(__file__)),
                auditSha256=audit.score.digest(Path(audit.__file__)))


def runtime(join):
    require(sys.platform == "linux" and sys.flags.isolated and sys.dont_write_bytecode and
            len(os.sched_getaffinity(0)) == 1, "Pin one CPU and use python -I -B")
    require(block.binding() == audit.canonical(join)["binding"])


def admission(args, join):
    require((args.cohort == "source") == (args.external is None))
    require(args.destination.name not in ("", ".", "..") and not os.path.lexists(args.destination))
    folders = [args.root, args.rehearsal, args.joined, args.phys]
    if args.external is not None:
        folders.append(args.external)
    for folder in [args.training.parent, args.destination.parent, *folders]:
        private(folder, True)
    private(args.training)
    development.distinct([args.training, args.first_join, args.second_join, args.destination, *folders])
    audit.inspect(join, {})
    runtime(join)


def command(args, verify):
    inputs = (args.training, args.root, args.rehearsal, args.joined, args.first_join, args.second_join,
              args.phys, args.destination/"first.json")
    cmd = [sys.executable, "-I", "-B", str(WORKER), args.cohort, *map(str, inputs)]
    if args.external is not None:
        cmd.extend(("--external", str(args.external)))
    if verify:
        cmd.append("--verify")
    return cmd


def launch_record(config, phase):
    return dict(planSha256=digest(raw(config)), phase=phase, verify=phase == "verify")


def timing(log, cohort, phase):
    item = json.loads(log)
    values = {k: item[k] for k in ("elapsedMillis", "peakKiB", "cpuMillis")}
    expected = dict(cohort=cohort, repeated=phase == "verify", **values)
    require(all(type(v) is int and 0 < v <= 10**10 for v in values.values()) and
            log == (json.dumps(expected)+"\n").encode(), "Missing or ambiguous worker timing")
    return values


def execute(args, config, phase):
    root = args.destination
    verify = phase == "verify"
    announce = launch_record(config, phase)
    save(root/(phase+"-launch.json"), raw(announce))
    before = monotonic_ns()
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR") if k in os.environ}
    status, stop = None, "interrupted"
    try:
        with files.new_file(root/(phase+".log")) as log:
            try:
                worker = subprocess.run(command(args, verify), cwd=ROOT, env=env, umask=0o077,
                                        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                        stderr=log, timeout=config["timeoutSeconds"])
                status = worker.returncode
                stop = None if status == 0 else "process-failed"
            except subprocess.TimeoutExpired:
                stop = "timeout"
            finally:
                log.flush()
                os.fsync(log.fileno())
    finally:
        elapsed = (monotonic_ns()-before)//1_000_000
        save(root/(phase+"-exit.json"), raw(dict(**announce, processExit=status,
                                                supervisedMillis=elapsed, stopReason=stop)))
    require(stop is None, "Worker did not complete")
    if verify:
        save(root/"verify.json", worker.stdout)
    else:
        require(not worker.stdout, "Unexpected first-pass output")
    return phase_record(root, config, phase)


def phase_record(root, config, phase):
    announce = launch_record(config, phase)
    require(read(root/(phase+"-launch.json")) == raw(announce))
    exit_raw = read(root/(phase+"-exit.json"))
    elapsed = audit.canonical(exit_raw)["supervisedMillis"]
    expected = dict(**announce, processExit=0, supervisedMillis=elapsed, stopReason=None)
    require(exit_raw == raw(expected) and type(elapsed) is int and elapsed > 0)
    log = read(root/(phase+".log"))
    performance = timing(log, config["cohort"], phase)
    require(performance["elapsedMillis"] <= elapsed+1)
    receipt = read(root/(phase+".json"))
    require(audit.canonical(receipt)["cohort"] == config["cohort"])
    return dict(phase=phase, supervisedMillis=elapsed, logSha256=digest(log),
                reportSha256=digest(receipt), **performance)


def summarize(root, join, completed):
    private(root, True)
    require({p.name for p in root.iterdir()} == (ARTIFACTS | ({"pair.json"} if completed else set())))
    data = read(root/"plan.json")
    config = audit.canonical(data)
    cohort = config["cohort"]
    require(raw(plan(cohort, join, config["timeoutSeconds"])) == data)
    records = [phase_record(root, config, phase) for phase in PHASES]
    first = read(root/"first.json")
    require(first == read(root/"verify.json") and all(r["reportSha256"] == digest(first) for r in records))
    summary = dict(schema="cerebro-cohort-pair-v1", cohort=cohort, planSha256=digest(data),
                   developmentReportSha256=digest(join), reportSha256=digest(first), passes=records,
                   recordedCpuMillis=sum(r["cpuMillis"] for r in records),
                   largestProcessKiB=max(r["peakKiB"] for r in records))
    if completed:
        require(read(root/"pair.json") == raw(summary))
    return summary, first


def review(args, directories):
    require(1 <= len(directories) <= len(audit.score.DESIGN))
    join = joins(args)
    entries = [summarize(root, join, True) for root in directories]
    reports = {item["cohort"]: data for item, data in entries}
    require(len(reports) == len(entries), "Repeated cohort")
    view = audit.inspect(join, reports)
    require(joins(args) == join and [summarize(d, join, True) for d in directories] == entries)
    return dict(schema="cerebro-cohort-session-review-v1", pairs=[item for item, _ in entries],
                studies=view["studies"], missing=view["missing"], limits=view["limits"])


def run(args):
    join = joins(args)
    config = plan(args.cohort, join, args.timeout)
    admission(args, join)
    root = args.destination
    # Cooperate with the development supervisor without taking the checkpoint
    # directory locks that each frozen child acquires itself.
    with args.training.open("rb") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        root.mkdir(mode=0o700)
        save(root/"plan.json", raw(config))
        records = []
        for phase in PHASES:
            require(joins(args) == join and plan(args.cohort, join, args.timeout) == config)
            records.append(execute(args, config, phase))
            if phase == "first":
                audit.inspect(join, {args.cohort: read(root/"first.json")})
            require(joins(args) == join and plan(args.cohort, join, args.timeout) == config)
        summary, first = summarize(root, join, False)
        require(records == summary["passes"])
        audit.inspect(join, {args.cohort: first})
        require(joins(args) == join and summarize(root, join, False) == (summary, first))
        save(root/"pair.json", raw(summary))
    return review(args, [root])


def parse(argv):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    modes = parser.add_subparsers(dest="mode", required=True)
    start = modes.add_parser("run", allow_abbrev=False, help="score and verify one cohort")
    start.add_argument("cohort", choices=audit.score.DESIGN)
    for key in ("training", "root", "rehearsal", "joined"):
        start.add_argument(key, type=Path)
    check = modes.add_parser("review", allow_abbrev=False, help="audit complete sessions without recordings")
    for mode in (start, check):
        mode.add_argument("first_join", type=Path)
        mode.add_argument("second_join", type=Path)
        mode.add_argument("--join-sha256", required=True, help="previously recorded exact join fingerprint")
    start.add_argument("phys", type=Path)
    start.add_argument("destination", type=Path)
    start.add_argument("--external", type=Path)
    start.add_argument("--timeout", type=int, default=3600, help="seconds per worker, default 3600")
    check.add_argument("sessions", type=Path, nargs="+")
    return parser.parse_args(argv)


def cancel(_signum, _frame):
    raise KeyboardInterrupt


def main():
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    signal.signal(signal.SIGTERM, cancel)
    args = parse(sys.argv[1:])
    report = run(args) if args.mode == "run" else review(args, args.sessions)
    sys.stdout.buffer.write(raw(report))


if __name__ == "__main__":
    try:
        main()
    except (Exception, KeyboardInterrupt):
        sys.exit("No verified pair report. Check the approved inputs, runtime and retained private journal.")
