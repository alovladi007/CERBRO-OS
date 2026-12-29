"""Offline, opt-in verification of the fixed Sleep Telemetry decoder comparison."""
from collections import defaultdict
from contextlib import contextmanager
from hashlib import file_digest, sha256
import json
import math
import os
from pathlib import Path
import re
import shutil
import stat
import struct
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
PLAN = "fe55d964d95f74723f251f18d9b77ab2bf1fa030"
INDEX = "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf"
LOCKS = {
    "docs/EDF-DECODER-PLAN.md": "b7976ca72115a7dc919db5f9af06c4e1fe10a02dd9b8ffd3baa3916897c30645",
    "docs/SLEEP-TELEMETRY-VIEWER-PLAN.md": "8835a2931ad66bf937d8ed4f2f9e8d28944888cd53bfc86ec537ab92484aa6de",
    "scripts/sleep_viewer_pairs.py": "d477c125136a8c416590a8a9471495e74982a7911ed8bda3e4660c723bcedb0a",
    "web/lib/telemetry-pairs.mjs": "06e586c801e1b241f3e7602453496a641a847cb92cd6e4d20a46cc42355500b1",
    "web/lib/recording-replay.mjs": "fd68f0f191ae80eaa9e7e5c5a96ed48a32e9ea4a89af1d7f696a69de2fa95aa0",
    "web/lib/edf-window.mjs": "433b85ad5474a58d5234cd6e98b1e4ecb42e5bf42bbf59ad5b9e653932412061",
}
CODE = ("scripts/verify_edf_decoder.py", "scripts/edf-decoder-audit.mjs")
LABELS = ("EEG Fpz-Cz", "EEG Pz-Oz", "EOG horizontal")
CASES = ("sham", "exchange", "delay", "contrast", "restore")
CHANGES = ("exchange", "delay")
CLASSES = ("miss", "ambiguous", "distinguishable")
START, COUNT = 975, 3000


class Stop(Exception):
    """The message is a fixed public gate, never the underlying exception."""


def check(ok, gate):
    if not ok:
        raise Stop(gate)


def sources():
    result = {}
    for name in (*LOCKS, *CODE):
        path = ROOT / name
        check(path.resolve(strict=True) == path, "source-type")
        digest = sha256(path.read_bytes()).hexdigest()
        check(name not in LOCKS or digest == LOCKS[name], "frozen-reference")
        result[path.name] = digest
    return result


def validate_roots(a, b):
    for directory in (a, b):
        check(directory.is_absolute() and directory.resolve(strict=True) == directory and directory.is_dir()
              and not directory.is_relative_to(ROOT) and not ROOT.is_relative_to(directory)
              and directory.stat().st_uid == os.geteuid() and not directory.stat().st_mode & 0o077,
              "private-directories")
    check(not a.is_relative_to(b) and not b.is_relative_to(a), "private-directories")


def stamp(metadata):
    check(stat.S_ISREG(metadata.st_mode) and metadata.st_nlink == 1
          and metadata.st_uid == os.geteuid() and 0 < metadata.st_size <= 60_000_000, "source-file")
    return metadata.st_dev, metadata.st_ino, metadata.st_size, metadata.st_mtime_ns, metadata.st_ctime_ns


@contextmanager
def verified(path, expected, original):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        check(stamp(os.fstat(fd)) == original, "input-change")
        check(file_digest(f, "sha256").hexdigest() == expected, "release-digest")
        f.seek(0)
        yield f
        check(stamp(os.fstat(fd)) == stamp(path.lstat()) == original, "input-change")


def grouped_pairs(raw, published):
    """Keep both nights together for the paired-code denominator. Drop the identifiers."""
    codes = defaultdict(lambda: defaultdict(dict))
    for line in raw.decode("ascii").splitlines():
        digest, name = line.split(maxsplit=1)
        if not name.startswith("sleep-telemetry/"):
            continue
        match = re.fullmatch(r"sleep-telemetry/(ST7[0-9]{2})([12])J[0-9A-Z]-(PSG|Hypnogram)\.edf", name)
        check(match and re.fullmatch("[a-f0-9]{64}", digest), "study-pair")
        code, night, kind = match.groups()
        pair = codes[code][night]
        check(kind not in pair, "duplicate-pair")
        pair[kind] = digest
    check(len(codes) == 22 and all(set(x) == {"1", "2"} for x in codes.values()), "two-nights")
    check(all(set(row) == {"PSG", "Hypnogram"} for nights in codes.values()
              for row in nights.values()), "incomplete-pair")
    pairs = [[(x[n]["PSG"], x[n]["Hypnogram"]) for n in ("1", "2")] for x in codes.values()]
    flat = [pair for group in pairs for pair in group]
    check(sorted(flat) == published and len({d for pair in flat for d in pair}) == 88, "pair-map")
    return pairs


def native(psg, hypno):
    """Read only three native channel blocks from each of four ten-second records."""
    header = psg.read(256)
    check(len(header) == 256 and header[:8].strip() == b"0", "edf-header")
    hypno.seek(168)
    check(header[168:184] == hypno.read(16), "origin-clock")
    n, offset, count = (int(header[a:b]) for a, b in ((252, 256), (184, 192), (236, 244)))
    check(4 <= n <= 16 and offset == 256 * (1+n) and 4 <= count <= 8640
          and float(header[244:252]) == 10, "record-layout")
    fields = psg.read(256 * n)
    check(len(fields) == 256*n, "signal-header")

    def field(i, column, width=8):
        start = column * n + i * width
        return fields[start:start+width].strip().decode("ascii")

    widths = [int(field(i, 216)) for i in range(n)]
    stride = 2 * sum(widths)
    check(widths[:3] == [1000]*3 and min(widths) > 0 and len(set(widths)) > 1
          and os.fstat(psg.fileno()).st_size == offset + count*stride, "mixed-rate-layout")
    calibration = []
    for i, name in enumerate(LABELS):
        check(field(i, 0, 16) == name and field(i, 96) == "uV", "channel-order")
        low, high = float(field(i, 104)), float(field(i, 112))
        lo, hi = int(field(i, 120)), int(field(i, 128))
        check(math.isfinite(high-low) and high > low and -32768 <= lo < hi <= 32767, "calibration")
        calibration.append((low, high, lo, hi))
    digital, physical, clock = sha256(), sha256(), sha256()
    base, exchanged = [], []
    for r in range(4):
        psg.seek(offset + stride*r)
        values = struct.unpack("<3000h", psg.read(6000))
        for j in range(max(0, START-1000*r), min(1000, START+COUNT-1000*r)):
            samples = values[j::1000]
            calibrated = [low+(raw-lo)*((high-low)/(hi-lo))
                          for raw, (low, high, lo, hi) in zip(samples, calibration)]
            digital.update(struct.pack("<3h", *samples))
            physical.update(struct.pack("<3d", *calibrated))
            clock.update(struct.pack("<d", 10 * (1000*r+j)))
            a, b, c = calibrated
            base.append(a - 0.5*b + 0.25*c)
            exchanged.append(b - 0.5*a + 0.25*c)
    check(len(base) == COUNT, "frame-count")
    return (dict(records=count, digital=digital.hexdigest(), physical=physical.hexdigest(),
                 clock=clock.hexdigest()), calibration, base, exchanged)


def reference(left, right, lag=0):
    check(len(left) == len(right) > lag and lag in (0, 1), "comparison-shape")
    differences = [abs(a-b) for a, b in zip(left[lag:], right)]
    peak = max(differences)
    failed = [i for i, diff in enumerate(differences, lag) if diff > 1.0]
    starts = [i for j, i in enumerate(failed) if j == 0 or i != failed[j-1]+1]
    ends = [i for j, i in enumerate(failed) if j == len(failed)-1 or i+1 != failed[j+1]]
    ranges = [[a, b, 10*(START+a), 10*(START+b)] for a, b in zip(starts, ends)]
    packed = json.dumps(ranges, separators=(",", ":")).encode("ascii")
    return dict(warmupSkipped=lag, compared=len(differences), failures=len(failed), passed=not failed,
                commonFailures=sum(i != 0 for i in failed), intervals=len(ranges),
                boundaries=sha256(packed).hexdigest(), peak=peak,
                worstMs=10*(START+lag+differences.index(peak)),
                rms=math.sqrt(math.fsum(x*x for x in differences) / len(differences)))


def expected(psg, hypno):
    proof, calibration, base, exchange = native(psg, hypno)
    proof.update(sham=reference(base, base), exchange=reference(base, exchange), delay=reference(base, base, 1),
                 contrast=reference(exchange, base, 1), restore=reference(base, base))
    return proof, calibration


def compare(want, got):
    check(type(got) is dict and got.keys() == want.keys(), "result-fields")
    for key in ("records", "physical", "digital", "clock"):
        check(type(got[key]) is type(want[key]) and got[key] == want[key], key)
    for case in CASES:
        a, b = want[case], got[case]
        check(type(b) is dict and a.keys() == b.keys(), case)
        for key, value in a.items():
            actual = b[key]
            if key in ("rms", "peak"):
                check(type(actual) in (float, int) and math.isfinite(actual) and actual >= 0, case)
                limit = 1e-12 * (1 + abs(value)) if key == "rms" else 0
                check(abs(value - actual) <= limit, case)
            else:
                check(type(actual) is type(value) and actual == value, case)
        if case in ("sham", "restore"):
            check(b["passed"] and b["peak"] == b["rms"] == 0, "negative-control")


def inspect_js(node, psg, calibration):
    fd = psg.fileno()
    args = [node, "--v8-pool-size=1", "--max-old-space-size=64", str(HERE/"edf-decoder-audit.mjs")]
    result = subprocess.run(args, input=json.dumps(dict(fd=fd, calibration=calibration)).encode(),
                            pass_fds=(fd,), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            env={"UV_THREADPOOL_SIZE": "1", "MALLOC_ARENA_MAX": "2"}, cwd=ROOT, timeout=30)
    check(result.returncode == 0 and 0 < len(result.stdout) < 8192, "browser-module")
    return json.loads(result.stdout)


def classify(proof, change):
    if not proof[change]["commonFailures"]:
        return "miss"
    return "distinguishable" if proof["contrast"]["commonFailures"] else "ambiguous"


def summarize(groups):
    counts = {change: dict.fromkeys(CLASSES, 0) for change in CHANGES}
    totals = {case: dict.fromkeys(("compared", "failures", "intervals"), 0) for case in CASES}
    paired = both = nights = 0
    for group in groups:
        check(len(group) == 2, "two-nights")
        successes = 0
        for proof in group:
            nights += 1
            for case in CASES:
                for key in totals[case]:
                    totals[case][key] += proof[case][key]
            classes = [classify(proof, change) for change in CHANGES]
            for change, result in zip(CHANGES, classes):
                counts[change][result] += 1
            successes += all(x == "distinguishable" for x in classes)
        both += successes
        paired += successes == 2
    check(nights == 44 and all(sum(x.values()) == 44 for x in counts.values()), "coverage")
    for case, total in totals.items():
        check(total["compared"] == nights*(COUNT-int(case in ("delay", "contrast"))), "support")
    return dict(comparisons=totals, classifications=counts, nightsBothDistinguishable=both,
                codesBothDistinguishableBothNights=paired, nights=nights, studyCodes=nights//2,
                framesPerNight=COUNT, timestampChecks=nights*COUNT, calibratedValues=nights*COUNT*3,
                recoveredDigitalValues=nights*COUNT*3, eegValues=nights*COUNT*2, eogValues=nights*COUNT)


def verify_pair(node, night_root, initial, pair):
    a, b = (night_root / digest for digest in pair)
    with verified(a, pair[0], initial[a]) as psg, verified(b, pair[1], initial[b]) as hypno:
        proof, calibration = expected(psg, hypno)
        compare(proof, inspect_js(node, psg, calibration))
        return proof


def run(index_root, night_root):
    pins = sources()
    validate_roots(index_root, night_root)
    node = shutil.which("node")
    check(node and sys.version_info[:2] == (3, 12), "runtime")
    version = subprocess.check_output([node, "--version"], env={}, stderr=subprocess.DEVNULL,
                                      timeout=10).decode().strip()
    check(re.fullmatch(r"v24\.[0-9]+\.[0-9]+", version), "node-version")
    import sleep_viewer_pairs as viewer

    index = index_root/"index"
    initial = {index: stamp(index.lstat())}
    check(initial[index][2] <= 1024**2, "index-size")
    with verified(index, INDEX, initial[index]) as f:
        raw = f.read()
    published = viewer.parse(raw)["telemetry"]
    check(viewer.module(published).encode() == (ROOT/"web/lib/telemetry-pairs.mjs").read_bytes(), "index-map")
    groups = grouped_pairs(raw, published)
    initial.update({night_root/d: stamp((night_root/d).lstat()) for pair in published for d in pair})

    results = summarize([verify_pair(node, night_root, initial, pair) for pair in group] for group in groups)
    validate_roots(index_root, night_root)
    check(all(stamp(path.lstat()) == original for path, original in initial.items()) and pins == sources(), "drift")
    return dict(schema="cerebro-edf-decoder-v1", planCommit=PLAN, indexSha256=INDEX, sourcesSha256=pins,
                node=version, python=sys.version.split()[0], startFrame=START, sampleRateHz=100,
                toleranceMicrovolts=1, delaySamples=1, attribution="Kemp B (2013), Sleep-EDF Expanded 1.0.0, PhysioNet",
                doi="10.13026/C2X676", license="ODC Attribution 1.0", **results)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        check(len(sys.argv) == 3, "arguments")
        print(json.dumps(run(*map(Path, sys.argv[1:])), sort_keys=True, indent=2, allow_nan=False))
    except Stop as problem:
        sys.exit(f"Stopped at {problem}. Verification incomplete.")
    except Exception:
        sys.exit("Input or reader unavailable. Verification incomplete.")
