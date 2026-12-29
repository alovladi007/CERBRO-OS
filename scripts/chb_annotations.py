"""Offline audit of the public CHB-MIT 1.0.0 summary text. Never download EDF or individual profiles."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
from urllib.request import HTTPRedirectHandler, build_opener

RELEASE = "chbmit/1.0.0/"
MANIFEST = "f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b"
FILES = ["RECORDS", "RECORDS-WITH-SEIZURES"] + [
    f"chb{i:02}/chb{i:02}-summary.txt" for i in range(1, 25)]
MAX = 150000
ROOT = Path(__file__).resolve().parents[1]


def require(value):
    if not value:
        raise ValueError("Unexpected input in the pinned CHB-MIT summary release")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def checked(cache, name, digest, fetch):
    require(name in ["SHA256SUMS.txt", *FILES])
    path = cache / Path(name).name
    require(not path.is_symlink())
    if path.exists():
        require(path.is_file() and path.stat().st_size <= MAX)
        data = path.read_bytes()
        require(sha256(data).hexdigest() == digest)
        return data
    require(fetch)
    client = build_opener(NoRedirect())
    for base in ["https://physionet-open.s3.amazonaws.com/", "https://physionet.org/files/"]:
        try:
            with client.open(base + RELEASE + name, timeout=60) as response:
                data = response.read(MAX+1)
                if response.status != 200 or len(data)>MAX or sha256(data).hexdigest() != digest:
                    continue
        except OSError:
            continue
        with path.open("xb") as stream:
            stream.write(data)
        return data
    raise ValueError("Could not retrieve verified summary metadata")


def clock(raw):
    h,m,s = map(int,raw.split(":"))
    require(0 <= h <= 27 and 0 <= m < 60 and 0 <= s < 60)
    return h*3600+m*60+s


def rows(data):
    text = data.decode("ascii").replace("\r", "")
    require(text.startswith("Data Sampling Rate: 256 Hz") and "File Name:" in text)
    for block in text.split("File Name:")[1:]:
        name = block.splitlines()[0].strip()
        require(re.fullmatch(r"chb\d{2}[abc]?_\d+\+?\.edf",name))
        times = re.findall(r"^File (Start|End) Time: *([0-9:]+) *$",block,re.M)
        require([key for key,_ in times] in [[], ["Start","End"]])
        seconds = None
        if times:
            seconds = clock(times[1][1]) - clock(times[0][1])
            require(0 < seconds <= 5*3600)
        numbers = re.findall(r"^Number of Seizures in File: *(\d+) *$",block,re.M)
        marks = re.findall(r"^Seizure (?:(\d+) )?(Start|End) Time: *(\d+) seconds *$",block,re.M)
        require(len(numbers)==1 and len(marks)==2*int(numbers[0]) and
                len(marks)==len(re.findall(r"^Seizure ",block,re.M)))
        mismatch = False
        spans = []
        for i in range(0,len(marks),2):
            a,b = marks[i:i+2]
            require(a[1]=="Start" and b[1]=="End")
            mismatch |= any(n and int(n) != i//2+1 for n in (a[0],b[0]))
            start,end = int(a[2]),int(b[2])
            require(0 <= start < end and (seconds is None or end <= seconds) and
                    (not spans or start >= spans[-1][1]))
            spans.append((start,end))
        yield name, seconds, spans, mismatch


def file_list(data):
    names = [line.strip() for line in data.decode("ascii").splitlines() if line.strip()]
    require(len(names) == len(set(names)))
    return set(names)


def audit(cache, fetch=False):
    cache = Path(cache).resolve()
    require(not cache.is_relative_to(ROOT))
    if fetch:
        cache.mkdir(mode=0o700,parents=True,exist_ok=True)
        require(cache.stat().st_mode & 0o077 == 0)
    raw = checked(cache, "SHA256SUMS.txt", MANIFEST, fetch)
    digests = {path:digest for digest,path in
               (line.split() for line in raw.decode("ascii").splitlines() if line.strip())}
    contents = {name:checked(cache, name, digests[name], fetch) for name in FILES}
    records, positives = (file_list(contents[name]) for name in FILES[:2])
    require(records == {p for p in digests if p.endswith(".edf")} and positives <= records)
    seen, tagged, cases = set(), set(), set()
    counts = Counter()
    for name in FILES[2:]:
        case = name.split("/")[0]
        for recording, seconds, events, mismatch in rows(contents[name]):
            key = case+"/"+recording
            require(key in records and key not in seen)
            seen.add(key)
            if events:
                tagged.add(key)
            counts["numberFlags"] += mismatch
            counts["events"] += len(events)
            counts["eventSeconds"] += sum(b-a for a,b in events)
            if seconds is not None:
                cases.add(case)
                counts["timedRecordings"] += 1
                counts["timedEvents"] += len(events)
                counts["timedSeconds"] += seconds
                counts["timedEventSeconds"] += sum(b-a for a,b in events)
    require(tagged == {p.removesuffix(".seizures") for p in digests if p.endswith(".seizures")})
    # The source documentation identifies one returning person across two cases.
    require(cases == {f"chb{i:02}" for i in range(1,24)})
    return dict(schema="cerbro-chb-annotations-v1", release="chbmit/1.0.0", manifestSha256=MANIFEST,
                attribution="Guttag J. CHB-MIT Scalp EEG Database v1.0.0. PhysioNet, 2010.",
                doi="10.13026/C2K01R", license="Open Data Commons Attribution License v1.0",
                limitation="File clock spans are not validated monitoring time. No waveform or detector evaluation.",
                bytes=len(raw)+sum(map(len,contents.values())), scope="text-summaries-only",
                summaries=len(FILES)-2, listedRecordings=len(records), summarizedRecordings=len(seen),
                unsummarized=len(records-seen), untimed=len(seen)-counts["timedRecordings"],
                timedCases=len(cases), timedPeople=len(cases)-1, filesWithEvents=len(tagged),
                positiveListDisagreements=len(positives ^ tagged), **counts)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true", help="Retrieve missing public text files only")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        print(json.dumps(audit(args.cache,args.fetch), indent=2))
    except (ValueError, KeyError, OSError, IndexError):
        sys.exit("No result. Verify the private cache, published hashes, metadata files and release layout.")
