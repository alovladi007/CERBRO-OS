"""Minimum-support public view of the fixed private reliability calculation."""
import argparse
from bisect import bisect_right
from copy import deepcopy
import math
import os
from pathlib import Path
import resource
import sys
from unittest.mock import patch

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent))

import eeg_probability_replay as replay

PROTOCOL = "bdf955996381f793497ea23919fd12c1bc05cb2a"
PLAN = "docs/EEG-PROBABILITY-RELEASE-PLAN.md"
PLAN_SHA = "5b5afcdee20bcff9eb8ec19e99c5ab6aefc4b8e3f80e9a80c62a842882da54ce"
REPLAY = "c2ec0c03701e8cb22f1e015700ced0a10d4cc6594882e7c18692801b60f76bb0"
MINIMUM = 5
require = replay.require


def lock():
    files = {}
    for name in (PLAN, "scripts/eeg_probability_public.py", "tests/test_eeg_probability_public.py"):
        path = ROOT/name
        require(path.resolve(strict=True) == path and path.is_file() and path.stat().st_size < 100000)
        files[name] = replay.digest(path.read_bytes())
    require(files[PLAN] == PLAN_SHA and replay.lock()[1] == REPLAY, "Wrong reporting plan or probability method")
    return replay.digest(replay.raw(files))


def ranges(members):
    require(len(members) == 10)
    result = []
    for start in (0, 5):
        runs = [(k, k+1, set(members[k])) for k in range(start, start+5)]
        while True:
            sparse = next((i for i, (_, _, group) in enumerate(runs) if 0 < len(group) < MINIMUM), None)
            if sparse is None:
                break
            require(len(runs) > 1, "Not enough contributors on one side of the decision boundary")
            left = min(sparse, len(runs)-2)
            a, _, people = runs[left]
            _, b, others = runs[left+1]
            runs[left:left+2] = [(a, b, people | others)]
        result.extend(runs)
    return result


def near(x, y):
    require(math.isfinite(x) and math.isfinite(y) and abs(x-y) <= 1e-12, "Disagreement in calibration totals")


def aggregate(rows, weights, probabilities, labels):
    mass = math.fsum(weights[i] for i in rows)
    return dict(trials=len(rows), totalWeight=mass,
                meanProbability=math.fsum(weights[i]*probabilities[i] for i in rows)/mass if rows else None,
                observedRate=math.fsum(weights[i]*labels[i] for i in rows)/mass if rows else None)


def validate(actual, expected):
    require(actual["trials"] == expected["trials"])
    near(actual["totalWeight"], expected["totalWeight"])
    for key in ("meanProbability", "observedRate"):
        if expected["trials"]:
            near(actual[key], expected[key])
        else:
            require(actual[key] is expected[key] is None)


def publish(bins, probabilities, labels, owners):
    """Retain only pooled values. Never emit an original low-support cell."""
    from collections import Counter
    require(len(bins) == 10 and len(probabilities) == len(labels) == len(owners) > 0)
    population = Counter(owners)
    weights = [1/(len(population)*population[person]) for person in owners]
    edges = [i/10 for i in range(1, 10)]
    buckets = [[] for _ in range(10)]
    for i, value in enumerate(probabilities):
        require(0 <= value <= 1 and labels[i] in (0, 1))
        buckets[bisect_right(edges, value)].append(i)
    for k, rows in enumerate(buckets):
        validate(bins[k], aggregate(rows, weights, probabilities, labels))
    members = [{owners[i] for i in rows} for rows in buckets]
    output = []
    for start, end, contributors in ranges(members):
        rows = [i for i, p in enumerate(probabilities) if start/10 <= p and (p < end/10 or end == 10)]
        require(len(output) == start and contributors == {owners[i] for i in rows})
        require(not rows or len(contributors) >= MINIMUM)
        direct = aggregate(rows, weights, probabilities, labels)
        parts = bins[start:end]
        total = math.fsum(v["totalWeight"] for v in parts)

        def pool(key):
            return math.fsum(v["totalWeight"]*v[key] for v in parts if v["trials"])/total if total else None

        pooled = dict(trials=sum(v["trials"] for v in parts), totalWeight=total,
                      meanProbability=pool("meanProbability"), observedRate=pool("observedRate"))
        validate(pooled, direct)
        # Preserve original values if no pooling was needed.
        values = parts[0] if len(parts) == 1 else pooled
        output.append(dict(start=start, end=end, contributors=len(contributors), **values))
        for _ in range(start+1, end):
            output.append(dict(start=start, end=end, contributors=0, trials=0,
                               totalWeight=0., meanProbability=None, observedRate=None))
    require(len(output) == 10 and sum(x["trials"] for x in output) == len(owners))
    near(sum(x["totalWeight"] for x in output), 1.)
    return output


def private_record(args, reader):
    a, b = args.first_private, args.second_private
    first, second = reader(a), reader(b)
    require(not a.samefile(b) and first == second and replay.raw(first) == a.read_bytes() == b.read_bytes()
            and first["methodSha256"] == REPLAY and first["protocol"] == replay.PROTOCOL,
            "Private results disagree")
    return first


def analyze(args):
    pin = lock()
    require(pin == args.release_sha256)
    import eeg_probability_scores as scores
    import eeg_restart_rehearsal as prior
    before = private_record(args, prior.read_report)
    combined, original = {}, scores.summarize

    def measure(probabilities, labels, owners):
        require(not combined)
        result = original(probabilities, labels, owners)
        for key in ("pre", "post", "band"):
            combined[key] = publish(result["models"][key]["bins"], probabilities[key], labels, owners)
        return result

    with patch.object(scores, "summarize", measure):
        repeat = replay.analyze(args)
    require(replay.raw(before) == replay.raw(repeat) and private_record(args, prior.read_report) == before
            and set(combined) == set(before["models"]) == {"pre", "post", "band"} and lock() == pin,
            "Complete private replay required")
    result = deepcopy(before)
    result["release"] = dict(protocol=PROTOCOL, methodSha256=pin, minimumPeople=MINIMUM)
    for key, bins in combined.items():
        result["models"][key]["bins"] = bins
    return result


def main():
    if sys.argv[1:] == ["lock"]:
        print(lock())
        return
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    for key in ("training", "root", "rehearsal", "joined", "first_join", "second_join", "phys",
                "first_score", "second_score", "first_private", "second_private"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--release-sha256", required=True)
    parser.set_defaults(code_sha256=REPLAY, cohort="source", external=None)
    args = parser.parse_args()
    require(sys.platform == "linux" and sys.flags.isolated and sys.dont_write_bytecode and
            len(os.sched_getaffinity(0)) == 1, "One CPU and isolated Python required")
    for name in replay.THREADS:
        os.environ[name] = "1"
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    blocked = []

    def offline(event, _args):
        if event in {"socket.connect", "socket.sendto", "socket.getaddrinfo", "socket.bind"}:
            blocked.append(True)
            raise PermissionError("Local operation only")

    sys.addaudithook(offline)
    public = replay.raw(analyze(args))
    require(not blocked and len(public) <= 32768)
    sys.stdout.buffer.write(public)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("No release. Check provenance, private replay and minimum contributor counts.")
