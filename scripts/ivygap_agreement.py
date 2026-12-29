"""Decompose expert-workflow disagreement in TCIA IvyGAP-Radiomics v2, using only its public CSV."""
import argparse
import csv
from decimal import Decimal
from hashlib import sha256
import io
import json
import math
import os
from pathlib import Path
import re
import sys
import zipfile

if __name__ == "__main__":
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "BLIS_NUM_THREADS",
                "VECLIB_MAXIMUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import numpy as np

STOP = "6b0bdbb0ca884201f2e0ac0880a955da49516cf6"
STOP_SHA = "f5ae39408a15f6c56b3436c3288b1f67fa0d684e76de7b3ab497992bfb2a028b"
AMENDMENT = "07dccd71ab490e3b2c75d778e3a62370f6986054"
AMENDMENT_SHA = "ac3ebe973edc33709d3427ee263844384333ea653dbe006eea3cee0cabd92216"
PLAN = "f5d80446337e8d466f9af8196b93954700dc24af"
PLAN_SHA = "3ca56fb5750b922bda8e65abe5e71dcf90f64e90aa2eea1e82d7e3d6d47d9f6b"
ARCHIVE = "9a84f3f256877781b6641dc1f03262085104e6a268d17f69b8fb8f06f347564d"
TABLE = "c6a982ff8f43e83baf23fad27e3ac873b216dda47ea77da5638d5bac9f468ea3"
MEMBER = ("Multi-Institutional Paired Expert Segmentations Radiomic Features  and Reproducibility Evaluation "
          "on SRI/segmentationStats_upenn2cwru_no32-42.csv")
REGIONS = ("WT", "NET", "ED", "ET", "TC")
FIELDS = ("Overlap", "Jaccard", "DICE", "VolumeSimilarity", "FalseNegativeError", "FalsePositiveError",
          "Hausdorff", "Sensitivity", "Specificity", "Accuracy", "Precision")
HEADER = ["SubjectID"] + [f"{name}_{region}" for region in REGIONS for name in FIELDS]
TOL = 0.0001
FRAME, DRAWS, SEED = 31, 10_000, 31047
Z = 1.959963984540054


def check(valid, message):
    if not valid:
        raise ValueError(message)


def source(path):
    private = path.resolve()
    check(not private.is_relative_to(Path(__file__).resolve().parents[1])
          and not path.is_symlink() and path.is_file() and path.stat().st_size == 17190100
          and (private.parent.stat().st_mode | private.stat().st_mode) & 0o077 == 0,
          "Use a private, regular file in a private directory outside the repository")
    with path.open("rb") as f:
        data = f.read(17190101)
    check(sha256(data).hexdigest() == ARCHIVE, "IvyGAP-Radiomics archive digest mismatch")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members = [m for m in archive.infolist() if m.filename == MEMBER]
        check(len(members) == 1 and members[0].file_size == 15010, "Ambiguous or invalid segmentation table")
        table = archive.read(members[0])
    check(sha256(table).hexdigest() == TABLE, "Segmentation table digest mismatch")
    return table


def number(cell, low=0, high=1):
    text = cell.strip().lower()
    if text in ("", "na", "nan", "-nan", "+nan", "inf", "-inf", "+inf", "infinity", "+infinity", "-infinity"):
        return None
    check(len(text) <= 48 and re.fullmatch(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d{1,3})?", text),
          "Malformed measurement")
    value = Decimal(text)
    if value > Decimal("1e30"):
        return None
    check(low <= value <= high and (value == 0 or abs(value) >= Decimal("1e-30")), "Out-of-range measurement")
    return value


class HarmonicMismatch(ValueError):
    """The published Dice is inconsistent with precision and sensitivity."""


def decompose(dice, jaccard, precision, sensitivity, similarity):
    """All five arguments are the original text entries. No team is a reference."""
    d, j, p, s = map(number, (dice, jaccard, precision, sensitivity))
    v = number(similarity, -2, 2)
    if d is not None and j is not None:
        check(abs(float(d) - 2*float(j)/(1+float(j))) <= TOL, "Jaccard/Dice mismatch")
    if d == 0:
        check(p in (None, 0) and s in (None, 0), "Zero overlap is inconsistent with positive ratios")
        return {"status": "zeroDice"}
    if None in (d, j, p, s, v):
        return {"status": "missing"}
    if p+s == 0:
        check(float(d) <= TOL, "Inconsistent undefined denominator")
        return {"status": "undefined"}
    check(p > 0 and s > 0, "Positive Dice is inconsistent with zero precision or sensitivity")
    mismatch = abs(p-s)/(p+s)
    loss = 1-d
    raw = loss - mismatch
    if abs(float(d - 2*p*s/(p+s))) > TOL:
        raise HarmonicMismatch("Precision/sensitivity mismatch")
    check(abs(float(mismatch - abs(v)/2)) <= TOL, "Volume similarity mismatch")
    check(abs(float(raw - 2*(min(p, s)-p*s)/(p+s))) <= TOL and float(raw) >= -TOL, "Spatial loss mismatch")
    return dict(status="valid", dice=float(d), loss=float(loss), mismatch=float(mismatch),
                residual=float(max(0, raw)), corrected=raw < 0, close=20*abs(p-s) <= p+s, low=d < Decimal("0.8"))


def crosscheck(cells, estimates):
    """Redundant reported fields. They can rule out consistency, never establish ground truth."""
    raw = [number(cells[name]) for name in ("DICE", "Jaccard", "Overlap", "FalseNegativeError",
                                             "FalsePositiveError", "Precision", "Sensitivity")]
    raw.append(number(cells["VolumeSimilarity"], -2, 2))
    if None in raw:
        return False
    d, j, overlap, fn, fp, p, s, v = map(float, raw)
    a, b = 1-fn, 1-fp
    if min(a+b, p+s) <= 0:
        return False
    alternate_loss = (1-j)/(1+j)
    floor = abs(v)/2
    if not (abs(overlap - a) <= TOL and abs(2*a*b/(a+b) - d) <= TOL
            and abs(abs(p-s)/(p+s) - floor) <= TOL and abs(d - 2*j/(1+j)) <= TOL):
        return False
    if estimates is None:  # Documented WT stop. No replacement estimate is produced.
        return d <= 2*p*s/(p+s) + TOL and abs(2*p*s/(p+s) - d) > TOL
    return (abs(abs(a-b)/(a+b) - estimates["mismatch"]) <= TOL
            and abs(alternate_loss - estimates["loss"]) <= TOL
            and abs(floor - estimates["mismatch"]) <= TOL
            and abs(alternate_loss - floor - estimates["residual"]) <= TOL)


def measurement(region, cells):
    check(region in REGIONS, "Unknown region")
    try:
        result = decompose(*(cells[key] for key in ("DICE", "Jaccard", "Precision", "Sensitivity", "VolumeSimilarity")))
    except HarmonicMismatch:
        if region != "WT" or not crosscheck(cells, None):
            raise
        return {"status": "failure"}
    check(region != "WT", "Whole-tumor stop pattern changed")
    if result["status"] == "valid" and not crosscheck(cells, result):
        return {"status": "extraFailure"}
    return result


def parse(data):
    rows = csv.reader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
    check(next(rows, None) == HEADER, "Invalid segmentation header")
    people, keys = [], set()
    for cells in rows:
        check(len(cells) == len(HEADER), "Unexpected segmentation fields")
        key = cells[0].strip().lower()
        check(re.fullmatch(r"[a-z0-9_-]*[0-9][a-z0-9_-]*", key) and key not in keys and len(keys) < FRAME,
              "Unclear, missing, duplicate or surplus subject")
        keys.add(key)
        row = dict(zip(HEADER, cells, strict=True))
        people.append({region: measurement(region, {name: row[f"{name}_{region}"] for name in FIELDS})
                       for region in REGIONS})
    check(len(people) == 29, "Published stop count changed")
    for region, expected in zip(REGIONS, (0, 1, 0, 1, 1), strict=True):
        states = [person[region]["status"] for person in people]
        check(states.count("zeroDice") == expected and states.count("failure") == (29 if region == "WT" else 0)
              and states.count("valid") + states.count("extraFailure") == (0 if region == "WT" else 29 - expected),
              "Region support changed")
    return people


def fraction(k, n):
    check(type(k) is int and type(n) is int and 0 <= k <= n <= FRAME, "Invalid fraction")
    if n == 0:
        return dict(cases=k, total=n, value=None, wilson95=None)
    value = k/n
    half = Z * math.sqrt(n*value*(1-value) + Z*Z/4)
    mid = k + Z*Z/2
    lo = (mid-half)/(n+Z*Z) if k else 0.
    hi = (mid+half)/(n+Z*Z) if k < n else 1.
    return dict(cases=k, total=n, value=value, wilson95=[lo, hi])


def paired_means(rows):
    fields = ("dice", "loss", "mismatch", "residual")
    n = len(rows)
    check(2 <= n <= FRAME, "Insufficient support")
    x = np.array([[r[key] for key in fields] for r in rows], dtype=float)
    check(np.isfinite(x).all() and (x >= 0).all() and (x <= 1).all(), "Invalid paired fractions")
    draws = np.random.default_rng(SEED).integers(0, n, size=(DRAWS, n))
    weights = np.zeros((DRAWS, n), dtype=np.int64)
    np.add.at(weights, (np.arange(DRAWS)[:, None], draws), 1)
    means = {}
    for key, values in zip(fields, x.T, strict=True):
        direct = values[draws].mean(axis=1)
        check(np.allclose(direct, weights @ values/n, atol=1e-14, rtol=0), "Bootstrap disagreement")
        value = float(values.mean())
        check(abs(value - math.fsum(row[key] for row in rows)/n) < 1e-14, "Mean mismatch")
        means[key] = dict(value=value, bootstrap95=np.quantile(direct, [.025, .975], method="linear").tolist())
    return means


def aggregate(rows):
    states = [r["status"] for r in rows]
    valid = [r for r in rows if r["status"] == "valid"]
    n = len(valid)
    failures = states.count("failure") + states.count("extraFailure")
    counts = dict(validated=n, zeroDice=states.count("zeroDice"), failed=failures,
                  missing=states.count("missing"), undefined=states.count("undefined"))
    check(sum(counts.values()) == len(rows) and len(rows) <= FRAME, "Unaccounted observations")
    if failures or n < 2:
        return dict(status="withheld", counts=counts)
    means = paired_means(valid)
    close = sum(row["close"] for row in valid)
    both = sum(row["close"] and row["low"] for row in valid)
    check(both == sum(r["low"] for r in valid if r["close"]) and close == n-sum(not r["close"] for r in valid),
          "Count mismatch")
    total = math.fsum(row["residual"] for row in valid)
    bounds = [total/FRAME, (total+FRAME-n)/FRAME]
    for edge, missing in zip(bounds, (0., 1.), strict=True):
        complete = [r["residual"] for r in valid] + [missing]*(FRAME-n)
        check(abs(edge - sum(complete)/FRAME) < 1e-14, "Bound mismatch")
    return dict(status="reported", counts=counts, means=means, residualBounds=bounds,
                roundingCorrections=sum(row["corrected"] for row in valid),
                volumeClose=close, joint=fraction(both, n), amongClose=fraction(both, close))


def run(path):
    people = parse(source(path))
    return dict(schema="cerebro-ivygap-agreement-v1", protocol=PLAN, stop=STOP, amendment=AMENDMENT,
                doi="10.7937/9j41-7d44", version="2", released="2023-04-23", license="CC BY 3.0",
                source="Pati, S., Verma, R., Akbari, H., Bilello, M., Hill, V.B., Sako, C., Correa, R., "
                       "Beig, N., Venet, L., Thakur, S., Serai, P., Ha, S.M., Blake, G.D., Shinohara, R.T., "
                       "Tiwari, P., Bakas, S. (2020). Data from the Multi-Institutional Paired Expert "
                       "Segmentations and Radiomic Features of the Ivy GAP Dataset. The Cancer Imaging Archive.",
                collection="IvyGAP-Radiomics", descriptor="10.1002/mp.14556",
                policy="https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/",
                digests=dict(archive=ARCHIVE, table=TABLE),
                method=dict(primary="ET", tolerance=TOL, maximumVolumeDifference=0.10, diceBelow=0.80,
                            resamplingUnit="person", draws=DRAWS, seed=SEED, wilsonZ=Z),
                coverage=dict(people=37, paired=FRAME, unpaired=6, table=len(people), absent=FRAME-len(people)),
                regions={key: aggregate([p[key] for p in people]) for key in REGIONS},
                contrast=dict(status="withheld", reason="All WT entries failed the Dice identity using precision and sensitivity."),
                limits="Derived from published segmentation statistics. Different workflows and atlas registration "
                       "can affect agreement. No raw image, clinical inference or reference truth.")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    try:
        print(json.dumps(run(parser.parse_args().archive), allow_nan=False, sort_keys=True, indent=2))
    except Exception:
        sys.exit("No release. Verify the private archive, digests, source identities and public validation stop.")
