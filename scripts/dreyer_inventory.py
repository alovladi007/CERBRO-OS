"""Pinned Dreyer archive directory audit. No file extraction or participant output."""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import re
import sys
from urllib.request import build_opener
from zipfile import ZipFile, ZIP_DEFLATED

from graz_fetch import NoRedirect
from physionet_fetch import ensure, private

DOI = "10.5281/zenodo.8089820"
URL = "https://zenodo.org/records/8089820/files/BCI%20Database.zip"
SIZE, START = 27475466178, 27475298591
PIN = "ae0ec23e4457833d81ec03e81bc0a000c2ae91d6800ad9d65b34d34a6c759642"
NAME = re.compile(r"BCI Database/Signals/DATA ([ABC])/([ABC]\d+)/\2_"
                  r"(?:R(\d+)_(acquisition|onlineT)|(CE|OE)_baseline)\.gdf")
TYPES = ("baseline", "acquisition", "feedback")


class Directory(io.BytesIO):
    """Make only the end of a ZIP64 stream addressable at original offsets."""
    def __init__(self, data):
        super().__init__(data)
        self.start = SIZE-len(data)

    def tell(self):
        return super().tell()+self.start

    def seek(self, offset, whence=0):
        return super().seek(offset-self.start if whence == 0 else offset, whence)+self.start


def checked(data):
    ensure(len(data) == SIZE-START and sha256(data).hexdigest() == PIN, "Release directory mismatch")
    return data


def fetch():
    from urllib.request import Request
    req = Request(URL, headers={"Range": f"bytes={START}-{SIZE-1}", "Accept-Encoding": "identity"})
    with build_opener(NoRedirect).open(req, timeout=45) as response:
        ensure(response.status == 206 and response.headers.get("Content-Range") ==
               f"bytes {START}-{SIZE-1}/{SIZE}", "A bounded archive range is required")
        return checked(response.read(SIZE-START+1))


def local(path):
    private(path.parent)
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size == SIZE-START,
           "Provide a private release directory range")
    return checked(path.read_bytes())


def summarize(entries):
    records, seen, offsets = defaultdict(set), set(), set()
    for member in entries:
        if not member.filename.lower().endswith(".gdf"):
            continue
        match = NAME.fullmatch(member.filename)
        ensure(match is not None and match[2][0] == match[1], "Unexpected GDF location")
        ensure(member.compress_type == ZIP_DEFLATED and member.flag_bits == 0 and
               member.file_size > 0 and 0 < member.compress_size < START and
               0 <= member.header_offset < START-member.compress_size, "Invalid GDF member")
        token = (member.file_size, member.CRC)
        ensure(token not in seen and member.header_offset not in offsets, "Duplicate GDF candidate")
        seen.add(token)
        offsets.add(member.header_offset)
        if match[5]:
            role, slot = "baseline", match[5]
        else:
            slot = int(match[3])
            ensure(1 <= slot <= 6 and match[4] == ("acquisition" if slot <= 2 else "onlineT"),
                   "Invalid motor run")
            role = "acquisition" if slot <= 2 else "feedback"
        runs = records[match[2]]
        ensure((role, slot) not in runs, "Duplicate run")
        runs.add((role, slot))
    ensure(Counter(k[0] for k in records) == dict(A=60, B=21, C=6), "Study sizes changed")

    def totals(parts):
        selected = [v for k, v in records.items() if k[0] in parts]
        counts = Counter(role for v in selected for role, _ in v)
        runs = counts["acquisition"]+counts["feedback"]
        return dict(identifiers=len(selected), gdf=sum(counts.values()), motorRuns=runs,
                    missingMotorSlots=6*len(selected)-runs, **{k: counts[k] for k in TYPES})

    all_data, default = totals("ABC"), totals("AB")
    ensure(all_data["gdf"] == 694 and default["baseline"] == 162 and default["acquisition"] == 162
           and default["feedback"] == 322 and totals("C")["motorRuns"] == 36, "Unexpected inventory")
    return dict(distributed=all_data, benchmarkCandidates=default)


def report(data):
    with ZipFile(Directory(checked(data))) as bundle:
        members = bundle.infolist()
        ensure(len(members) == 1167, "Directory membership changed")
        counts = summarize(members)
    return dict(schema="cerbro-dreyer-inventory-v1", doi=DOI, license="CC BY 4.0",
                attribution="Dreyer, Roc, Rimbert, Pillette and Lotte (2023). Derived archive counts.",
                archiveBytes=SIZE, directoryBytes=SIZE-START, directorySha256=PIN,
                entries=len(members), signalsVerified=False, **counts)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--directory-range", type=Path)
    mode.add_argument("--fetch", action="store_true", help="Fetch the pinned directory only")
    args = parser.parse_args()
    try:
        result = report(fetch() if args.fetch else local(args.directory_range))
        print(json.dumps(result, allow_nan=False, indent=2))
    except Exception:
        sys.exit("Directory check failed. No EEG data or results were exported.")
