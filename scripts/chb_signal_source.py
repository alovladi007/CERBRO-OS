"""Pinned CHB-MIT selection, authenticated-by-digest byte ranges and binary timing checks."""
from collections import Counter, defaultdict
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path

import chb_annotations as source

PROTOCOL = "81acf226309d85a66d91bac45409483ab5f23a4d"
PLAN_SHA = "8459c5e55095e4fce6ffa62581972b60053999a34ec7239b5be199f5bad6c194"


def require(ok, message):
    if not ok:
        raise ValueError(message)


@dataclass(frozen=True)
class Record:
    path: str
    digest: str
    annotation: str | None
    seconds: int
    events: tuple
    person: int
    development: bool


def selection(root):
    require(sha256(Path(source.__file__).read_bytes()).hexdigest()==
            "a98e21059b99a0dbaefbde6d5a6f8472a1cf796f16041e8abb1f9fa9b08bba8e",
            "Pinned text reader changed")
    require(sha256((source.ROOT/"docs/CHB-SIGNAL-PLAN.md").read_bytes()).hexdigest() == PLAN_SHA,
            "Protocol changed")
    root = Path(root).resolve()
    source.audit(root)
    manifest = source.checked(root, "SHA256SUMS.txt", source.MANIFEST, False)
    checks = {name:digest for digest,name in (row.split() for row in manifest.decode("ascii").splitlines() if row)}
    def checked(name):
        return source.checked(root, name, checks[name], False)
    positives = source.file_list(checked(source.FILES[1]))
    rows = {item[:5]+"/"+name: (duration,tuple(events),flag)
            for item in source.FILES[2:] for name,duration,events,flag in source.rows(checked(item))}
    selected = defaultdict(dict)
    exclusions = Counter()
    for path in checked("RECORDS").decode("ascii").splitlines():
        if not path.strip():
            continue
        if path not in rows:
            exclusions["missing"] += 1
            continue
        seconds, events, flag = rows[path]
        if not seconds:
            exclusions["untimed"] += 1
        elif flag:
            exclusions["numbering"] += 1
        elif bool(events) != (path in positives):
            exclusions["presence"] += 1
        elif not 600 <= seconds <= 14400:
            exclusions["duration"] += 1
        else:
            case = "chb01" if path[:5] == "chb21" else path[:5]
            selected[case].setdefault(bool(events),path)
    require(exclusions == {"missing":10,"untimed":12,"numbering":1,"presence":2,"duration":14},
            "Selection discrepancy")
    order = sorted(selected, key=lambda case: sha256(("cerbro-chb-signal-v1|"+case).encode("ascii")).digest())
    require(len(order)==22 and all(set(selected[case])=={False,True} for case in order), "Incomplete pairs")
    records=[]
    for label in [False, True]:
        for index,case in enumerate(order):
            path = selected[case][label]
            duration,events,_ = rows[path]
            annotation = checks.get(path+".seizures")
            require(bool(annotation)==label, "Event inventory changed")
            records.append(Record(path,checks[path],annotation,duration,events,index,index<7))
    require(len({r.digest for r in records})==44, "Duplicate recordings")
    for dev,expected in [(True,(14,85212,7)), (False,(30,154675,17))]:
        group = [r for r in records if r.development==dev]
        require((len(group),sum(r.seconds for r in group),sum(len(r.events) for r in group))==expected,
                "Split discrepancy")
    return sorted(records,key=lambda r:(not r.development, bool(r.events) if r.development else False, r.person))


def binary_intervals(raw):
    # Optional WFDB time resolution NOTE and end-of-metadata SKIP. No descriptive text retained.
    preamble = b"\x00X\x17\xfc## time resolution: 256\x00\x00\xec\xff\xff\xff\xff\x01\x00"
    pos = len(preamble) if raw.startswith(preamble) else 0
    marks = []
    tick = 0
    ended = False
    while pos+2 <= len(raw):
        word = int.from_bytes(raw[pos:pos+2],"little")
        pos += 2
        code, delta = divmod(word,1024)
        if word==0:
            ended=True
            break
        if code==59:
            require(delta==0 and pos+4<=len(raw), "Malformed WFDB interval")
            interval = int.from_bytes(raw[pos:pos+2],"little",signed=True)*65536 + int.from_bytes(raw[pos+2:pos+4],"little")
            require(interval>=0,"Negative event interval")
            tick+=interval
            pos+=4
            continue
        require(code==32+len(marks)%2,"Unexpected WFDB event code")
        tick+=delta
        require(not marks or tick>=marks[-1], "Nonmonotonic event markers")
        marks.append(tick)
    require(ended and pos==len(raw) and marks and len(marks)%2==0,"Incomplete binary events")
    pairs=list(zip(marks[::2],marks[1::2]))
    require(all(a<b for a,b in pairs),"Empty reference interval")
    return pairs


def annotation_discrepancies(raw, events, seconds):
    binary = binary_intervals(raw)
    require(len(binary)==len(events) and all(b<=seconds*256 for a,b in binary),"Binary timing discrepancy")
    differences = [abs(sample-t*256) for row, pair in zip(binary,events) for sample,t in zip(row,pair)]
    require(max(differences)<=256,"Binary and summary markers disagree")
    return dict(markerDifferences=sum(v>0 for v in differences),maximumMarkerShiftSamples=max(differences))
