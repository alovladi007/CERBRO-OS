"""Check a pinned Node history offline and emit one aggregate for one candidate."""
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import node_qualification as node

ledger, require = node.ledger, node.require
SCHEMA = "cerebro-node-qualification-audit-v1"
RUNNER = ("node_qualification.py", "node_tap.py", "qualification.py",
          "qualification_resume.py", "qualification_audit.py")
GATES = ("postgres", "static", "walking")


def pin(value):
    return isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value) and value != "0"*64


def runner_identity(stamps):
    return ledger.digest({name:node.fingerprint(HERE/name, stamps, ledger.MIB) for name in RUNNER})


def discovery(args, source):
    with node.audit.candidate_root(source):
        source_pin, stamps = ledger.source_tree(args.commit, args.tree, args.archive)
    require(source_pin == args.source_sha256)
    catalog = ledger.q.discover(source)
    paths = catalog["groups"]["node"]
    # Compare to raw inventory separately, including a suite hidden from ordinary traversal.
    found = {p.relative_to(source).as_posix() for p in stamps
             if p.name.endswith(".test.mjs") and p.relative_to(source).parts[0] in {"tests", "integrations"}}
    require(0 < len(paths) <= 4096 and len(found) == len(paths) and found == set(paths))
    require(all(sha256((source/p).read_bytes()).hexdigest() == catalog["sourceSha256"][p] for p in paths))
    candidate = dict(commit=args.commit, tree=args.tree, sourceSha256=source_pin,
                     discoverySha256=ledger.digest(catalog))
    return candidate, stamps, paths, node.gated(source, paths)


def read_receipt(path, expected):
    require(path.is_absolute() and path.resolve(strict=True) == path)
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 32768)
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW), "rb") as f:
        require(ledger.stamp(info) == ledger.stamp(os.fstat(f.fileno())))
        raw = f.read(32769)
        require(len(raw) == info.st_size and ledger.stamp(info) == ledger.stamp(os.fstat(f.fileno())))
    require(sha256(raw).hexdigest() == expected)
    report = json.loads(raw)
    require(raw == (json.dumps(report, sort_keys=True, allow_nan=False)+"\n").encode("ascii"))
    return report, ledger.stamp(info)


def scope(receipt, binding, paths, gates):
    """The opaque runtime digest by itself cannot prove which switches an operator supplied."""
    if receipt is None:
        return set()
    enabled = receipt["enabledGates"]
    require(type(enabled) is list and enabled == sorted(set(enabled)) and set(enabled) <= set(GATES))
    blocked = {i for i, gate in gates.items() if gate not in enabled}
    required = dict(binding, initialCheckpointSha256=ledger.digest(binding), files=len(paths),
                    fileListSha256=ledger.digest(paths), blockedFiles=len(blocked),
                    blockedByGate=dict(Counter(gates[i] for i in blocked)), releaseApproved=False)
    require(ledger.encode({key:receipt[key] for key in required}) == ledger.encode(required))
    require(type(receipt["postgresTcp"]) is bool and (not receipt["postgresTcp"] or "postgres" in enabled))
    require(type(receipt["heapMiB"]) is int and 64 <= receipt["heapMiB"] <= 512 and
            re.fullmatch(r"v(20|22|24)\.[0-9]+\.[0-9]+", receipt["node"]))
    selected, unavailable = receipt["selectedFiles"], receipt["blockedSelectedFiles"]
    require(type(selected) is int and 0 < selected <= len(paths) and pin(receipt["selectionSha256"]))
    require(type(unavailable) is int and max(0, selected+len(blocked)-len(paths)) <= unavailable <= min(selected, len(blocked)))
    if selected == len(paths):
        require(receipt["selectionSha256"] == ledger.digest(list(range(selected))))
    return blocked


def confirm_receipt(receipt, totals):
    if receipt is None:
        return
    base = {"schema","commit","tree","sourceSha256","discoverySha256","runtimeSha256","runnerSha256",
            "initialCheckpointSha256","node","files","selectedFiles","selectionSha256","heapMiB",
            "blockedFiles","blockedSelectedFiles","blockedByGate","enabledGates","postgresTcp","fileListSha256",
            "status","reason","releaseApproved","elapsedMs"}
    require(type(receipt["elapsedMs"]) is int and receipt["elapsedMs"] >= 0)
    if receipt["status"] == "preview":
        require(set(receipt) == base and receipt["reason"] is None)
        return
    require(set(receipt) == base | set(totals) | {"attemptsThisInvocation"})
    require(ledger.encode({k:receipt[k] for k in totals}) == ledger.encode(totals))
    require(type(receipt["attemptsThisInvocation"]) is int and 0 <= receipt["attemptsThisInvocation"] <=
            min(totals["attempts"], receipt["selectedFiles"]-receipt["blockedSelectedFiles"]))
    if totals["remainingFiles"] == 0:
        require(receipt["status"] == "complete" and receipt["reason"] is None)
    else:
        require((receipt["status"] == "failed" and receipt["reason"] == "unresolved-files" and totals["unresolvedFiles"])
                or (receipt["status"] == "paused" and receipt["reason"] in
                    {"file-limit","memory-floor","time-limit","interrupted","timeout","output-limit",
                     "review-disposable-service","incomplete","missing-prerequisites"}))
        if receipt["reason"] in {"missing-prerequisites","incomplete"}:
            require((receipt["reason"] == "missing-prerequisites") == bool(receipt["blockedFiles"]))


def history(state, binding, paths, gates, blocked, args):
    # Validate even the unconfirmed portion before reporting any credit.
    head = args.checkpoint_sha256
    all_counts, *_ = node.validate(state, binding, len(paths), blocked, head)
    require(not all_counts["outcomes"].get("changed"))
    events = state["events"]
    for finish in events[1::2]:
        proof = finish["tap"]
        if proof is not None:
            # Every successful TAP record requires at least the bytes of a minimal test entry.
            minimum = len(b"# Subtest: x\nok 1 - x\n  ---\n  duration_ms: 0\n  ...\n")
            require(pin(proof["orderSha256"]) and minimum*(proof["tests"]+proof["suites"]) <= node.tap.LIMIT)
    end = len(events)
    if state["head"] != head:
        require(args.inspect_tail)
        previous, end = ledger.digest(binding), 0
        while previous != head:
            previous = ledger.digest([previous, events[end]])
            end += 1
    prefix = dict(binding=binding, head=head, events=events[:end])
    totals, pending, passed, latest = node.validate(prefix, binding, len(paths), blocked, args.prior_checkpoint_sha256)
    require(args.prior_checkpoint_sha256 != head)
    recovered, unresolved = Counter(), Counter()
    attempts = Counter(e["suite"] for e in events[:end:2])
    for start, finish in zip(events[:end:2], events[1:end:2]):
        if start["suite"] in passed and finish["status"] != "passed":
            recovered[finish["status"]] += 1
    for index in latest.keys()-passed.keys()-{pending}:
        unresolved[events[latest[index]+1]["status"]] += 1
    require(sum(totals[key] for key in ("creditedFiles","neverAttempted","unresolvedFiles","pending")) == len(paths))
    require(totals["pending"] == int(pending is not None) and totals["neverAttempted"] >= len(blocked))
    require(totals["attempts"] == sum(totals["outcomes"].values())+totals["pending"])
    require(sum(unresolved.values()) == totals["unresolvedFiles"])
    gated = {}
    for key in GATES:
        indices = {i for i, kind in gates.items() if kind == key}
        gated[key] = dict(files=len(indices), attempted=len(indices & latest.keys()), credited=len(indices & passed.keys()))
    return totals, dict(recoveredOutcomes=dict(recovered), unresolvedOutcomes=dict(unresolved),
                        retriedFiles=sum(n > 1 for n in attempts.values()), prerequisites=gated,
                        unconfirmedEvents=len(events)-end, anchoredLedgerSha256=ledger.digest(prefix))


def result(status, **extra):
    return dict(schema=SCHEMA, status=status, scope="node-test-files", releaseApproved=False,
                runtimeRechecked=False, rawTapRechecked=False, filesRerun=0, **extra)


def audit(args):
    stage = "invalid-inputs"
    try:
        source, folder = args.source.absolute(), args.state.absolute()
        require(source == source.resolve(strict=True) and source.is_dir() and not HERE.is_relative_to(source)
                and not source.is_relative_to(folder) and not folder.is_relative_to(source))
        require(all(pin(x) for x in (args.checkpoint_sha256, args.source_sha256, args.runtime_sha256)))
        require(args.prior_checkpoint_sha256 is None or pin(args.prior_checkpoint_sha256))
        require((args.receipt is None) == (args.receipt_sha256 is None))
        if args.receipt:
            require(pin(args.receipt_sha256) and not args.receipt.is_relative_to(source)
                    and not args.receipt.is_relative_to(folder))
        stage = "private-storage"
        with ledger.private(folder) as fd:
            require(os.listdir(fd) == [ledger.STATE])
            initial = ledger.stamp(os.stat(ledger.STATE, dir_fd=fd, follow_symlinks=False))
            state = ledger.read(fd)
            stage = "candidate-mismatch"
            candidate, stamps, paths, gates = discovery(args, source)
            tools = {}
            binding = dict(candidate, schema=node.SCHEMA, runtimeSha256=args.runtime_sha256,
                           runnerSha256=runner_identity(tools))
            auditor_pin = node.fingerprint(Path(__file__).resolve(), tools, ledger.MIB)
            require(ledger.encode(state["binding"]) == ledger.encode(binding))
            stage = "receipt-mismatch"
            receipt = None
            if args.receipt:
                receipt, receipt_stamp = read_receipt(args.receipt, args.receipt_sha256)
            blocked = scope(receipt, binding, paths, gates)
            stage = "history-mismatch"
            totals, details = history(state, binding, paths, gates, blocked, args)
            stage = "receipt-mismatch"
            confirm_receipt(receipt, totals)
            stage = "evidence-changed"
            with node.audit.candidate_root(source):
                ledger.unchanged(stamps, args.archive)
                require(ledger.source_tree(args.commit, args.tree, args.archive)[0] == args.source_sha256)
            require(all(ledger.stamp(p.lstat()) == value for p, value in tools.items()))
            if args.receipt:
                require(args.receipt.resolve(strict=True) == args.receipt and
                        ledger.stamp(args.receipt.lstat()) == receipt_stamp)
            require(os.listdir(fd) == [ledger.STATE] and ledger.encode(ledger.read(fd)) == ledger.encode(state)
                    and ledger.stamp(os.stat(ledger.STATE, dir_fd=fd, follow_symlinks=False)) == initial)
        complete = not totals["remainingFiles"] and not details["unconfirmedEvents"]
        coverage = dict(totals, **details, files=len(paths), creditedTapSkips=0,
                        rejectedAttemptSkips=None, blockedFiles=len(blocked) if receipt else None,
                        blockedByGate=receipt["blockedByGate"] if receipt else None,
                        enabledGates=receipt["enabledGates"] if receipt else None)
        report = result("complete" if complete else "partial", candidate=candidate,
                        candidateSha256=ledger.digest(candidate), runtimeSha256=args.runtime_sha256,
                        runnerSha256=binding["runnerSha256"], fileListSha256=ledger.digest(paths),
                        priorCheckpointSha256=args.prior_checkpoint_sha256, receiptSha256=args.receipt_sha256,
                        coverage=coverage, auditorSha256=auditor_pin)
        return dict(report, summarySha256=ledger.digest(report))
    except (Exception, KeyboardInterrupt):
        return result("hold", reason=stage)


def main(argv=None):
    p = node.audit.Parser(description=__doc__, allow_abbrev=False)
    p.add_argument("source", type=Path)
    p.add_argument("state", type=Path)
    for field in ("commit","tree","source-sha256","runtime-sha256","checkpoint-sha256"):
        p.add_argument("--"+field, required=True)
    for flag in ("archive","inspect-tail","require-complete"):
        p.add_argument("--"+flag, action="store_true")
    p.add_argument("--receipt", type=Path)
    p.add_argument("--receipt-sha256")
    p.add_argument("--prior-checkpoint-sha256")
    try:
        argv = sys.argv[1:] if argv is None else argv
        flags = [x.split("=")[0] for x in argv if x.startswith("--")]
        require(len(flags) == len(set(flags)))
        args = p.parse_args(argv)
        report = audit(args)
    except ValueError:
        report = result("hold", reason="arguments")
    print(json.dumps(report, sort_keys=True))
    if report["status"] == "hold":
        return 1
    return 2 if args.require_complete and report["status"] != "complete" else 0


if __name__ == "__main__":
    sys.exit(main())
