"""Read only committed metadata and Git-annex pointers for ds004148, never signals."""
import collections
import csv
import io
import itertools
import json
from pathlib import Path
import re
import subprocess
import sys

from bids_release_gate import safe_git

COMMIT = "0c740d838a2c33feeec0b6e514aea323d0e65ca4"
TASKS = ("eyesclosed", "eyesopen", "mathematic", "memory", "music")
SESSIONS = ("session1", "session2", "session3")
SUFFIXES = ("_eeg.eeg", "_eeg.vhdr", "_eeg.vmrk", "_eeg.json", "_channels.tsv")
PATTERN = re.compile(r"(sub-[A-Za-z0-9]+)/ses-(session[123])/eeg/\1_ses-\2_task-([a-z]+)_eeg\.vhdr")


def check(ok):
    if not ok:
        raise ValueError("Unexpected ds004148 version, inventory or format")


def git_entries(root):
    check(safe_git(root, "rev-parse", "refs/tags/1.0.0^{commit}").decode().strip() == COMMIT)
    records = {}
    for row in safe_git(root, "ls-tree", "-rz", COMMIT).split(b"\0"):
        if row:
            meta, rel = row.decode().split("\t", 1)
            mode, kind, oid = meta.split()
            check(kind == "blob" and mode in ("100644", "100755", "120000"))
            records[rel] = (mode, oid)
    return records


def blobs(root, entries, *, pointers_only=False):
    # Read only the exact blob IDs from the pinned tree. Batch to avoid 4,500 subprocesses.
    if pointers_only:
        ids = sorted({oid for mode, oid in entries.values() if mode == "120000"})
    else:
        ids = sorted({oid for name, (_, oid) in entries.items() if name.endswith(SUFFIXES)})
    check(len(ids) <= 4500)
    process = subprocess.run(["git", "-c", "protocol.allow=never", "-C", str(root),
                              "cat-file", "--batch"], input="".join(i+"\n" for i in ids).encode(),
                             env={"GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1",
                                  "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"},
                             capture_output=True, check=True, timeout=30)
    stream = io.BytesIO(process.stdout)
    result = {}
    for oid in ids:
        identity, kind, size = stream.readline().decode().split()
        check(identity == oid and kind == "blob" and 0 < int(size) <= 65536)
        result[oid] = stream.read(int(size))
        check(stream.read(1) == b"\n")
    return result


def pointer(link):
    match = re.fullmatch(r"\.\./\.\./\.\./\.git/annex/objects/[\w-]+/[\w-]+/"
                         r"(MD5E-s([0-9]+)--([0-9a-f]{32})\.(eeg|vhdr|vmrk))/\1", link)
    check(match)
    return int(match[2]), match[3], match[4]


def inspect(root):
    entries = git_entries(root)
    content = blobs(root, entries)
    def blob(name, expected):
        mode, oid = entries[name]
        check(mode == expected)
        return content[oid].decode("utf-8-sig")
    records = {}
    declared = collections.Counter()
    signal_hashes = set()
    for path in sorted(p for p in entries if p.endswith(".vhdr")):
        match = PATTERN.fullmatch(path)
        check(match and match[3] in TASKS)
        subject, session, task = match.groups()
        stem = path[:-len("_eeg.vhdr")]
        info = json.loads(blob(stem+"_eeg.json", "100644"))
        check(info["SamplingFrequency"] == 500 and info["RecordingDuration"] == 300
              and info["TaskName"].replace(" ", "") == task)
        channels = list(csv.DictReader(io.StringIO(blob(stem+"_channels.tsv", "100644")), delimiter="\t"))
        check(len(channels) == len({c["name"] for c in channels}) == 61 and
              all((c["type"], c["units"], c["sampling_frequency"]) == ("EEG", "uV", "500") for c in channels))
        declared[info["EEGChannelCount"]] += 1
        sizes = []
        for suffix in SUFFIXES[:3]:
            size, checksum, ext = pointer(blob(stem+suffix, "120000"))
            check(ext == suffix.split(".")[-1])
            if ext == "eeg":
                check(checksum not in signal_hashes)
                signal_hashes.add(checksum)
            sizes.append(size)
        records[subject, session, task] = dict(stem=stem, channels=[c["name"] for c in channels],
            count=info["EEGChannelCount"], mismatch=info["EEGChannelCount"] != len(channels),
            irregular=sizes[0] % (2*len(channels)) != 0, signalBytes=sizes[0], bytes=sum(sizes))
    subjects = sorted({k[0] for k in records})
    check(len(subjects) == 60 and set(records) == set(itertools.product(subjects, SESSIONS, TASKS)))

    def totals(rows):
        return dict(recordings=len(rows), bytes=sum(r["bytes"] for r in rows),
                    signalBytes=sum(r["signalBytes"] for r in rows),
                    countMismatch=sum(r["mismatch"] for r in rows),
                    irregularBytes=sum(r["irregular"] for r in rows))

    contrasts = []
    for pair in itertools.combinations(TASKS, 2):
        eligible = 0
        usable_bytes = 0
        selected = []
        for sub in subjects:
            rows = [records[sub, session, task] for session in SESSIONS for task in pair]
            selected.extend(rows)
            if all(not r["mismatch"] and not r["irregular"] for r in rows):
                eligible += 1
                usable_bytes += sum(r["bytes"] for r in rows)
        contrasts.append(dict(tasks=pair, candidatePeople=eligible, candidateBytes=usable_bytes,
                              **totals(selected)))
    summary = dict(schema="cerbro-brainvision-inventory-v1", accession="ds004148", version="1.0.0",
                   commit=COMMIT, people=len(subjects), sessions=SESSIONS, tasks=TASKS, hz=500,
                   declaredChannels=dict(declared), channelRows=61, contrasts=contrasts,
                   scope="metadata-only", **totals(list(records.values())))
    return summary, records


if __name__ == "__main__":
    print(json.dumps(inspect(Path(sys.argv[1]))[0], indent=2, sort_keys=True))
