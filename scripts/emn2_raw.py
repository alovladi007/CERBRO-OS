"""Offline EMN-2 multichannel analysis. Import only pinned CC0 files."""
import argparse
from collections import Counter
import hashlib
import io
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import numpy as np
from scipy import signal, stats

from human_eeg import SOURCE, TIMES, summary_pairs, digest, evaluate, holm, report, require, table

RAW = "0b5b247e4e9e001fb927b847bf6f359bd0f002293062f946de499529efe0ded3"
WIDE = "1ffa34c08b7aa83fdba0893a58077463e06d0f7bda1806043659a0aef60fbf1d"
PLAN = "16ae9f736b259efbea22ae914d255cf5ef8e221f"
BANDS = [(5, 8), (8, 10), (10, 12), (12, 30), (30, 51)]
FS = 256


def cardiac(blob, people):
    """Read only matching fields and four source measurements, ignoring all survey items."""
    require(digest(blob) == WIDE)
    with ZipFile(io.BytesIO(blob)) as z:
        strings = ["".join(e.itertext()) for e in ET.fromstring(z.read("xl/sharedStrings.xml"))]
        rows = ET.fromstring(z.read("xl/worksheets/sheet1.xml")).find("{*}sheetData")
    expected = dict(A="id", B="Group", E="Issues", IV="rmssd_pre", IW="rmssd_post",
                    JH="sdnn_pre", JI="sdnn_post")
    result, seen = {}, set()
    for i, row in enumerate(rows):
        data = {}
        for cell in row:
            k = cell.get("r").rstrip("0123456789")
            if k in expected:
                require(cell.find("{*}f") is None)
                v = cell.findtext("{*}v")
                data[k] = strings[int(v)] if cell.get("t") == "s" else float(v)
        if i == 0:
            require(data == expected)
            continue
        key = data["A"]
        require(key not in seen and people[key][:2] == (data["B"], data["E"]))
        seen.add(key)
        values = [[data.get("IV"), data.get("JH")], [data.get("IW"), data.get("JI")]]
        if all(isinstance(v, float) and np.isfinite(v) and v > 0 for pair in values for v in pair):
            result[key] = np.log(values)
    require(seen == set(people))
    return result


def manifest(meta, people):
    m = meta["data"]["latestVersion"]
    require(m["datasetPersistentId"] == "doi:"+SOURCE)
    require(m["versionState"] == "RELEASED" and (m["versionNumber"], m["versionMinorNumber"]) == (2, 0)
            and m["license"]["rightsIdentifier"] == "CC0-1.0")
    files = {}
    for f in m["files"]:
        if f.get("directoryLabel") != "EMN-2 Analysis/EEG Raw Data":
            continue
        d = f["dataFile"]
        match = re.fullmatch(r"EMN_([0-9]+)_(Real|Sham)_(Pre|Post)\.txt", f["label"])
        require(match and f["restricted"] is False and d["filename"] == f["label"])
        key, arm, time = match.groups()
        slot = int(key), time
        require(people[slot[0]][0] == arm and slot not in files)
        require(type(d["id"]) is int and 0 < d["filesize"] <= 50_000_000)
        files[slot] = d
    require(set(files) == {(k, t) for k in people for t in TIMES})
    listed = sorted([d["id"], d["filename"], d["filesize"], d["md5"]] for d in files.values())
    require(digest(json.dumps(listed, separators=(",", ":")).encode()) ==
            "4163105051a800b86af976a3387831eb9cfff58a3f74f3a224c889fcbc1199a0")
    return files


def read_checked(root, d):
    path = root / (str(d["id"]) + ".raw")
    require(not path.is_symlink() and path.stat().st_size == d["filesize"])
    blob = path.read_bytes()
    require(hashlib.md5(blob, usedforsecurity=False).hexdigest() == d["md5"])
    return blob


def verify(root, files):
    entries, checks = [], {}
    for d in files.values():
        h = digest(read_checked(root, d))
        checks[d["id"]] = h
        entries.append([d["id"], d["filename"], d["filesize"], h])
    require(len(set(checks.values())) == 80)
    require(digest(json.dumps(sorted(entries), separators=(",", ":")).encode()) == RAW)
    return checks


def features(data, *, individual=False):
    """Use complete windows, never interpolate across bad segments."""
    width = 4 * FS
    channels = 1 if individual else 5
    require(data.ndim == 2 and data.shape[1] == channels and len(data) >= width)
    n = len(data) // width
    x = data[:n*width].reshape(n, width, channels)
    span = np.ptp(x, axis=1)
    keep = np.isfinite(x).all(axis=(1, 2)) & (span > 0).all(1) & (span <= 250).all(1)
    qc = dict(samples=len(data), windows=n, retained=int(keep.sum()), tail=len(data) % width)
    if keep.sum() < 15:
        return qc, None
    x = signal.detrend(x[keep], axis=1)
    freq, psd = signal.periodogram(x, fs=FS, axis=1, window="hann", detrend=False)
    powers = np.stack([psd[:, (freq >= a) & (freq < b)].mean(1) for a, b in BANDS], axis=2)
    require((powers > 0).all() and np.isfinite(powers).all())
    bands = np.median(10*np.log10(powers), axis=0)
    alpha = np.median(10*np.log10(powers[:, :, 1:3].mean(2)), axis=0)
    if individual:
        return qc, dict(spectral=bands.ravel(), quality=[n, 1-keep.mean()], alpha=alpha)
    cov = x.transpose(0, 2, 1) @ x / (width-1)
    cov = .95*cov + .05*cov.trace(axis1=1, axis2=2)[:, None, None]*np.eye(5)/5
    eig, vec = np.linalg.eigh(cov)
    require((eig > 0).all())
    log_cov = (vec * np.log(eig)[:, None, :]) @ vec.transpose(0, 2, 1)
    return qc, dict(spectral=bands.ravel(), covariance=np.median(log_cov, axis=0)[np.triu_indices(5)],
                    quality=[n, 1-keep.mean()], alpha=alpha)


def paired_models(eeg, hrv):
    models = [("spectral", eeg), ("cardiac", hrv), ("combined", np.concatenate([eeg, hrv], axis=2))]
    return holm([dict(model=name, **evaluate(x)) for name, x in models], "swapP")


def sensitivity(singles, eligible, heart):
    cols = [1, 2, 4]
    counts = [sum(all(singles[k, t][col] is not None for t in TIMES) for k in eligible)
              for col in range(5)]
    keys = [k for k in eligible if all(singles[k, t][c] is not None for c in cols for t in TIMES)]
    def pairs(name, ids):
        return np.array([[np.concatenate([singles[k, t][c][name] for c in cols])
                          for t in TIMES] for k in ids])
    raw = [dict(model=name, **evaluate(pairs(name, keys))) for name in ("spectral", "quality")]
    both = [k for k in keys if k in heart]
    return dict(planCommit="2cdf889ac31905c549eedc83cee7dc7ccd48aa62",
                positions=[c+1 for c in cols], pairsByPosition=counts,
                raw=holm(raw, "swapP"), matched=paired_models(pairs("spectral", both),
                    np.array([heart[k] for k in both])), scope="post hoc sensitivity only")


def matched_summary(people, heart):
    pairs = summary_pairs(people)
    keys = [k for k in pairs if k in heart]
    return dict(planCommit="6f47d904eab0656eb65de50c6bb09eb6be1c9ec4", scope="post hoc matched PZ summaries",
                matched=paired_models(np.array([pairs[k] for k in keys]), np.array([heart[k] for k in keys])))


def add_global_check(result):
    # Post hoc sensitivity across all timing models, including overlapping groups.
    s = result["sensitivity"]
    rows = ([result["primary"]] + result["raw"] + result["matched"] + s["raw"]
            + s["matched"] + result["summaryFusion"]["matched"])
    result["timingTests"] = len(rows)
    for row, adjusted in zip(rows, holm([dict(r) for r in rows], "swapP")):
        row["allTimingHolmP"] = adjusted["holmP"]
    return result


def analyze(root):
    people = table((root / "spectra.csv").read_bytes())
    heart = cardiac((root / "wide").read_bytes(), people)
    files = manifest(json.loads((root / "meta.json").read_bytes()), people)
    checks = verify(root, files)
    totals, used = Counter(), Counter()
    results, singles = {}, {}
    for slot, d in files.items():
        blob = read_checked(root, d)
        require(digest(blob) == checks[d["id"]])
        data = np.loadtxt(io.BytesIO(blob), delimiter=",", usecols=range(5))
        qc, values = features(data)
        singles[slot] = [features(col[:, None], individual=True)[1] for col in data.T]
        totals.update(qc)
        results[slot] = qc, values
    eligible = [k for k, (_, issue, _) in people.items() if issue == "n"]
    keys = [k for k in eligible if all(results[k, t][1] is not None for t in TIMES)]
    for k in keys:
        for t in TIMES:
            used.update(results[k, t][0])

    def pairs(field, ids):
        return np.array([[results[k, t][1][field] for t in TIMES] for k in ids])

    raw = [dict(model=name, **evaluate(pairs(name, keys))) for name in ("spectral", "covariance", "quality")]
    both = [k for k in keys if k in heart]
    eeg, hrv = pairs("spectral", both), np.array([heart[k] for k in both])
    matched = paired_models(eeg, hrv)
    alignment = []
    for channel in ["AF7", "AF8", "PZ"]:
        observations = [(results[k, t][1]["alpha"], float(people[k][2][t, channel]["alpha"]))
                        for k in keys for t in TIMES if (t, channel) in people[k][2]]
        a, b = map(np.array, zip(*observations))
        alignment.append(dict(channel=channel, sessions=len(b), rho=[
            float(stats.spearmanr(column, b).statistic) for column in a.T]))
    result = dict(**report(people), extensionCommit=PLAN, rawSha256=RAW, heartSha256=WIDE,
                files=len(files), bytes=sum(d["filesize"] for d in files.values()), hz=FS,
                bands=BANDS, allFiles=dict(totals), analyzed=dict(used), channelCheck=alignment,
                eligible=len(eligible), excludedByWindowRule=len(eligible)-len(keys),
                missingCardiacPairs=len(keys)-len(both), raw=holm(raw, "swapP"),
                matched=matched, summaryFusion=matched_summary(people, heart),
                sensitivity=sensitivity(singles, eligible, heart),
                limitations="Exploratory session timing in one study. Sensor order unconfirmed. No clinical inference.")
    return add_global_check(result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    print(json.dumps(analyze(args.directory), indent=2, allow_nan=False, sort_keys=True))
