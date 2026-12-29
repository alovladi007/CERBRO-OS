"""Offline three-observer positive-interval matching. Only a repeated group report reaches stdout."""
from bisect import bisect_right
from collections import Counter
from hashlib import sha256
from importlib.metadata import version
from itertools import permutations, product
import json
import os
from pathlib import Path
import platform
import stat
import subprocess
import sys
from typing import NamedTuple

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
SCHEMA = "cerebro-neonatal-intervals-v1"
PLAN = "99a6221819458bdf0043dd00e12a71db26c49205"
PINS = {
    "docs/NEONATAL-INTERVAL-PLAN.md": "097fe737b69bc6abc3774cbf52ad5d4161ce00ff77eac653768468e88b839b67",
    "docs/NEONATAL-AGREEMENT-PLAN.md": "af0ce701851c097111d9649f3f401570adec7c5d2c6c8e81a33f976d3517c358",
    "scripts/neonatal_source.py": "b286dd57c3a22a9ecf561014d86d8ab0c4a38387cf0609b95c9b3e1d747af5ba",
    "scripts/neonatal_agreement.py": "f06febdd69b1d157628f1a96aec2245c16d40a27d7e9a641733545cc46eff0e9",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
    "scripts/requirements-transfer.txt": "a572a98cdf5c62a8f4ec00748b187e3acb4acac621fb0c4136855dad127e1743",
    "web/lib/neonatal-agreement-evidence.mjs": "3a7c7ba1183041c551277e68d3c313c7fdac0b8cfc0a5a4c0c7703debf4c81d1",
}
DRAWS, SEED = 10_000, 79037
RULES = ("any", "third", "half")
UNMATCHED = ("noIntersection", "belowThreshold", "competition")
THREADS = ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def encode(report):
    return (json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False)+"\n").encode()


def _worker(cache):
    """Start a fresh isolated interpreter without forwarding any diagnostic or individual output."""
    environment = {**os.environ, **dict.fromkeys(THREADS, "1"), "MALLOC_ARENA_MAX": "2"}
    command = [sys.executable, "-I", "-B", "-c",
               "import sys; sys.path.insert(0,sys.argv[1]); import neonatal_intervals as m; "
               "m.offline_worker(m.Path(sys.argv[2]))",
               str(HERE.parent), str(cache)]
    child = subprocess.run(command, env=environment, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL, timeout=300, check=False)
    require(child.returncode == 0 and 0 < len(child.stdout) <= 32768, "Offline verification failed")
    return child.stdout


def repeated(cache):
    """Require two equal serialized reports before declaring the command successful."""
    code = sha256(HERE.read_bytes()).hexdigest()
    first = _worker(cache)
    require(first == _worker(cache), "Independent replay differs")
    report = json.loads(first)
    require(first == encode(report) and report["schema"] == SCHEMA and report["protocol"] == PLAN and
            report["checks"]["identicalProcesses"] == 1 and
            code == report["codeSha256"] == sha256(HERE.read_bytes()).hexdigest(), "Study changed")
    report["checks"]["identicalProcesses"] = 2
    return encode(report)


# Keep the process coordinator small. Only workers or tests import the numerical environment.
if __name__ == "__main__":
    os.umask(0o077)
    usage = "Usage: python -I -B scripts/neonatal_intervals.py /absolute/private/cache"
    if sys.argv[1:] in (["-h"], ["--help"]):
        print(usage)
        print("Verify the private 0700 annotation directory twice offline. Write aggregate JSON to stdout.")
        sys.exit(0)
    if len(sys.argv) != 2:
        sys.exit(usage)
    try:
        output = repeated(Path(sys.argv[1]))
    except Exception:
        sys.exit("No interval report. Check the frozen inputs, environment and independent replays privately.")
    sys.stdout.buffer.write(output)
    sys.exit(0)


import numpy as np
import scipy

sys.path.insert(0, str(HERE.parent))
import neonatal_agreement as prior


def offline_worker(cache):
    """Catch unintended network or process use during the calculation in this child only."""
    blocked = []

    def audit(event, args):
        if event in ("socket.connect", "socket.sendto", "socket.bind", "socket.getaddrinfo",
                     "os.system", "os.exec", "subprocess.Popen"):
            blocked.append(True)
            raise PermissionError("Offline calculation required")

    sys.addaudithook(audit)
    report = evaluate(cache)
    require(not blocked, "Unexpected external operation")
    sys.stdout.buffer.write(encode(report))


def frozen():
    """Resolve every supporting code and study commitment before reading annotations."""
    for module in (prior, prior.source, sys.modules["physionet_fetch"]):
        require(Path(module.__file__).resolve() == HERE.with_name(module.__name__+".py"),
                "Unexpected source module")
    for name, pin in PINS.items():
        path = ROOT / name
        require(path.is_file() and not path.is_symlink() and path.stat().st_size < 100000 and
                sha256(path.read_bytes()).hexdigest() == pin, "Frozen artifact changed")
    path = ROOT / "web/lib/neonatal-agreement-evidence.mjs"
    raw = path.read_text(encoding="utf-8").strip()
    prefix = "export const neonatalAgreement = "
    require(raw.startswith(prefix) and raw.endswith(";"), "Unexpected evidence format")
    study = json.loads(raw[len(prefix):-1])
    require(study["protocol"] == prior.PLAN and study["version"] == "v4" and
            study["doi"] == "10.5281/zenodo.4940267" and study["license"] == "CC BY 4.0" and
            study["files"] == prior.source.SHA256 and len(study["files"]) == 4 and
            study["votes"] == [328983, 23230, 11353, 39259] and
            study["coverage"] == dict(complete=402825, incomplete=0, seconds=402825, observers=3,
                recordings=79, ratings=1208475, csvPaddingCells=2445117, csvDataCells=3653592,
                missingRatings=[0, 0, 0]), "Prior evidence mismatch")
    return study


def inputs(cache):
    require(cache.is_absolute() and cache.resolve(strict=True) == cache and cache.is_dir() and
            cache.stat().st_uid == os.getuid() and stat.S_IMODE(cache.stat().st_mode) == 0o700 and
            not cache.is_relative_to(ROOT) and not any((p/".git").exists() for p in (cache,*cache.parents)),
            "Private staged annotation directory required")
    for name in prior.source.SHA256:
        path = cache / name
        require(not path.is_symlink() and path.is_file() and path.stat().st_nlink == 1 and
                path.stat().st_uid == os.getuid(), "Invalid staged annotation file")
        prior.source.read(cache, name)  # original length, MD5 and SHA-256 gates


def reconcile(series, padding, study):
    """No positive runs are constructed until the published common-second tables agree."""
    require(len(series) == 79 and padding == study["coverage"]["csvPaddingCells"], "Incomplete annotation set")
    votes = np.zeros(4, dtype=np.int64)
    pairs = np.zeros((3, 2, 2), dtype=np.int64)
    active = 0
    for track in series:
        require(track.ndim == 2 and track.shape[0] == 3 and 0 < track.shape[1] <= 86400 and
                track.dtype == np.int8 and np.all((track == 0) | (track == 1)), "Missing or invalid rating")
        active += int(track.any())
        votes += np.bincount(track.sum(axis=0), minlength=4)
        for j, (a, b) in enumerate(((0, 1), (0, 2), (1, 2))):
            np.add.at(pairs[j], (track[a], track[b]), 1)
    require(votes.tolist() == study["votes"] and votes.sum() == 402825 and active == 57 and
            sum(t.size for t in series) == 1208475 and
            all(pairs[i].tolist() == study["pairs"][k]["cells"] for i, k in enumerate(("AB", "AC", "BC"))) and
            pairs.sum(axis=0).tolist() == study["all"]["cells"], "Prior second-level counts changed")


class Candidate(NamedTuple):
    indices: tuple
    start: int
    shared: int
    union: int


def runs(row):
    """Maximal half-open positive runs, including singletons at either edge."""
    edges = np.flatnonzero(np.diff(np.r_[0, row, 0])).tolist()
    return tuple(zip(edges[::2], edges[1::2], strict=True))


def sweep(tracks):
    """Enumerate at most one new trio per advanced end position."""
    cursor = [0, 0, 0]
    result = []
    while all(i < len(row) for i, row in zip(cursor, tracks)):
        active = [row[i] for i, row in zip(cursor, tracks)]
        starts, stops = zip(*active)
        left, right = max(starts), min(stops)
        if left < right:
            result.append(Candidate(tuple(cursor), left, right-left, max(stops)-min(starts)))
        for observer, stop in enumerate(stops):
            if stop == right:
                cursor[observer] += 1
    return result


def grid_trios(block, tracks):
    """Independent simultaneous-positive boundaries and direct observer-index lookup."""
    labels = np.full(block.shape, -1, dtype=np.int32)
    for observer, row in enumerate(tracks):
        last = -1
        for index, (a, b) in enumerate(row):
            require(last < a < b <= block.shape[1], "Runs must be distinct and maximal")
            labels[observer, a:b] = index
            last = b
    require(np.array_equal(labels >= 0, block), "Run reconstruction differs")
    shared = np.all(block == 1, axis=0)
    first = np.flatnonzero(shared & np.r_[True, ~shared[:-1]]).tolist()
    last = (np.flatnonzero(shared & np.r_[~shared[1:], True])+1).tolist()
    result = []
    for a, b in zip(first, last, strict=True):
        key = tuple(labels[:, a].tolist())
        require(tuple(labels[:, b-1].tolist()) == key, "Changing common run")
        spans = [tracks[j][i] for j, i in enumerate(key)]
        result.append(Candidate(key, a, b-a, max(r[1] for r in spans)-min(r[0] for r in spans)))
    return result


def eligible(item, rule):
    if rule == "any":
        return item.shared > 0
    return {"third": 3, "half": 2}[rule] * item.shared >= item.union


def assign(candidates):
    """Optimize count, then shared time, then earliest shared starts, in that order."""
    n = len(candidates)
    if not n:
        return []
    columns = list(zip(*(item.indices for item in candidates)))
    require(len(columns) == 3 and all(a.start < b.start and all(x <= y for x, y in zip(a.indices, b.indices))
            for a, b in zip(candidates, candidates[1:])), "Unordered candidates")
    best = [(0, 0)]*(n+1)
    take = [False]*n
    after = [0]*n
    for i in range(n-1, -1, -1):
        current = candidates[i]
        # Every index must strictly increase. Enclosing union spans may still overlap.
        after[i] = max(bisect_right(col, col[i], lo=i+1) for col in columns)
        count, seconds = best[after[i]]
        score = (count+1, seconds+current.shared)
        take[i] = score >= best[i+1]  # exact ties prefer this earlier start
        best[i] = score if take[i] else best[i+1]
    selected = []
    i = 0
    while i < n:
        if take[i]:
            selected.append(candidates[i])
            i = after[i]
        else:
            i += 1

    # Independent maximum cardinality. Because no index decreases, the earliest usable
    # triple never precludes a successor of any later initial choice.
    greedy = 0
    prev = (-1, -1, -1)
    for item in candidates:
        if all(i > j for i, j in zip(item.indices, prev)):
            greedy += 1
            prev = item.indices
    require(greedy == len(selected) == best[0][0] and sum(item.shared for item in selected) == best[0][1]
            and all(all(i < j for i, j in zip(a.indices, b.indices))
                    for a, b in zip(selected, selected[1:])), "Invalid or reused trio")
    return selected


def _solution(candidates, rule):
    available = [item for item in candidates if eligible(item, rule)]
    chosen = assign(available)
    require(all(eligible(c, rule) for c in chosen), "Ineligible assignment")
    return available, chosen


def _confirmed(block, tracks, rules):
    candidates = sweep(tracks)
    require(grid_trios(block, tracks) == candidates and
            sum(c.shared for c in candidates) == int((block.sum(axis=0) == 3).sum()), "Candidate drift")
    result = {rule: _solution(candidates, rule) for rule in rules}
    for order in permutations(range(3)):
        if order == (0, 1, 2):
            continue
        permuted = sweep([tracks[i] for i in order])
        require([c[1:] for c in candidates] == [c[1:] for c in permuted], "Observer order altered support")
        for rule, (_, selected) in result.items():
            _, check = _solution(permuted, rule)
            require([c[1:] for c in selected] == [c[1:] for c in check], "Observer order altered matching")
    return result


def fragmentation(block, tracks):
    """Count a marked interval once if any other track has two distinct runs crossing it."""
    ends = [[b for _, b in row] for row in tracks]
    count = 0
    for observer, row in enumerate(tracks):
        for start, stop in row:
            split = False
            for other in range(3):
                if other == observer:
                    continue
                first = bisect_right(ends[other], start)
                multiple = first+1 < len(tracks[other]) and tracks[other][first+1][0] < stop
                section = block[other, start:stop]
                observed = int(section[0]) + int(np.count_nonzero(section[1:] > section[:-1]))
                require(multiple == (observed > 1), "Fragmentation count differs")
                split |= multiple
            count += int(split)
    return count


def block_counts(block):
    tracks = tuple(runs(row) for row in block)
    n = sum(map(len, tracks))
    require(sum(b-a for row in tracks for a, b in row) == int(block.sum()), "Positive time drift")
    matches = _confirmed(block, tracks, RULES)
    result = Counter(intervals=n, positiveRatings=int(block.sum()), fragmented=fragmentation(block, tracks))
    for rule, (available, chosen) in matches.items():
        result[rule+"Candidates"] = len(available)
        result[rule+"Trios"] = len(chosen)
    all_rows = matches["any"][0]
    qualified, selected = matches["third"]
    result["unanimous"] = sum(c.shared for c in all_rows)
    result["common"] = sum(c.shared for c in selected)
    covered = [{c.indices[j] for c in all_rows} for j in range(3)]
    enough = [{c.indices[j] for c in qualified} for j in range(3)]
    used = [{c.indices[j] for c in selected} for j in range(3)]
    for j, row in enumerate(tracks):
        require(used[j] <= enough[j] <= covered[j] and len(used[j]) == len(selected), "Unmatched partition")
        for i in range(len(row)):
            if i not in used[j]:
                key = "noIntersection" if i not in covered[j] else "belowThreshold" if i not in enough[j] else "competition"
                result[key] += 1
    require(sum(result[key] for key in UNMATCHED)+3*len(selected) == n, "Incomplete assignment")

    for j in range(3):
        variant = list(tracks)
        length = block.shape[1]
        variant[j] = tuple((length-b, length-a) for a, b in reversed(tracks[j]))
        reversed_block = block.copy()
        reversed_block[j] = block[j, ::-1]
        require(variant[j] == runs(reversed_block[j]) and len(variant[j]) == len(tracks[j]),
                "Run reversal differs from the time grid")
        result["reverse"+str(j)] = len(_confirmed(reversed_block, variant, ("third",))["third"][1])
    return result


def recording(track):
    require(isinstance(track, np.ndarray) and track.ndim == 2 and track.shape[0] == 3 and
            0 < track.shape[1] <= 86400 and track.dtype.kind == "i" and
            np.isin(track, (-1, 0, 1)).all(), "Invalid three-observer ratings")
    complete = (track >= 0).all(axis=0)
    require(complete.any(), "No common time")
    result = Counter()
    for a, b in runs(complete):
        result.update(block_counts(track[:, a:b]))
    require(result["positiveRatings"] == int(track[:, complete].sum()) and
            result["unanimous"] == int((track[:, complete].sum(axis=0) == 3).sum()),
            "Recording time accounting differs")
    return result


REVERSED = tuple("reverse"+str(j) for j in range(3))


def validate(row):
    n = row["intervals"]
    fields = {"intervals", "positiveRatings", "unanimous", "common", "fragmented", *REVERSED}
    fields.update(rule+kind for rule in RULES for kind in ("Candidates", "Trios"))
    require(fields <= row.keys() <= fields.union(UNMATCHED) and
            all(type(x) is int and x >= 0 for x in row.values()), "Invalid interval counts")
    require((n > 0) == (row["positiveRatings"] > 0) and
            row["fragmented"] <= n <= row["positiveRatings"] and
            row["thirdTrios"] <= row["common"] <= row["unanimous"] and
            (row["thirdTrios"] > 0) == (row["common"] > 0) and
            row["anyCandidates"] <= row["unanimous"] <= row["positiveRatings"]//3 and
            (row["anyCandidates"] > 0) == (row["unanimous"] > 0), "Time or run support changed")
    for kind in ("Candidates", "Trios"):
        require(row["any"+kind] >= row["third"+kind] >= row["half"+kind], "Nonmonotone matches")
    for rule in RULES:
        m, k = row[rule+"Trios"], row[rule+"Candidates"]
        require(m <= k and (m > 0) == (k > 0) and 3*m <= n, "Selection outside support")
    require(all(3*row[key] <= n for key in REVERSED) and
            3*row["thirdTrios"] + sum(row[key] for key in UNMATCHED) == n, "Interval partition drift")


def estimates(rows):
    """Keep observers, sensitivities and the three reversals together within recordings."""
    keys = (*RULES, "reversed", "differencePoints")
    values = []
    for row in rows:
        n = row["intervals"]
        if n:
            fractions = [3*row[rule+"Trios"]/n for rule in RULES]
            # The factor of three for intervals per trio cancels the three control variants.
            control = sum(row[key] for key in REVERSED)/n
            values.append([*fractions, control, fractions[1]-control])
    size = len(values)
    if not size:
        return {k: dict(value=None, bootstrap95=None, defined=0, undefined=len(rows)) for k in keys}
    draws = np.random.default_rng(SEED).integers(0, size, size=(DRAWS, size))
    multiplicities = np.zeros_like(draws)
    np.add.at(multiplicities, (np.arange(DRAWS)[:, None], draws), 1)
    require((multiplicities.sum(axis=1) == size).all(), "Resampling size changed")
    result = {}
    replicates = {}
    for key, v in zip(keys, np.asarray(values, dtype=np.float64).T, strict=True):
        indexed = v[draws].mean(axis=1)
        weighted = (multiplicities*v).sum(axis=1)/size
        require(np.allclose(indexed, weighted, atol=1e-14, rtol=0), "Weighted resampling differs")
        replicates[key] = indexed
        factor = 100 if key == "differencePoints" else 1
        ci = np.quantile(indexed, [0.025, 0.975], method="linear")
        result[key] = dict(value=float(v.mean()*factor), bootstrap95=(factor*ci).tolist() if size > 1 else None,
                           defined=size, undefined=len(rows)-size)
    require(np.allclose(replicates["differencePoints"], replicates["third"]-replicates["reversed"],
                        atol=1e-14, rtol=0), "Paired timing comparison changed")
    return result


def summarize(rows):
    require(0 < len(rows) <= 79, "Unsupported recording count")
    counts = Counter()
    for row in rows:
        validate(row)
        counts.update(row)
    validate(counts)
    means = estimates(rows)
    n, seconds = counts["intervals"], counts["unanimous"]
    rules = {}
    for rule in RULES:
        trios = counts[rule+"Trios"]
        rules[rule] = dict(positiveIntervals=n, eligibleCandidates=counts[rule+"Candidates"],
                           matchedTrios=trios, matchedIntervals=3*trios, unmatchedIntervals=n-3*trios,
                           recordingMean=means[rule], pooledFraction=3*trios/n if n else None)

    def releasable(key):
        return counts[key] == 0 or sum(row[key] > 0 for row in rows) >= 5

    breakdown = {k: counts[k] for k in UNMATCHED} if all(map(releasable, UNMATCHED)) else None
    rules["third"].update(unmatchedBreakdown=breakdown, selectedCommonSeconds=counts["common"],
                          fractionOfUnanimousTime=counts["common"]/seconds if seconds else None)
    return dict(
        coverage=dict(recordings=len(rows), activeRecordings=means["third"]["defined"],
                      emptyRecordings=means["third"]["undefined"], positiveIntervals=n,
                      positiveRatings=counts["positiveRatings"], unanimousPositiveSeconds=seconds),
        rules=rules,
        fragmentedIntervals=counts["fragmented"] if releasable("fragmented") else None,
        control=dict(recordingMean=means["reversed"], differencePoints=means["differencePoints"]),
    )


def exhaustive(tracks, rule):
    """Tiny generated controls only. Enumerate the Cartesian product and every feasible subset."""
    require(sum(map(len, tracks)) <= 30, "Control too large")
    pool = []
    for key in product(*(range(len(row)) for row in tracks)):
        spans = [set(range(*tracks[j][index])) for j, index in enumerate(key)]
        common = set.intersection(*spans)
        duration = len(set.union(*spans))
        if common and (rule == "any" or len(common)*(3 if rule == "third" else 2) >= duration):
            pool.append(Candidate(key, min(common), len(common), duration))
    require(len(pool) <= 10, "Control too large")
    pool.sort(key=lambda c: c.start)
    choices = []
    for use in product((False, True), repeat=len(pool)):
        option = [c for include, c in zip(use, pool) if include]
        if all(len({c.indices[j] for c in option}) == len(option) for j in range(3)):
            choices.append(option)
    return min(choices, key=lambda opt: (-len(opt), -sum(c.shared for c in opt), tuple(c.start for c in opt)))


def generated_controls():
    """Check secondary objectives, strict boundaries, singleton positives and incomplete blocks."""
    examples = (
        ("111111111", "111101111", "111101111"),   # tie
        ("111111111", "111011111", "111011111"),   # later, longer core
        ("111", "010", "010"),                     # exact third
        ("11000", "01110", "00011"),               # no shared second
        ("101", "101", "101"),                     # isolated boundary marks
        ("111001", "011111", "111001"),            # nesting and shifts
        ("000", "000", "000"),
        ("100", "100", "000"),
    )
    for index, strings in enumerate(examples):
        block = np.array([list(s) for s in strings], dtype=np.int8)
        tracks = [runs(row) for row in block]
        assignments = _confirmed(block, tracks, RULES)
        for rule in RULES:
            require(assignments[rule][1] == exhaustive(tracks, rule), "Exhaustive assignment differs")
        if index < 2:
            expected = Candidate((0, 0, 0), 0, 4, 9) if not index else Candidate((0, 1, 1), 4, 5, 9)
            require(assignments["third"][1] == [expected], "Secondary objective changed")
        row = recording(block)
        validate(row)
        if index == 0:
            require(row["fragmented"] == 1 and row["intervals"] == 5 and row["thirdCandidates"] == 2 and
                    row["thirdTrios"] == 1 and row["competition"] == 2 and row["halfTrios"] == 0,
                    "Tie control failed")
    gap = np.ones((3, 3), dtype=np.int8)
    gap[1, 1] = -1
    row = recording(gap)
    validate(row)
    require(row["intervals"] == 6 and row["thirdTrios"] == 2 and row["positiveRatings"] == 6,
            "Gap crossed")
    return len(examples)+1


def environment():
    require(platform.python_implementation() == "CPython" and sys.version_info[:2] == (3, 12) and
            all(os.environ.get(key) == "1" for key in THREADS[:4]) and
            all(os.environ.get(key, "1") == "1" for key in THREADS[4:]), "Single-thread CPython 3.12 required")
    pinned = dict(line.split("==") for line in (ROOT/"scripts/requirements-transfer.txt").read_text().splitlines()
                  if line and not line.startswith("#"))
    require(all(version(name) == spec for name, spec in pinned.items()) and
            np.__version__ == pinned["numpy"] and scipy.__version__ == pinned["scipy"], "Dependency drift")
    return dict(python=platform.python_version(), implementation="CPython", packages=pinned, numericalThreads=1)


def evaluate(cache):
    """One protected offline pass. Use the two-pass CLI for publication."""
    code = sha256(HERE.read_bytes()).hexdigest()
    study = frozen()
    runtime = environment()
    inputs(cache)
    series, padding = prior.read(cache)
    reconcile(series, padding, study)
    controls = generated_controls()
    report = summarize([recording(track) for track in series])
    coverage = report["coverage"]
    require(coverage["activeRecordings"] == 57 and coverage["emptyRecordings"] == 22 and
            coverage["unanimousPositiveSeconds"] == study["votes"][3] and
            coverage["positiveRatings"] == sum(j*x for j, x in enumerate(study["votes"])),
            "Unreconciled interval report")
    coverage.update(study["coverage"])
    inputs(cache)
    require(frozen() == study and code == sha256(HERE.read_bytes()).hexdigest() and
            environment() == runtime, "Sources changed during analysis")
    report.update({k: study[k] for k in ("descriptor", "doi", "files", "license", "source", "version", "votes")})
    report.update(
        schema=SCHEMA, protocol=PLAN, priorProtocol=prior.PLAN, codeSha256=code, supportingSha256=PINS.copy(),
        runtime=runtime,
        bootstrap=dict(unit="recording", draws=DRAWS, seed=SEED, paired=True, percentiles=[2.5, 97.5],
                       method="linear", scope="Recording means and paired difference only."),
        method=dict(
            transformation="Maximal one-second positive runs within complete blocks. Each interval counts once.",
            primary="third", eligibility=dict(any="I > 0", third="3I >= U", half="2I >= U"),
            overlap="I is the shared duration of all three marks. U is their union. Every rule requires I > 0.",
            assignment="Require distinct, strictly increasing intervals for all observers. Maximize trio count, "
                       "then shared seconds, then prefer lexicographically earliest shared starts.",
            recordingMean="Mean of 3 times matched trios divided by positive intervals, among recordings with "
                          "at least one mark. Include zero matches. Exclude zero denominators from ratios.",
            pooledFraction="Three times all matched trios divided by all positive intervals.",
            commonTime="Selected primary shared seconds divided by unanimous positive seconds. Duration breaks ties.",
            unmatched="No common second, then no eligible primary trio, then unused by assignment.",
            fragmentedIntervals="Overlaps two or more distinct runs of at least one other observer. Count once. "
                                "Can overlap the unmatched categories.",
            suppression="A null breakdown or fragmentation count conceals nonzero support below five recordings.",
            control="Reverse each observer alone within each complete block, rematch at one third and average the "
                    "three fractions per recording. Difference is original minus reversal in percentage points."
        ),
        checks=dict(identicalProcesses=1, verifiedBeforeAndAfter=True, uniqueObserverAlignment=True,
                    correctedObserverA=True, reconciledPairTables=3, generatedControls=controls,
                    sweepAndTimeGrid=True, indicesAndGreedyCardinality=True, relabelings=6,
                    fragmentationByTimeGrid=True, reversalByTimeGrid=True, multiplicityTolerance=1e-14),
        limits=[
            "Secondary analysis of the same 79 recordings and three observers. No additional cohort.",
            "Marks need not represent distinct biological events. No reference truth, waveforms, diagnosis or "
            "clinical inference. Boundaries and fragmentation affect matching.",
            "Reversal preserves two observers' alignment and changes trends. No chance correction or test of a null.",
            "Intervals describe recording variation for this cohort and team. Independence of underlying people "
            "and generalization across sites or scoring teams are unestablished."
        ],
    )
    return report
