"""Retrospective label and amplitude coverage. No acquisition, fitting or prediction.

Only an authorized operator should launch the two private runs. Use the public
index from the Cassette directory and verified native pairs from Telemetry.
Use distinct, canonical, private directories outside the checkout.

    set -euC
    umask 077
    export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 MALLOC_ARENA_MAX=1
    export BLIS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 NUMEXPR_NUM_THREADS=1
    for trial in 1 2
    do
        "$PYTHON" -I -B scripts/sleep_coverage.py "$CASSETTE" "$TELEMETRY" > "$PRIVATE/coverage-$trial.json"
    done
    cmp "$PRIVATE/coverage-1.json" "$PRIVATE/coverage-2.json"

Inspect both statuses, peak RSS and the byte-identical group candidates.
"""
from bisect import bisect_right
from fractions import Fraction
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
PROTOCOL = "9aae8bc4b637844dee83be738d39fc8010d762ec"
PLAN = "docs/SLEEP-COVERAGE-PLAN.md"
PLAN_SHA = "d82a23fbdfa2b9a2c292d1bd0b067ea50fc2722e4542d3ac9fbea8a11bf22ef3"
MANIFEST = "262cff000c68ee093b2a623872a02a4978ac2bd2441b5913573c6b90ec73a507"
INDEX = "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf"
THREADS = ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
HISTORICAL = "web/lib/sleep-telemetry-evidence.mjs"
LEADS = ("EEG Fpz-Cz", "EEG Pz-Oz", "EOG horizontal")
STAGES = ["W", "1", "2", "3+4", "R"]
STAGE_LOOKUP = {b"W": 0, b"1": 1, b"2": 2, b"3": 3, b"4": 3, b"R": 4, b"?": -1}
SUPPORT = [3173, 3387, 19597, 6376, 7302]
COUNTS = dict(epochs=45446, unknown=2672, movement=83, amplitude=2856)
DRAWS, SEED = 10000, 824


def require(ok, gate):
    if not ok:
        raise ValueError(gate)


def public(name):
    path = ROOT/name
    require(path.is_relative_to(ROOT) and path.resolve(strict=True) == path and path.is_file()
            and 0 < path.stat().st_size < 500000, "Public file")
    return path.read_bytes()


def pins():
    doc = public(PLAN)
    require(sha256(doc).hexdigest() == PLAN_SHA, "Coverage plan")
    names = doc.decode().split("```text\n", 1)[1].split("```", 1)[0].splitlines()
    require(len(names) == 13 and names == sorted(set(names)), "Source list")
    lines = "".join(f"{sha256(public(name)).hexdigest()}  {name}\n" for name in names)
    require(sha256(lines.encode("ascii")).hexdigest() == MANIFEST, "Method drift")
    return sha256(public("scripts/sleep_coverage.py")).hexdigest()


def offline(event, _args):
    if event in {"socket.connect", "socket.sendto", "socket.bind", "socket.getaddrinfo", "subprocess.Popen",
                 "os.system", "os.exec", "os.posix_spawn"}:
        raise PermissionError("Offline calculation only")


if __name__ == "__main__":
    try:
        import resource
        os.umask(0o077)
        sys.addaudithook(offline)
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        require(sys.flags.isolated and sys.dont_write_bytecode and len(sys.argv) == 3,
                "Use isolated Python with two directories")
        for name in THREADS:
            os.environ[name] = "1"
        initial = pins()
        sys.path.insert(0, str(ROOT/"scripts"))
    except Exception:
        sys.exit("No report. Check public commitments and isolated invocation.")

import numpy as np
import sleep_viewer_pairs as viewer
import verify_edf_decoder as files


def runtime():
    import resource
    require(sys.platform == "linux" and sys.implementation.name == "cpython" and sys.version_info[:2] == (3, 12)
            and np.__version__ == "2.3.5" and all(os.environ.get(k) == "1" for k in THREADS), "Runtime")
    require(all(Path(m.__file__).resolve() == ROOT/"scripts"/(m.__name__+".py") for m in (viewer, files))
            and resource.getrusage(resource.RUSAGE_SELF).ru_maxrss < 160*1024, "Environment or resource limit")


def labels(raw, frames):
    """Historical annotation precedence, including uncovered and out-of-record intervals."""
    require(0 < frames <= 2880 and raw[192:197] == b"EDF+C" and int(raw[184:192]) == 512
            and int(raw[252:256]) == int(raw[236:244]) == 1 and raw[256:272].strip() == b"EDF Annotations"
            and len(raw) == 512 + 2*int(raw[472:480]), "Annotation structure")
    entries = raw[512:].rstrip(b"\x00").split(b"\x00")
    require(entries[0] == b"+0\x14\x14", "Nonzero annotation origin")
    result = np.full(frames, -1, dtype=np.int8)
    starts, ends, stages = [], [], []
    for entry in entries[1:]:
        m = re.fullmatch(rb"\+([0-9]+)\x15([0-9]+)\x14(Sleep stage [W1234R?]|Movement time)\x14", entry)
        require(m, "Invalid annotation")
        at, length = int(m[1]), int(m[2])
        require(at % 30 == length % 30 == 0 and length > 0 and (not ends or at >= ends[-1]),
                "Off-grid or overlapping label")
        value = -2 if m[3] == b"Movement time" else STAGE_LOOKUP[m[3][-1:]]
        starts.append(at)
        ends.append(at+length)
        stages.append(value)
        result[at//30:(at+length)//30] = value
    for i, label in enumerate(result):
        k = bisect_right(starts, 30*i+15)-1
        require(label == (stages[k] if k >= 0 and 30*i+15 < ends[k] else -1), "Annotation alignment")
    require((result > 0).any(), "No scored sleep")
    return result


def layout(stream, size, origin):
    # Skip the subject and recording descriptions entirely during analysis.
    version = stream.read(8)
    stream.seek(168)
    header = version + bytes(160) + stream.read(88)
    require(len(header) == 256 and header[:8].strip() == b"0" and header[168:184] == origin
            and header[192:236].strip() in (b"", b"EDF+C"), "Clock or EDF version")
    channels, offset = int(header[252:256]), int(header[184:192])
    records = int(header[236:244])
    require(3 <= channels <= 16 and offset == 256*(channels+1) and 3 <= records <= 8640
            and float(header[244:252]) == 10, "PSG layout")
    fields = stream.read(256*channels)
    require(len(fields) == 256*channels, "Signal layout")

    def field(column, i, width=8):
        start = column*channels+i*width
        return fields[start:start+width].strip().decode("ascii")

    counts = [int(field(216, i)) for i in range(channels)]
    stride = sum(counts)*2
    require(counts[:3] == [1000]*3 and min(counts) > 0 and size == offset + stride*records
            and all(field(0, i, 16) == name and field(96, i) == "uV" for i, name in enumerate(LEADS)),
            "Sampling, channels or length")
    low, high, dmin, dmax = np.array([[float(field(col, i)) for i in range(3)] for col in (104,112,120,128)])
    require(np.isfinite([low,high,dmin,dmax]).all() and (low < high).all() and (dmin < dmax).all()
            and (dmin >= -32768).all() and (dmax <= 32767).all(), "Invalid calibration")
    scale = (high-low)/(dmax-dmin)
    return offset, stride, records//3, 10*(records%3), scale, low-dmin*scale


def classify(spans):
    require(np.isfinite(spans).all() and (spans >= 0).all(), "Invalid signal spans")
    return (spans > 1000+1e-9).astype(np.int8) - (spans < 1-1e-9).astype(np.int8)


def channel_states(records, scale, offset):
    require(records.ndim == 4 and records.shape[1:] == (3,3,1000) and records.dtype == np.dtype("<i2"),
            "Incomplete epoch")
    # Input axes are epoch, record within epoch, channel, sample.
    codes = records.transpose(0, 2, 1, 3).reshape(len(records), 3, 3000)
    spans = np.ptp(codes*scale[None,:,None] + offset[None,:,None], axis=2)
    high = records.max(axis=(1, 3)).astype(np.int64)
    low = records.min(axis=(1, 3)).astype(np.int64)
    independent = (high-low)*scale
    states = classify(spans)
    independently_passed = (independent >= 1-1e-9) & (independent <= 1000+1e-9)
    require(np.allclose(spans, independent, atol=1e-9, rtol=0) and
            np.array_equal(states == 0, independently_passed) and
            np.array_equal(states < 0, independent < 1-1e-9), "Independent amplitude check")
    return states


def masks(states):
    """Eight masks checked against a second, low/pass/high contingency table."""
    require(states.ndim == 2 and states.shape[1] == 3 and np.isin(states, [-1, 0, 1]).all(), "Unknown channel state")
    failed = states != 0
    code = failed @ np.array([1, 2, 4])
    bins = np.bincount(code, minlength=8)
    low, high = (states < 0).sum(axis=0), (states > 0).sum(axis=0)
    trits = np.bincount((states+1) @ np.array([1, 3, 9]), minlength=27)
    rebuilt = np.zeros(14, dtype=np.int64)
    for i, count in enumerate(trits):
        a, b, c = i % 3, i//3 % 3, i//9
        rebuilt[(a != 1) + 2*(b != 1) + 4*(c != 1)] += count
        for j, state in enumerate((a, b, c)):
            if state != 1:
                rebuilt[(8 if state == 0 else 11)+j] += count
    eeg, eog = failed[:, :2].any(axis=1), failed[:, 2]
    require(np.array_equal(rebuilt, np.r_[bins, low, high]) and bins[0] == (~failed.any(axis=1)).sum()
            and bins[1:4].sum() == (eeg & ~eog).sum() and bins[4] == (~eeg & eog).sum()
            and bins[5:].sum() == (eeg & eog).sum(),
            "Conflicting mask counts")
    return rebuilt


def read_night(psg, size, annotation):
    start, stride, n, tail, scale, shift = layout(psg, size, annotation[168:184])
    stage = labels(annotation, n)
    states = np.empty((n, 3), dtype=np.int8)
    for first in range(0, n, 16):
        m = min(16, n-first)
        records = np.empty((m, 3, 3, 1000), dtype="<i2")
        for i in range(m*3):
            psg.seek(start+(3*first+i)*stride)
            data = psg.read(6000)
            require(len(data) == 6000, "Truncated record")
            records[i//3, i%3] = np.frombuffer(data, dtype="<i2").reshape(3, 1000)
        states[first:first+m] = channel_states(records, scale, shift)
    rated, failed = stage >= 0, (states != 0).any(axis=1)
    totals = [n, int((stage == -1).sum()), int((stage == -2).sum()), int((rated & failed).sum()), tail]
    retained = np.bincount(stage[rated & ~failed], minlength=5)
    excluded = np.bincount(stage[rated & failed], minlength=5)
    counts = np.stack([retained, excluded], axis=1)
    complete, scored = masks(states), masks(states[rated])
    require(0 < retained.sum() == scored[0] and excluded.sum() == totals[3] and
            counts.sum() == n-totals[1]-totals[2] == scored[:8].sum() and complete[:8].sum() == n
            and np.array_equal(counts.sum(axis=1), np.bincount(stage[rated], minlength=5)), "Label accounting")
    return counts, np.array(totals), np.stack([complete, scored])


def validate_margins(scope):
    paired = scope["paired"]
    require(paired["people"] == 22 and paired["windows"] == 39835 and len(paired["stages"]) == 5,
            "Missing published support")
    for method, key in [("eeg","lost"), ("combined","corrected")]:
        model = scope["models"][method]
        matrix = np.asarray(model["confusion"])
        require(matrix.shape == (5,5) and matrix.dtype.kind in "iu" and (matrix >= 0).all()
                and matrix.sum(axis=1).tolist() == SUPPORT and abs(matrix.trace()/39835-model["accuracy"]) < 1e-12,
                "Stale confusion matrix")
        for i, row in enumerate(paired["stages"]):
            require(set(row) == {"corrected","lost","bothCorrect","bothWrong"}
                    and all(type(n) is int and n >= 0 for n in row.values())
                    and sum(row.values()) == SUPPORT[i] and row["bothCorrect"]+row[key] == matrix[i, i],
                    "Stale correctness table")
    corrected, lost = (sum(r[k] for r in paired["stages"]) for k in ("corrected","lost"))
    require((corrected, lost) == (2366, 1722) and
            abs(paired["correctionRate"]["value"]-corrected/39835) < 1e-12 and
            abs(paired["lossRate"]["value"]-lost/39835) < 1e-12 and
            abs(paired["pooledChange"]["value"]-(corrected-lost)/39835) < 1e-12 and
            paired["personMeanChange"]["value"] == 0.014755745417965744, "Stale effect")
    return paired


def references():
    src = public(HISTORICAL).decode().strip()
    study = json.loads(src.removeprefix("export const telemetry = ").removesuffix(";"))
    reader = json.loads(public("docs/SLEEP-TELEMETRY-VIEWER.json"))
    prior = json.loads(public("docs/SLEEP-CHECKPOINT-RESULTS.json"))
    repeat = json.loads(public("docs/SLEEP-REPEATABILITY-RESULTS.json"))
    require(study["schema"] == "cerbro-telemetry-v1" and study["plan"] == prior["transferProtocol"] and
            study["sourceFeatures"] == prior["featuresSha256"] and
            study["index"] == reader["indexSha256"] == prior["indexSha256"] == INDEX == viewer.INDEX == files.INDEX
            and reader["support"] == SUPPORT and prior["scopes"]["full"]["confusion"] ==
            study["scopes"]["full"]["models"]["combined"]["confusion"]
            and prior["checkpointSha256"] == repeat["checkpointSha256"]
            and repeat["retained"] == prior["decisions"] == 39835 and reader["totalEpochs"] == 45446
            and study["trailingSeconds"] == prior["trailingSeconds"] == reader["trailingSeconds"] == 430
            and reader["audit"] == dict(retained=39835, unknown=2672, movement=83, amplitude=2856)
            and study["audit"] == prior["audit"] == COUNTS, "Invalid historical totals")
    require(all(x["people"] == 22 and x["nights"] == 44 for x in (reader, study, repeat, prior["evaluation"]))
            and all(x["stages"] == STAGES and x["doi"] == "10.13026/C2X676" and x["license"] == "ODC-By 1.0"
                    for x in (study, reader, prior, repeat)), "Study mismatch")
    require(repeat["standardized"]["supportedNightStages"] == 219
            and repeat["standardized"]["supportedPairedStages"] == 109, "Previous stage support")
    return study, validate_margins(study["scopes"]["full"])


def pattern(row):
    bins = row[:8].tolist()
    low, high = row[8:11].tolist(), row[11:].tolist()
    require(len(row) == 14 and (row >= 0).all() and
            all(low[j]+high[j] == sum(n for k,n in enumerate(bins) if k & (1 << j)) for j in range(3)),
            "Incorrect lead totals")
    return dict(masks=bins, low=low, high=high, eegOnly=sum(bins[1:4]), eogOnly=bins[4], both=sum(bins[5:]))


def capacity_range(weights, capacity, corrections, losses):
    """Extrema of the weighted net subject to one stage's integer capacities."""
    require(len(weights) == len(capacity) and all(type(k) is int and k >= 0 for k in
            [*capacity, corrections, losses]) and corrections+losses <= sum(capacity) <= 39835,
            "Impossible retained capacity")
    ordered = sorted(range(len(weights)), key=lambda i: (weights[i], i))

    def allocate(k, order):
        result = Fraction(0)
        for i in order:
            used = min(k, capacity[i])
            result += used*weights[i]
            k -= used
            if not k:
                break
        require(not k, "Insufficient capacity")
        return result

    lower = allocate(corrections, ordered)-allocate(losses, reversed(ordered))
    upper = allocate(corrections, reversed(ordered))-allocate(losses, ordered)
    expanded = sorted(w for w, n in zip(weights, capacity, strict=True) for _ in range(n))
    size = len(expanded)
    require(lower == sum(expanded[:corrections])-sum(expanded[size-losses:]) and
            upper == sum(expanded[size-corrections:])-sum(expanded[:losses]) and lower <= upper,
            "Independent allocation mismatch")
    return lower, upper


def outer_bounds(people, paired):
    """No access to per-person correctness. Extremes at different weights need not coincide."""
    retained, rejected = people.sum(axis=1).T.tolist()
    n = len(retained)
    stages = paired["stages"]
    require(n == paired["people"] and n >= 2 and all(k > 0 for k in retained)
            and len(stages) == people.shape[1], "Missing person support")
    total = [a+b for a,b in zip(retained, rejected, strict=True)]
    tol = Fraction(1, 10**12)
    mu = Fraction(str(paired["personMeanChange"]["value"]))

    def extrema(weights):
        minima, maxima = [], []
        for cells, stage in zip(people[:, :, 0].T.tolist(), stages, strict=True):
            require(sum(cells) == sum(stage.values()), "Capacity differs from released support")
            low, high = capacity_range(weights, cells, stage["corrected"], stage["lost"])
            minima.append(low)
            maxima.append(high)
        return sum(minima)/n, sum(maxima)/n

    old = [Fraction(1, k) for k in retained]
    new = [Fraction(1, k) for k in total]
    compatible = extrema(old)
    require(compatible[0]-tol <= mu <= compatible[1]+tol, "Impossible released person mean")
    direct = extrema(new)
    adjusted = extrema([a-b for a,b in zip(new, old, strict=True)])
    anchored = (mu-tol+adjusted[0], mu+tol+adjusted[1])
    lower, upper = max(direct[0], anchored[0]), min(direct[1], anchored[1])
    require(lower <= upper, "Incompatible reweighting")
    width = sum(Fraction(x,y) for x,y in zip(rejected, total, strict=True))/n
    endpoints = [max(Fraction(-1), lower-width), min(Fraction(1), upper+width)]
    require(endpoints[0] <= endpoints[1], "Empty outer bound")
    return dict(retainedGain=float(mu), meanExcludedShare=float(width),
                directRetainedTerm=list(map(float, direct)), anchoredRetainedTerm=list(map(float, anchored)),
                allRatedOuterBounds=list(map(float, endpoints)))


def agreement(cells, excluded):
    n = sum(cells.values())
    total = n+excluded
    require(n > 0 and type(excluded) is int and excluded >= 0, "Unsupported agreement")
    out = {}
    for name, key in (("eeg","lost"), ("combined","corrected")):
        hits = cells["bothCorrect"]+cells[key]
        out[name] = dict(correct=hits, retainedRate=hits/n, allRatedBounds=[hits/total, (hits+excluded)/total])
    net = cells["corrected"]-cells["lost"]
    out["gain"] = dict(net=net, retainedRate=net/n, allRatedBounds=[(net-excluded)/total, (net+excluded)/total])
    return out


def check_support(counts):
    require(counts.shape == (22,2,5,2) and counts.dtype == np.int64
            and ((0 <= counts) & (counts <= 2880)).all(), "Incomplete slots")
    keep = counts[:, :, :, 0]
    require(np.all(keep.sum(axis=2) > 0) and np.all(keep.sum(axis=1) > 0) and np.count_nonzero(keep) == 219
            and (keep > 0).all(axis=1).sum() == 109 and keep.sum(axis=(0,1)).tolist() == SUPPORT
            and counts.sum() == 42691 and counts[:, :, :, 1].sum() == 2856, "Stage support mismatch")


def measures(totals, same, other):
    kept, lost = totals[:, :, 0], totals[:, :, 1]
    rated = kept+lost
    require((kept > 0).all() and (lost >= 0).all(), "Missing pooled stage")
    p = rated/rated.sum(axis=1, keepdims=True)
    q = kept/kept.sum(axis=1, keepdims=True)
    tv = .5*np.abs(p-q).sum(axis=1)
    return np.column_stack((tv, lost.sum(axis=1)/rated.sum(axis=1), same, other, same-other, lost/rated))


def resample(people, recurring, indices):
    n = len(people)
    require(indices.ndim == 2 and 0 < len(indices) <= 64 and indices.shape[1] == n
            and indices.dtype == np.int64 and ((indices >= 0) & (indices < n)).all(), "Resample shape")
    weights = np.zeros_like(indices)
    np.add.at(weights, (np.arange(len(indices))[:,None], indices), 1)
    links = weights[:,:,None]*weights[:,None,:]
    links[:,np.arange(n),np.arange(n)] = 0
    denominators = links.sum(axis=(1,2))
    require((denominators > 0).all(), "No mismatched link")
    same = weights @ np.diag(recurring)/n
    other = np.einsum("bij,ij->b", links, recurring)/denominators
    weighted = measures(np.einsum("bi,isk->bsk", weights, people), same, other)

    different = indices[:,:,None] != indices[:,None,:]
    require(np.array_equal(different.sum(axis=(1,2)), denominators), "Repeated code included")
    direct_same = recurring[indices,indices].mean(axis=1)
    crossed = recurring[indices[:,:,None],indices[:,None,:]]
    direct_other = crossed.sum(axis=(1,2), where=different)/denominators
    direct = measures(people[indices].sum(axis=1), direct_same, direct_other)
    require(np.allclose(weighted, direct, rtol=0, atol=1e-12), "Participant weighting mismatch")
    return weighted


def coverage(counts):
    people = counts.sum(axis=1)
    by_slot = counts.sum(axis=2)
    require((by_slot[:,:,0] > 0).all(), "Missing retained support")
    rates = by_slot[:,:,1]/by_slot.sum(axis=2)
    recurring = np.minimum(rates[:,0,None], rates[None,:,1])
    n = len(people)
    observed = resample(people, recurring, np.arange(n, dtype=np.int64)[None,:])[0]
    generator = np.random.default_rng(SEED)
    draws = np.empty((DRAWS, len(observed)))
    for start in range(0, DRAWS, 64):
        block = draws[start:start+64]
        block[:] = resample(people, recurring, generator.integers(0,n, (len(block),n), dtype=np.int64))
    intervals = np.quantile(draws, [.025, .975], axis=0, method="linear")
    require(np.isfinite(intervals).all(), "Nonfinite interval")
    rows = [dict(value=float(v), interval=intervals[:,i].tolist()) for i,v in enumerate(observed)]
    neither, one, both = np.bincount((rates > 0).sum(axis=1), minlength=3).tolist()
    recurrence = dict(both=both, exactlyOne=one, neither=neither, matchedPairs=n, mismatchedPairs=n*(n-1),
                      matchedMinimum=rows[2], mismatchedMinimum=rows[3], difference=rows[4])
    return rows[0], rows[1], recurrence, rows[5:]


def summarize(counts, paired):
    check_support(counts)
    stage_totals = counts.sum(axis=(0,1)).tolist()
    total_variation, rate, recurrence, lost = coverage(counts)
    stages = []
    for j, ((retained, excluded), cells) in enumerate(zip(stage_totals, paired["stages"], strict=True)):
        rated = retained+excluded
        require(retained == sum(cells.values()) and lost[j]["value"] == excluded/rated, "Stage denominator")
        stages.append(dict(rated=rated, retained=retained, excluded=excluded, lossRate=lost[j],
                           ratedShare=rated/42691, retainedShare=retained/39835,
                           agreement=agreement(cells, excluded)))
    tv = sum(abs(x["ratedShare"]-x["retainedShare"]) for x in stages)/2
    require(abs(tv-total_variation["value"]) < 1e-12 and rate["value"] == 2856/42691, "Overall denominator")
    pooled = {k: sum(row[k] for row in paired["stages"]) for k in paired["stages"][0]}
    prior = agreement(pooled, 2856)
    net = prior["gain"]["net"]
    require(net == 644 and prior["combined"]["correct"] == 30185, "Pooled agreement")
    return dict(stageResults=stages, totalVariation=total_variation, lossRate=rate, recurrence=recurrence,
                pooledAgreement=prior, netDeficitToCancel=dict(count=net, shareOfExcluded=net/2856),
                equalPersonGain=outer_bounds(counts.sum(axis=1), paired))


def run(index_root, night_root):
    runtime()
    script = pins()
    study, paired = references()
    files.validate_roots(index_root, night_root)
    index = index_root/"index"
    initial = {index: files.stamp(index.lstat())}
    require(initial[index][2] < 1024**2, "Oversized index")
    with files.verified(index, INDEX, initial[index]) as stream:
        raw = stream.read()
    published = viewer.parse(raw)["telemetry"]
    require(viewer.module(published).encode() == public("web/lib/telemetry-pairs.mjs"), "Pair map drift")
    groups = sorted(files.grouped_pairs(raw, published))
    for a, b in published:
        for digest in (a,b):
            path = night_root/digest
            initial[path] = files.stamp(path.lstat())
        require(initial[night_root/b][2] <= 2_000_000, "Oversized annotation")
    require(len(initial) == len({item[:2] for item in initial.values()}) == 89, "Input alias")

    counts = np.zeros((22,2,5,2), dtype=np.int64)
    checks = np.zeros(5, dtype=np.int64)
    hist = np.zeros((2,14), dtype=np.int64)
    for person, group in enumerate(groups):
        for slot, (a,b) in enumerate(group):
            x, y = night_root/a, night_root/b
            with files.verified(x, a, initial[x]) as psg, files.verified(y, b, initial[y]) as hypno:
                hypno.seek(168)
                matrix, audit, pattern_counts = read_night(psg, initial[x][2], bytes(168)+hypno.read())
            counts[person, slot] = matrix
            checks += audit
            hist += pattern_counts
            runtime()
    require(checks.tolist() == [45446,2672,83,2856,430] and hist[0,:8].sum() == 45446
            and hist[1,:8].sum() == 42691 and hist[1,0] == 39835 and hist[1,1:8].sum() == 2856
            and (hist[0] >= hist[1]).all(), "Coverage drift")
    result = summarize(counts, paired)
    files.validate_roots(index_root, night_root)
    require(all(files.stamp(path.lstat()) == before for path, before in initial.items())
            and script == pins(), "Source change")
    return dict(schema="cerebro-sleep-coverage-v1", protocol=PROTOCOL, planSha256=PLAN_SHA,
                manifestSha256=MANIFEST, operatorSha256=script, indexSha256=INDEX,
                transferProtocol=study["plan"], transferSha256=sha256(public(HISTORICAL)).hexdigest(),
                **{k: study[k] for k in ("attribution","doi","license","people","nights","stages")},
                audit=COUNTS, trailingSeconds=430, rated=42691, retained=39835,
                channels=list(LEADS), microvoltLimits=[1,1000], tolerance=1e-9,
                patterns=dict(complete=pattern(hist[0]), rated=pattern(hist[1])),
                bootstrap=dict(draws=DRAWS, seed=SEED, unit="intact participant pair"),
                limits="Historical gate and ratings. Fractions use rated denominators for loss. "
                       "Crossed links share recordings. No treatment or clinical inference. "
                       "Hypothetical all-rated outer bounds need not be attainable. "
                       "No excluded predictions or individual results.", **result)


if __name__ == "__main__":
    try:
        result = run(*(Path(arg) for arg in sys.argv[1:]))
        data = (json.dumps(result, indent=2, sort_keys=True, allow_nan=False)+"\n").encode()
        require(pins() == initial and len(data) <= 24*1024, "Output drift")
        runtime()
        sys.stdout.buffer.write(data)
    except Exception as exc:
        trace = exc.__traceback__
        while trace.tb_next and trace.tb_next.tb_frame.f_code.co_filename == __file__:
            trace = trace.tb_next
        sys.exit(f"No report. Coverage gate stopped at line {trace.tb_lineno} ({type(exc).__name__}).")
