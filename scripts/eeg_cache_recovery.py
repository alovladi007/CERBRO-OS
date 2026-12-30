"""Count verified, missing and rejected EEG scoring inputs without modifying any cache."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import sys
from zipfile import BadZipFile, ZIP_STORED, ZipFile

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cho_fetch
import eeg_cohort_session as session
import graz_fetch
import imagery_pilot_source as pilot
import packed_imagery
import physionet_fetch as phys

require = session.require
files = session.files
GRAZ = "6c0421fce3949278058dae0591a31ddbeed6a9dde5286fe67fa79a0b451ce8a0"
CHO = "fd753e39835a98403fbe188d7048a59239d998d1ac60f9fb8d5a559dedf70217"
EXPECTED = {"source": 327, "graz": 18, "cho": 52}


def read(path, maximum):
    with files.reader(path, maximum + 1) as stream:
        return stream.read()


def stamp(path):
    try:
        return files.stamp(path.lstat())
    except FileNotFoundError:
        return None


def reduced(raw, expected):
    """Check the original np.savez layout and hash typed arrays, not container bytes."""
    names = {"marker", *(side + suffix for side in ("left", "right")
                         for suffix in ("", "_voltage", "_mi"))}
    arrays = {}
    with ZipFile(BytesIO(raw)) as archive:
        require(len(archive.infolist()) == len(names) and
                set(archive.namelist()) == {k + ".npy" for k in names})
        for key in names:
            item = archive.getinfo(key + ".npy")
            require(item.orig_filename == item.filename and item.compress_type == ZIP_STORED and
                    0 < item.file_size == item.compress_size <= 49_000_000 and not item.flag_bits & 1)
            stream = BytesIO(archive.read(item))
            require(np.lib.format.read_magic(stream) == (1, 0))
            shape, fortran, dtype = np.lib.format.read_array_header_1_0(stream)
            require(dtype.kind in "fiub" and not dtype.hasobject and 1 <= len(shape) <= 2 and
                    all(0 <= n <= 430080 for n in shape))
            # Never allocate based on an untrusted shape or deserialize objects.
            order = "F" if fortran else "C"
            arrays[key] = np.frombuffer(stream.getbuffer(), dtype, offset=stream.tell()).reshape(shape, order=order)
    require(cho_fetch.hashes(arrays) == expected)


def verify(group, path, expected, packed):
    if group == "cho":
        reduced(read(path, 99_999_999), expected["reduced"])
    elif packed:
        packed_imagery.unpack(read(path, phys.LIMIT + 65536), expected)
    else:
        limit = phys.LIMIT if group == "source" else graz_fetch.LIMIT
        require(sha256(read(path, limit)).hexdigest() == expected)


def scan(group, root, manifest, pin, observed):
    counts = dict(expected=len(manifest), verified=0, missing=0, rejected=0, packed=0,
                  manifestSha256=pin)
    absent = set()
    for name, expected in manifest.items():
        path = root / (name + ".npz" if group == "cho" else name)
        observed[path] = stamp(path)
        packed = group == "source" and observed[path] is None
        if packed:
            path = root / (name + ".z")
            observed[path] = stamp(path)
        if observed[path] is None:
            counts["missing"] += 1
            absent.add(name)
            continue
        try:
            verify(group, path, expected, packed)
        except (OSError, ValueError, RuntimeError, EOFError, BadZipFile, OverflowError, TypeError):
            counts["rejected"] += 1
        else:
            counts["verified"] += 1
            counts["packed"] += int(packed)
    require(counts["verified"] + counts["missing"] + counts["rejected"] == len(manifest))
    return counts, absent


def crosscheck(kit, index, missing):
    with pilot.archive(kit) as bundle:
        pilot.inventory(bundle)
        names = {key.removeprefix("edf/") for key in pilot.NAMES}
        require(len(names) == 24 and names <= index.keys())
        for name in names:
            require(sha256(bundle.read("edf/" + name)).hexdigest() == index[name])
    return dict(archiveSha256=pilot.ARCHIVE, matchingReleaseFiles=len(names),
                absentFromCache=len(names & missing), creditedToCache=0)


def audit(source, graz=None, cho=None, kit=None):
    roots = {key: root for key, root in (("source", source), ("graz", graz), ("cho", cho))
             if root is not None}
    session.development.distinct([*roots.values(), *([kit] if kit else [])])
    observed = {}
    for root in roots.values():
        session.private(root, True)
        observed[root] = stamp(root)
    index = source / phys.INDEX
    observed[index] = stamp(index)
    checks = phys.inventory(read(index, phys.LIMIT), imagery=True)
    groups = {}
    require(len(checks) == EXPECTED["source"])
    groups["source"], missing = scan("source", source, checks, phys.PIN, observed)
    for key, module, pin in (("graz", graz_fetch, GRAZ), ("cho", cho_fetch, CHO)):
        if key in roots:
            observed[module.LOCK] = stamp(module.LOCK)
            require(not module.LOCK.is_symlink() and sha256(module.LOCK.read_bytes()).hexdigest() == pin)
            manifest = module.manifest()
            require(len(manifest) == EXPECTED[key])
            groups[key], _ = scan(key, roots[key], manifest, pin, observed)
    overlap = None
    if kit:
        session.private(kit.parent, True)
        session.private(kit)
        observed[kit] = stamp(kit)
        overlap = crosscheck(kit, checks, missing)
    require(all(stamp(path) == before for path, before in observed.items()))
    complete = {key for key, row in groups.items() if row["verified"] == EXPECTED[key]}
    return dict(schema="cerebro-eeg-cache-recovery-v1", groups=groups, pilot=overlap,
                omitted=[key for key in EXPECTED if key not in groups],
                completeInputs=[key for key in EXPECTED if key in complete and "source" in complete],
                scope="Recording inputs only. No training, scoring, eligibility or transfer approval.")


class Parser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(1, "Invalid cache arguments. See --help.\n")


def main():
    parser = Parser(description=__doc__, allow_abbrev=False)
    parser.add_argument("source", type=Path)
    for name in ("graz", "cho", "kit"):
        parser.add_argument("--" + name, type=Path)
    args = parser.parse_args()
    try:
        report = audit(**vars(args))
    except Exception:
        print("Cannot verify private roots, stable inventory, release index or pilot.", file=sys.stderr)
        return 1
    print(json.dumps(report, sort_keys=True, indent=2))
    return 0 if len(report["completeInputs"]) == len(report["groups"]) else 2


if __name__ == "__main__":
    os.umask(0o077)
    sys.exit(main())
