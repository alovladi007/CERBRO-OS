"""Offline duplicate screen for the fixed Dreyer GDF 1.25 motor-run format."""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import struct
import sys

from physionet_fetch import private, ensure


def inspect(stream, size):
    """Compare sample bytes separately from the event table. No channel or subject output."""
    header = stream.read(8448)
    ensure(len(header) == 8448 and header[:8] == b"GDF 1.25" and
           struct.unpack_from("<Q", header, 184)[0] == len(header), "Unexpected GDF header")
    n, numerator, denominator, channels = struct.unpack_from("<qIIH", header, 236)
    ensure(0 < n <= 1000000 and (numerator,denominator,channels) == (1,512,32) and
           set(struct.unpack_from("<32i", header, 256+216*32)) == {1} and
           set(struct.unpack_from("<32i", header, 256+220*32)) == {17}, "Unsupported GDF design")
    # Include signal definitions and scaling, exclude identifying file-header fields.
    digest = sha256(header[256:])
    remaining = n*32*8
    ensure(8 < size-remaining-len(header) <= 65536, "Invalid event size")
    while remaining:
        block = stream.read(min(remaining, 131072))
        ensure(len(block)>0, "Truncated sample data")
        digest.update(block)
        remaining -= len(block)
    tail = stream.read(65537)
    count = struct.unpack_from("<I",tail,4)[0]
    ensure(tail[0] == 1 and 0 < count <= 10000 and len(tail) == 8+6*count and
           size == len(header)+256*n+len(tail), "Unsupported event table")
    positions = struct.unpack_from(f"<{count}I",tail,8)
    types = struct.unpack_from(f"<{count}H",tail,8+4*count)
    cues = [(p,t) for p,t in zip(positions,types) if t in (769,770)]
    ensure(len(cues)>0 and all(0 <= p <= n for p,_ in cues) and
           all(x[0]<y[0] for x,y in zip(cues,cues[1:])), "Invalid hand events")
    return digest.digest(), cues


def aggregate(items):
    groups = defaultdict(list)
    for signal, events in items:
        groups[signal].append(events)
    total = sum(map(len,groups.values()))
    ensure(total >= 2, "At least two runs required")
    repeated = conflicts = mismatched = compared = different_times = 0
    for rows in groups.values():
        if len(rows)<2:
            continue
        repeated += 1
        for j, a in enumerate(rows):
            for b in rows[:j]:
                if [x for x,_ in a] != [x for x,_ in b]:
                    different_times += 1
                    continue
                changes = sum(t!=u for (_,t),(_,u) in zip(a,b))
                conflicts += int(changes>0)
                compared += len(a)
                mismatched += changes
    return dict(screenedRuns=total, repeatedSignalGroups=repeated, conflictingLabelPairs=conflicts,
                differentTimingPairs=different_times, alignedCueComparisons=compared,
                conflictingCues=mismatched)


def run(root):
    root = private(root)

    def rows():
        for path in root.iterdir():
            if path.suffix.lower() != ".gdf":
                continue
            ensure(path.is_file() and not path.is_symlink(), "Unsafe input")
            with path.open("rb") as stream:
                yield inspect(stream, path.stat().st_size)
    return aggregate(rows())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder",type=Path)
    try:
        print(json.dumps(run(parser.parse_args().folder),allow_nan=False))
    except Exception:
        sys.exit("No report. Supply a private folder of compatible GDF motor runs.")
