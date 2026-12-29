"""Summarize age and metadata coverage of CHB-MIT v1.0.0. No EEG, dates or individual output."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from urllib.request import build_opener

import chb_annotations as chb

ROSTER = "351eaea5e090265d422fac595fa5fb8e8edfb0232091e623c852c505697fd66b"
BANDS = ("0–5","6–11","12–17")


def verified_roster(cache, fetch):
    # A missing roster can be read transiently. Do not create a second copy of the table.
    path = cache / "SUBJECT-INFO"
    chb.require(not path.is_symlink())
    if path.exists():
        chb.require(path.is_file() and path.stat().st_size == 284)
        data = path.read_bytes()
        chb.require(sha256(data).hexdigest() == ROSTER)
        return data
    chb.require(fetch)
    client = build_opener(chb.NoRedirect())
    for base in ("https://physionet-open.s3.amazonaws.com/", "https://physionet.org/files/"):
        try:
            with client.open(base+chb.RELEASE+"SUBJECT-INFO", timeout=40) as response:
                data = response.read(285)
                if response.status == 200 and sha256(data).hexdigest() == ROSTER:
                    return data
        except OSError:
            continue
    raise ValueError("Could not verify the published roster")


def age_bands(data):
    lines = data.decode("ascii").splitlines()
    chb.require(lines[0].split("\t") == ["Case","Gender","Age (years)"])
    ages = {}
    for line in lines[1:]:
        if not line.strip():
            continue
        case, _, raw_age = line.split("\t")
        chb.require(re.fullmatch(r"chb[0-9]{2}",case) and case not in ages)
        age = float(raw_age)
        chb.require(0 <= age < 100)
        ages[case] = age
    chb.require(set(ages)=={f"chb{i:02}" for i in range(1,24)})
    # PhysioNet documents one return encounter. Use age at initial observation.
    chb.require(ages["chb21"] >= ages["chb01"])
    del ages["chb21"]
    return {case:BANDS[0 if age < 6 else 1 if age < 12 else 2]
            for case,age in ages.items() if age < 18}


def aggregate(bands, files):
    counters = {name:Counter() for name in BANDS}
    for person, band in bands.items():
        counts = counters[band]
        counts["people"] += 1
        chb.require(files.get(person))
        for seconds in files[person]:
            counts["listed"] += 1
            if seconds is not None:
                counts["withClocks"] += 1
    results=[]
    for band,counts in counters.items():
        if counts["people"] < 5:
            results.append(dict(band=band,withheld=True))
        else:
            results.append(dict(band=band,people=counts["people"],listed=counts["listed"],
                                withClocks=counts["withClocks"]))
    return results


def audit(cache,fetch=False):
    cache = Path(cache).resolve()
    release = chb.audit(cache,fetch)
    manifest = chb.checked(cache,"SHA256SUMS.txt",chb.MANIFEST,False)
    checks = {line.split()[1]:line.split()[0] for line in manifest.decode("ascii").splitlines()
              if line.strip()}
    chb.require(checks["SUBJECT-INFO"]==ROSTER)
    bands = age_bands(verified_roster(cache,fetch))
    # Reconcile against the file index. Never treat absent age metadata as an age of zero.
    files = {person:[] for person in bands}
    index = chb.file_list(chb.checked(cache,"RECORDS",checks["RECORDS"],False))
    durations = {}
    for rel in chb.FILES[2:]:
        case = rel.split("/")[0]
        for name, seconds, _, _ in chb.rows(chb.checked(cache,rel,checks[rel],False)):
            durations[case+"/"+name] = seconds
    for key in sorted(index):
        case = key.split("/")[0]
        person = "chb01" if case=="chb21" else case
        if person in bands:
            files[person].append(durations.get(key))
    return dict(schema="cerbro-pediatric-index-v1", scope="published-metadata-only",
                release=release["release"], attribution=release["attribution"], doi=release["doi"],
                license=release["license"], manifestSha256=chb.MANIFEST, rosterSha256=ROSTER,
                sourceBytes=release["bytes"]+284, bands=aggregate(bands,files),
                limitations="Age at first observation. Excludes adults at entry and unknown ages. "
                "Clocks describe metadata availability only. No family links, signal quality or outcomes evaluated.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache",type=Path)
    parser.add_argument("--fetch",action="store_true",help="Retrieve checksum-verified public metadata")
    args = parser.parse_args()
    try:
        print(json.dumps(audit(args.cache,args.fetch),ensure_ascii=False,indent=2))
    except (ValueError,IndexError,KeyError,OSError):
        sys.exit("No report. Check the pinned release, private cache and roster metadata.")
