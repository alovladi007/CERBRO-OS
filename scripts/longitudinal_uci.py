"""Rebuild the aggregate Parkinsons Telemonitoring review from a verified UCI archive."""
import argparse
from collections import defaultdict
import csv
from hashlib import sha256
import io
import json
import math
import os
from pathlib import Path
from statistics import fmean, median
import subprocess
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
ZIP_SHA = "2f82bb0ef96fa7d8d7edf4d97b89173e07c2cca7723440a64bc38918a83345df"
TABLE_SHA = "f2c7d5025dec4e92e7feae367a5f7ccf58789a10ac6b54bdf15976c599f9dd39"
WINDOWS = ((0, 30), (60, 120), (150, 210))


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read_release(path):
    require(not path.is_symlink() and path.is_file() and path.stat().st_size < 400_000
            and not path.resolve().is_relative_to(ROOT), "Choose the original UCI archive outside the source tree")
    content = path.read_bytes()
    require(sha256(content).hexdigest() == ZIP_SHA, "Archive digest changed")
    with ZipFile(io.BytesIO(content)) as archive:
        table = archive.read("parkinsons_updrs.data")
    require(sha256(table).hexdigest() == TABLE_SHA, "Table digest changed")
    return list(csv.DictReader(io.StringIO(table.decode("ascii"))))


def reduce_visits(rows):
    people = {row["subject#"] for row in rows}
    require(len(rows) == 5875 and people == {str(i) for i in range(1, 43)}, "Unexpected source coverage")
    ordered = sorted(people, key=lambda p: sha256(("longitudinal-uci-189-v1|" + p).encode("ascii")).digest())
    development = set(ordered[:21])
    daily = defaultdict(list)
    negative = 0
    outside = 0
    for row in rows:
        day = math.floor(float(row["test_time"]))
        value = float(row["HNR"])
        require(math.isfinite(value), "Missing HNR")
        if day < 0:
            negative += 1
            continue
        visit = next((i for i, (lo, hi) in enumerate(WINDOWS) if lo <= day < hi), None)
        if visit is None:
            outside += 1
            continue
        daily[row["subject#"], visit, day].append(value)
    grouped = defaultdict(list)
    for (p, visit, day), values in daily.items():
        grouped[p, visit].append((day, median(values)))
    summaries = {"development": [], "evaluation": []}
    text = ["person,partition,visit,day,value"]
    for p in ordered:
        partition = "development" if p in development else "evaluation"
        data = {}
        for visit in range(3):
            values = grouped[p, visit]
            if values:
                day = median(row[0] for row in values)
                hnr = median(row[1] for row in values)
                data[visit] = (day, hnr)
                text.append(f"p{p},{partition},{visit},{day},{hnr}")
        require(data, "A participant has no eligible visits")
        summaries[partition].append(data)
    counts = dict(sourceRows=len(rows), negativeTimeRows=negative, outsideWindowRows=outside,
                  retainedRows=sum(map(len, daily.values())), personDays=len(daily), visits=len(text)-1)
    require(counts["retainedRows"]+negative+outside == len(rows), "Unaccounted source rows")
    return "\n".join(text) + "\n", summaries, counts


def verify_aggregates(report, summaries):
    target = report["outcomes"]["value"]
    for partition, people in summaries.items():
        result = target[partition]
        pairs = [person for person in people if 0 in person and 2 in person]
        changes = [person[2][1] - person[0][1] for person in pairs]
        require(result["change"]["n"] == len(changes), "Pair count mismatch")
        require(abs(result["change"]["mean"] - fmean(changes)) < 1e-10, "Paired change mismatch")
        for i in range(3):
            require(result["windows"][i]["measured"] == sum(i in person for person in people),
                    "Visit count mismatch")
    def rate(person):
        return (person[1][1]-person[0][1]) / (person[1][0]-person[0][0])
    group = fmean(rate(p) for p in summaries["development"] if 0 in p and 1 in p)
    triples = [person for person in summaries["evaluation"] if len(person) == 3]
    evaluation = target["forecast"]
    require(evaluation["evaluated"] == len(triples), "Forecast count mismatch")
    for name, model in (("persistence", lambda p: 0), ("pooled", lambda p: group), ("personal", rate)):
        errors = [abs(p[1][1] + model(p)*(180-p[1][0])-p[2][1]) for p in triples]
        require(abs(fmean(errors)-evaluation[name+"Mae"]) < 1e-10, "Forecast error mismatch")


def build(path):
    visits, summaries, counts = reduce_visits(read_release(path))
    command = ["node", str(ROOT / "scripts/longitudinal_release.mjs")]
    result = subprocess.run(command, input=visits, text=True, capture_output=True, check=True, timeout=90)
    report = json.loads(result.stdout)
    verify_aggregates(report, summaries)
    return dict(
        source=dict(title="Parkinsons Telemonitoring", doi="https://doi.org/10.24432/C5ZS3N",
                    credit="Tsanas A and Little M (2009), UCI Machine Learning Repository",
                    license="CC BY 4.0", licenseUrl="https://creativecommons.org/licenses/by/4.0/",
                    archiveSha256=ZIP_SHA, tableSha256=TABLE_SHA,
                    adaptation="HNR medians within person-day, then medians across days in each visit window. Interpolated UPDRS scores excluded."),
        coverage=counts, report=report,
    )


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    print("export const LONGITUDINAL_EVIDENCE = " + json.dumps(build(args.archive), indent=2, sort_keys=True, allow_nan=False) + ";")
