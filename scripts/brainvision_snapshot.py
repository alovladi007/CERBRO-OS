"""Size the pinned ds004148 snapshot. The command reads no local annex payloads."""
import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from bids_brainvision_inventory import COMMIT, blobs, check, git_entries
from bids_release_gate import git_blob_digest, safe_git, verify_snapshot as verify_git_snapshot

LINK = re.compile(r"\.git/annex/objects/[\w-]+/[\w-]+/"
                  r"(MD5E-s([1-9][0-9]*)--[a-f0-9]{32}(?:\.(?:set|png|mat|m|vhdr|vmrk|eeg))?)/\1")


def annex_target(rel, link):
    """Accept only the expected number of parent steps and a matching locked key."""
    path = Path(rel)
    check(not path.is_absolute() and ".." not in path.parts)
    prefix = "../" * (len(path.parts) - 1)
    check(link.startswith(prefix))
    target = link[len(prefix):]
    match = LINK.fullmatch(target)
    check(match and Path(match[1]).suffix == path.suffix)
    return Path(target), int(match[2])


def inspect_layout(root, entries):
    pointers = blobs(root, entries, pointers_only=True)
    layout = {}
    counts, sizes = Counter(), Counter()
    for row in safe_git(root, "ls-tree", "-rlz", COMMIT).split(b"\0"):
        if not row:
            continue
        info, rel = row.decode().split("\t", 1)
        mode, kind, oid, size = info.split()
        check((mode, oid) == entries[rel] and kind == "blob" and rel not in layout)
        size = int(size)
        target = None
        if mode == "120000":
            raw = pointers[oid]
            check(len(raw) == size and git_blob_digest(raw) == oid)
            target, size = annex_target(rel, raw.decode("ascii"))
            group = "derivatives" if rel.startswith("derivatives/") else Path(rel).suffix[1:]
            check(group in ("derivatives", "eeg", "vhdr", "vmrk"))
        else:
            check(mode == "100644" and 0 <= size <= 65536)
            group = "metadata"
        layout[rel] = (target, size)
        counts[group] += 1
        sizes[group] += size
    check(layout.keys() == entries.keys())
    check(counts == dict(metadata=2888, derivatives=909, eeg=900, vhdr=900, vmrk=900))
    check(len(pointers) == len(layout) - counts["metadata"])
    return layout, dict(schema="cerbro-brainvision-footprint-v1", accession="ds004148",
                        version="1.0.0", commit=COMMIT, decision="hold", scope="git-metadata-only",
                        payloadValidated=False, trackedFiles=len(layout), logicalBytes=sum(sizes.values()),
                        annexFiles=len(pointers), annexBytes=sum(sizes.values())-sizes["metadata"],
                        groups={k: dict(files=counts[k], bytes=sizes[k]) for k in sorted(counts)})


def check_checkout(root, entries, layout):
    """Verify visible Git bytes and locked target presence before the approved validator runs.

    No content from unselected annex files is opened here. This cannot replace
    the approved independent SHA-256 manifest for every benchmark input.
    """
    check(layout.keys() == entries.keys())
    for rel, (target, size) in layout.items():
        path = root / rel
        mode, oid = entries[rel]
        check(path.parent.resolve(strict=True) == path.parent)
        if target is None:
            check(mode == "100644" and not path.is_symlink() and path.is_file())
            check(path.stat().st_size == size and size <= 65536)
            with path.open("rb") as file:
                data = file.read(size + 1)
            check(len(data) == size and git_blob_digest(data) == oid)
        else:
            check(mode == "120000" and path.is_symlink())
            link = os.readlink(path)
            check(git_blob_digest(os.fsencode(link)) == oid and annex_target(rel, link) == (target, size))
            real = path.resolve(strict=True)
            check(real == root / target and real.is_file() and real.stat().st_size == size)


def verify_snapshot(root, review):
    """Called only by the review-gated benchmark, never the metadata diagnostic."""
    check(review["commit"] == COMMIT and review["version"] == "1.0.0" and review["accession"] == "ds004148")
    root, entries = verify_git_snapshot(root, review)
    layout, _ = inspect_layout(root, entries)
    try:
        check_checkout(root, entries, layout)
    except (RuntimeError, OSError, ValueError) as exc:
        raise ValueError("Incomplete or redirected BrainVision checkout") from exc
    return root, entries


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    args = parser.parse_args()
    try:
        _, report = inspect_layout(args.snapshot, git_entries(args.snapshot))
        print(json.dumps(report, indent=2))
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError):
        sys.exit("No inventory. Verify the complete ds004148 Git tree and annex pointers.")
