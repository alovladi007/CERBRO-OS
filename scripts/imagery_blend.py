"""Exploratory disagreement audit. Read only pinned public code and aggregates."""
from hashlib import sha256
from itertools import product
import json
from math import comb
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "web/lib/imagery-calibration-evidence.mjs"
PINS = {
    SOURCE: "2cf556fe76629b90f372d41298fd519cedd9e1e07967f83ddf48200e571d6e0c",
    "scripts/imagery_calibration.py": "efc35e1629bb1729f2893aae7853a564c8403340dbe2778919a41a52fdd624e7",
    "docs/IMAGERY-CALIBRATION-PLAN.md": "a91b7b43215073a20ea0f84897bf99ed4b6c7cbada1290351a9968841d7177b3",
    "docs/IMAGERY-BLEND-PLAN.md": "efb7c010aff02de001509bebb0c33b938a8554e6bafe1a3801ef887678e89d94",
}
PAIRS = ((0, 1), (0, 2), (1, 2))  # blend-personal, blend-donor, personal-donor
# Correctness of (blend, personal, donor) for binary decisions.
CELLS = {
    "bothRight": (1, 1, 1), "bothWrong": (0, 0, 0),
    "followDonorRight": (1, 0, 1), "followDonorWrong": (0, 1, 0),
    "followPersonalRight": (1, 1, 0), "followPersonalWrong": (0, 0, 1),
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def counts(values):
    require(all(type(x) is int and x >= 0 for x in values), "Invalid count")


def fraction(a, b):
    return a/b if b else None


def side_cells(n, hits, pairs):
    """Reconstruct one side, checking all six directions and all confusion entries."""
    counts((n, *hits))
    for gain, loss in pairs:
        counts((gain, loss))
    (bp, lp), (bd, ld), (pd, dp) = pairs
    require(pd == bd + lp and dp == bp + ld, "Incompatible conflict totals")
    cells = dict(bothRight=hits[1]-pd, bothWrong=n-hits[1]-dp,
                 followDonorRight=bp, followDonorWrong=lp,
                 followPersonalRight=bd, followPersonalWrong=ld)
    counts(cells.values())
    require(sum(cells.values()) == n, "Missing decisions")
    for i, hit in enumerate(hits):
        for flag in (1, 0):
            actual = sum(cells[key] for key, flags in CELLS.items() if flags[i] == flag)
            require(actual == (hit if flag else n-hit), "Incompatible confusion row")
    for (a, b), (gain, loss) in zip(PAIRS, pairs, strict=True):
        for i, j, expected in ((a, b, gain), (b, a, loss)):
            actual = sum(cells[key] for key, flags in CELLS.items() if flags[i] and not flags[j])
            require(actual == expected, "Incompatible direction")
    return cells


def describe(c):
    dr, dw = c["followDonorRight"], c["followDonorWrong"]
    pr, pw = c["followPersonalRight"], c["followPersonalWrong"]
    hits = dict(blend=dr+pr, personal=pr+dw, donor=dr+pw)
    conflicts = dr+dw+pr+pw
    return dict(cells=c, cues=sum(c.values()), conflicts=conflicts, conflictHits=hits,
                conflictAccuracy={k: fraction(v, conflicts) for k, v in hits.items()},
                netVsPersonal=dr-dw, netVsDonor=pr-pw,
                oracleCorrect=c["bothRight"]+conflicts, missedByBlend=dw+pw)


def rank_bounds(margins):
    """Sharp extrema conditional only on three paired sign tables (wins, ties, losses)."""
    for win, tie, loss in margins:
        counts((win, tie, loss))
    n = sum(margins[0])
    require(0 < n <= 40 and all(sum(r) == n for r in margins), "Invalid participant support")
    (x, tx, _), (y, ty, _), (z, tz, _) = margins
    lower, upper = [n+1]*3, [-1]*3
    # Every order with a tie is counted by a triple tie or a unique tied pair
    # above or below the other method. Enumerate these seven counts first.
    for triple in range(min(tx, ty, tz)+1):
        size = n - tx - ty - tz + 2*triple  # remaining strict orders
        if size < 0:
            continue
        for bp, bd, pd in product(*(range(k-triple+1) for k in (tx, ty, tz))):
            # bp counts B=P>D, bd counts B=D>P, pd counts P=D>B.
            b_top = tz-triple-pd
            X, Y, Z = x-bd-b_top, y-bp-b_top, z-bp-(ty-triple-bd)
            if not (0 <= X <= size and 0 <= Y <= size and 0 <= Z <= size):
                continue
            # For six strict orders let top count B>P>D plus B>D>P and
            # a count B>P>D. The remaining four counts follow by subtraction.
            for top in range(min(X, Y)+1):
                for a in range(max(0, X+Z-size), min(top, Z-Y+top)+1):
                    strict = (a, top-a, Y-top, Z-a-Y+top, X-top, size-X-Z+a)
                    require(min(strict) >= 0 and sum(strict) == size, "Invalid ranking solution")
                    above = top + b_top
                    below = strict[3] + strict[5] + pd
                    weak = above + bp + bd + triple
                    for i, count in enumerate((above, below, weak)):
                        lower[i] = min(lower[i], count)
                        upper[i] = max(upper[i], count)
    require(upper[0] >= 0, "No transitive ranking")
    return {key: [lower[i], upper[i]] for i, key in enumerate(
        ("strictlyAboveBoth", "strictlyBelowBoth", "atLeastBoth"))}


def signs(row):
    wins, tied, losses = row
    counts(row)
    m = wins+losses
    tail = None
    if m:
        numerator = sum(comb(m, i) for i in range(wins, m+1))
        tail = dict(atLeastObserved=numerator, sequences=2**m, fraction=numerator/(2**m))
    return dict(wins=wins, ties=tied, losses=losses, winsAmongAll=fraction(wins, m+tied),
                winsAmongNonTies=fraction(wins, m), fairSignReference=tail)


def setting(source, scope, suffix):
    labels = ("blend"+suffix, "personal"+suffix, "donor")
    models = [source["models"][scope][key] for key in labels]
    tables = [source["contrasts"][scope][labels[a]+"-"+labels[b]] for a, b in PAIRS]
    for table in tables:
        require(type(table["repeats"]) is int and table["repeats"] == 1, "Repeated comparisons")
        require(len(table["corrected"]) == len(table["lost"]) == 2, "Missing side")
    cells = {}
    for side, name in enumerate(source["order"]):
        n = source["support"]["target"]["12"][side]
        hits = []
        for model in models:
            matrix = model["confusion"]
            require(len(matrix) == 2 and len(matrix[side]) == 2, "Unexpected confusion shape")
            counts(matrix[side])
            require(sum(matrix[side]) == n, "Wrong cue support")
            hits.append(matrix[side][side])
        changes = [(t["corrected"][side], t["lost"][side]) for t in tables]
        cells[name] = side_cells(n, hits, changes)
    cells["pooled"] = {k: cells["left"][k]+cells["right"][k] for k in CELLS}
    margins = [(t["improved"], t["tied"], t["declined"]) for t in tables]
    require(all(sum(row) == source["targets"] for row in margins), "Wrong sign support")
    bounds = rank_bounds(margins)
    return dict(cueTables={key: describe(row) for key, row in cells.items()},
                signMargins=dict(blendPersonal=signs(margins[0]), blendDonor=signs(margins[1]),
                                 personalDonor=dict(zip(("wins", "ties", "losses"), margins[2]))),
                participantBounds=bounds)


def parse_public(raw):
    require(sha256(raw).hexdigest() == PINS[SOURCE], "Changed source aggregate")
    prefix, suffix = b"export const imageryCalibration = ", b";\n"
    require(raw.startswith(prefix) and raw.endswith(suffix), "Unexpected evidence module")
    data = json.loads(raw[len(prefix):-len(suffix)])
    require(data["schema"] == "cerebro-imagery-calibration-v1" and
            data["protocol"] == "157767f0ba8fe38268f08cc6ac0e2bd8564a753d" and
            data["targets"] == 40 and data["donors"] == 20 and data["testTrials"] == 600 and
            data["order"] == ["left", "right"] and data["support"]["target"]["12"] == [300, 300],
            "Study design mismatch")
    return data


def report():
    for relative, expected in PINS.items():
        path = ROOT / relative
        require(path.resolve(strict=True) == path and path.stat().st_size < 100_000, "Unexpected input")
        raw = path.read_bytes()
        require(sha256(raw).hexdigest() == expected, "Published source changed")
        if relative == SOURCE:
            source = parse_public(raw)
    return dict(schema="cerebro-imagery-blend-v1", inputs=PINS, scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                source=source["source"], license=source["license"], doi=source["doi"],
                calibrationProtocol=source["protocol"], targets=source["targets"], donors=source["donors"],
                commonCues=source["testTrials"], postOne=setting(source, "post", ""),
                postTwo=setting(source, "post", "Two"), preOne=setting(source, "pre", ""),
                anteriorOne=setting(source, "anterior", ""),
                limits="Exploratory secondary audit. Reused people and cues. Shared donor fit. "
                       "Fair-sign fractions are descriptive only. Rank bounds use only three sign margins. "
                       "Oracle requires true labels. No individualized, physiological or device claims.")


if __name__ == "__main__":
    if len(sys.argv) != 1:
        sys.exit("This audit reads only committed public files and accepts no arguments.")
    print(json.dumps(report(), indent=2, sort_keys=True, allow_nan=False))
